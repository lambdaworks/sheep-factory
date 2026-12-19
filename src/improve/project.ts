import { record, undecided } from "../activation/events.ts";
import { userInfo } from "node:os";
import { transaction } from "../storage/database.ts";
import { requireState } from "../delivery/git.ts";
import { verifyEvidence, type Run } from "../delivery/records.ts";
import { active, ready, showFactory } from "../factory/revisions.ts";
import { quality } from "../quality/report.ts";
import { evaluator } from "../quality/score.ts";
import type { Store } from "../storage/store.ts";
import { thresholdCandidate, nextThreshold } from "./candidate.ts";
import {
  compare,
  digestOf,
  eligible,
  freezePairs,
  normalize,
  patterns,
  protocol,
  type Observation,
  type Protocol,
} from "./replay.ts";

type Pattern = ReturnType<typeof patterns>[number];
type Draft = Pattern &
  ReturnType<typeof thresholdCandidate> & {
    projectId: string;
    generation: number;
    fingerprint: string;
    title: string;
    diagnosis: string;
    field: string;
    expectedEffect: string;
    costRisk: string;
    undo: string;
    protocol: Protocol | null;
    reserved: { id: string; bug: string; issue?: string }[];
  };
type Comparison = ReturnType<typeof compare> & {
  proposal: string;
  protocol: Protocol | null;
  excluded: ReturnType<typeof freezePairs>["excluded"];
  discoveryIds: string[];
  holdoutIds: string[];
  candidateDigest: string;
  revision: string;
  inputDigest: string;
};
type Rejection = { reason: string; actor: string; support: string[] };
type Entry<T> = T & { digest: string; at: string };
type History = {
  draft: Entry<Draft>;
  comparisons: Entry<Comparison>[];
  rejection?: Entry<Rejection>;
};

function history(store: Store) {
  const records = new Map<string, History>();
  const rows = store.db
    .prepare(
      "SELECT * FROM improvement_events WHERE project_id=? ORDER BY rowid",
    )
    .all(store.projectId);
  for (const row of rows) {
    const data = JSON.parse(String(row.payload)),
      key = String(row.proposal);
    requireState(
      digestOf(data) === row.digest,
      "Improvement record failed verification.",
    );
    const entry = {
      ...data,
      digest: String(row.digest),
      at: String(row.occurred),
    };
    if (row.kind === "draft")
      records.set(key, { draft: entry, comparisons: [] });
    else if (row.kind === "comparison")
      records.get(key)!.comparisons.push(entry);
    else records.get(key)!.rejection = entry;
  }
  return records;
}

function append(
  store: Store,
  revision: string,
  proposal: string,
  kind: "draft" | "comparison" | "rejection",
  data: Draft | Comparison | Rejection,
) {
  const digest = digestOf(data);
  store.db
    .prepare("INSERT INTO improvement_events VALUES(?,?,?,?,?,?,?)")
    .run(
      store.projectId,
      revision,
      proposal,
      kind,
      digest,
      new Date().toISOString(),
      JSON.stringify(data),
    );
  return digest;
}

function cohort(store: Store, revision: string, threshold: number) {
  const rows = quality(store, {
    revision,
    evaluator,
    cohort: "production",
  }).cases;
  const tasks = store.db
    .prepare(
      "SELECT run_id,json_extract(snapshot,'$.task.task') AS title,json_extract(snapshot,'$.task.bugId') AS issue FROM delivery_events WHERE project_id=? AND version=1",
    )
    .all(store.projectId);
  const bugs = new Map(
    tasks.map((r) => [
      String(r.run_id),
      {
        bug: digestOf(normalize(String(r.title))),
        ...(r.issue ? { issue: digestOf(String(r.issue).toLowerCase()) } : {}),
      },
    ]),
  );
  const observations: Observation[] = [];
  const reserved = rows.map((row) => {
    const id = row.logicalTask ?? row.runId,
      identity = bugs.get(row.runId)!;
    const g = row.gates[0],
      s = g?.shadow;
    if (g?.action) {
      const valid =
        s?.status === "scored" &&
        s.version === evaluator &&
        s.scale === 10 &&
        s.threshold === threshold &&
        typeof s.value === "number" &&
        s.recommend === s.value >= threshold;
      observations.push({
        id,
        ...identity,
        runId: row.runId,
        gateId: g.gateId,
        digest: g.digest,
        evidence: g.evidence!,
        taskType: row.taskType,
        revision,
        evaluator,
        reason: normalize(g.reason ?? ""),
        outcome: g.outcome ?? "unknown",
        value: valid ? s.value! : null,
      });
    }
    return { id, ...identity };
  });
  return { observations, reserved };
}
function validateEvidence(store: Store, rows: Observation[]) {
  const read = store.db.prepare(
    "SELECT snapshot FROM delivery_events WHERE project_id=? AND run_id=? AND event='review_completed' ORDER BY version LIMIT 1",
  );
  for (const row of rows) {
    const record = read.get(store.projectId, row.runId);
    requireState(record, "The frozen candidate is unavailable.");
    const r: Run = JSON.parse(String(record.snapshot));
    requireState(
      r.gate?.gateId === row.gateId &&
        r.gate.candidateDigest === row.digest &&
        r.gate.evidenceDigest === row.evidence &&
        r.revision === row.revision,
      "The frozen candidate changed.",
    );
    verifyEvidence(store, r);
  }
}

function discovery(store: Store, records: Map<string, History>) {
  const binding = active(store);
  const revision = binding.activeRevision;
  if (!revision || !ready(store, revision))
    return {
      issue:
        "Bind a verified factory revision to investigate production evidence.",
      patterns: [],
      reserved: [],
    };
  const { settings } = showFactory(store, revision).manifest;
  const threshold = settings.shadowThreshold;
  if (threshold === undefined || threshold >= 10)
    return {
      issue: "This revision needs a shadow threshold below 10.",
      patterns: [],
      reserved: [],
    };
  const { observations, reserved } = cohort(store, revision, threshold);
  const found = patterns(observations, threshold).map((pattern) => {
    const fingerprint = digestOf({
      project: store.projectId,
      revision,
      taskType: pattern.taskType,
      evaluator: pattern.evaluator,
      reason: pattern.reason,
      field: "x-herdr.shadowThreshold",
      threshold,
      target: nextThreshold(threshold),
    });
    const prior = [...records.values()]
      .reverse()
      .find((h) => h.draft.fingerprint === fingerprint);
    const suppressed =
      !!prior?.rejection &&
      pattern.support.every((id) => prior.rejection!.support.includes(id));
    const open =
      prior && !prior.rejection && prior.draft.generation === binding.generation
        ? prior.draft.digest
        : null;
    const patternId = digestOf({
      fingerprint,
      generation: binding.generation,
      discovery: pattern.discovery,
    });
    return {
      ...pattern,
      patternId,
      fingerprint,
      suppressed,
      open,
      priorReason: prior?.rejection?.reason,
    };
  });
  const tasks = new Map(
    observations
      .slice()
      .reverse()
      .map((row) => [row.id, row]),
  );
  const monitor = {
    revision,
    evaluator,
    threshold,
    target: nextThreshold(threshold),
    reviewed: tasks.size,
    labeled: [...tasks.values()].filter(eligible).length,
  };
  return { issue: null, patterns: found, reserved, monitor };
}

export function improve(store: Store) {
  const records = history(store);
  const { issue, patterns, monitor } = discovery(store, records);
  return { issue, patterns, monitor, ...proposalState(store, records) };
}

export function proposalState(store: Store, records = history(store)) {
  const { activeRevision, generation } = active(store);
  const proposals = [...records.values()].reverse().map((h) => ({
    ...h,
    stale:
      h.draft.revision !== activeRevision || h.draft.generation !== generation,
    available: ready(store, h.draft.revision),
  }));
  return {
    projectId: store.projectId,
    activeRevision,
    proposals,
    generation,
  };
}
export function showProposal(store: Store, key: string) {
  const item = history(store).get(key);
  requireState(item, "Select a proposal from this project.");
  return item;
}

export function draft(store: Store, key: string, input: unknown = null) {
  return transaction(store.db, () => {
    const rules = protocol(input);
    const records = history(store);
    const { patterns, reserved } = discovery(store, records);
    const found = patterns.find((row) => row.patternId === key);
    requireState(found, "Refresh the pattern. Its evidence or base changed.");
    const {
      suppressed,
      open,
      fingerprint,
      priorReason,
      patternId,
      ...pattern
    } = found;
    requireState(
      !suppressed,
      "Rejected suggestion. Wait for new supporting tasks.",
    );
    if (open) {
      requireState(
        digestOf(records.get(open)!.draft.protocol) === digestOf(rules),
        "An open proposal already has a frozen protocol.",
      );
      return { proposal: open };
    }
    validateEvidence(store, pattern.discovery);
    const change = thresholdCandidate(store, pattern.revision);
    const data: Draft = {
      ...pattern,
      ...change,
      projectId: store.projectId,
      generation: active(store).generation,
      fingerprint,
      title: `Raise the ${pattern.taskType} shadow threshold from ${change.base} to ${change.target}`,
      diagnosis: `${pattern.support.length} of ${pattern.population} eligible tasks needed correction for “${pattern.reason}”. ${pattern.falsePositives.length} were recommended.`,
      field: "x-herdr.shadowThreshold",
      undo: pattern.revision,
      expectedEffect:
        "Hold recommendations in the interval between the two thresholds.",
      costRisk:
        "Replay uses stored scores at zero model cost. Good changes may require extra review.",
      protocol: rules,
      reserved,
    };
    const proposal = digestOf(data);
    requireState(
      !records.has(proposal),
      "This proposal has already been reviewed.",
    );
    append(store, pattern.revision, proposal, "draft", data);
    return { proposal };
  });
}

export function replay(store: Store, key: string) {
  return transaction(store.db, () => {
    const { draft: d, comparisons, rejection } = showProposal(store, key);
    requireState(!rejection, "The proposal was rejected.");
    const binding = active(store);
    requireState(
      binding.activeRevision === d.revision &&
        binding.generation === d.generation &&
        ready(store, d.revision),
      "The base is stale or unavailable.",
    );
    const start = performance.now();
    const checked = thresholdCandidate(store, d.revision);
    requireState(
      checked.candidate === d.candidate && checked.patch === d.patch,
      "Candidate validation changed.",
    );
    const { observations } = cohort(store, d.revision, d.base);
    const old = new Set(d.reserved.map((row) => row.id));
    const holdout = observations
      .filter((row) => row.taskType === d.taskType && !old.has(row.id))
      .reverse();
    const { pairs, excluded } = freezePairs(d.reserved, holdout);
    validateEvidence(store, [...d.discovery, ...pairs]);
    const frozen = {
      proposal: key,
      revision: d.revision,
      candidateDigest: d.candidate,
      protocol: d.protocol,
      discoveryIds: d.discovery.map((r) => r.id),
      holdoutIds: pairs.map((r) => r.id),
      excluded,
    };
    const inputDigest = digestOf({ frozen, pairs });
    const prior = comparisons.find((c) => c.inputDigest === inputDigest);
    if (prior) return { proposal: key, comparison: prior.digest };
    const report = compare(pairs, d.base, d.target, d.protocol, {
      started: start,
    });
    const comparison = append(store, d.revision, key, "comparison", {
      ...frozen,
      inputDigest,
      ...report,
    });
    return { proposal: key, comparison };
  });
}

export function reject(store: Store, key: string, reason: unknown) {
  requireState(
    typeof reason === "string" && reason.trim() && reason.length <= 2048,
    "Give a rejection reason up to 2,048 characters.",
  );
  return transaction(store.db, () => {
    const records = history(store),
      item = records.get(key);
    requireState(item, "Select a proposal from this project.");
    if (item.rejection) {
      requireState(
        item.rejection.reason === reason.trim(),
        "The previous rejection is final.",
      );
      return { proposal: key, rejection: item.rejection.digest };
    }
    undecided(store, key);
    const { draft: d } = item;
    const latest = discovery(store, records).patterns.find(
      (p) => p.fingerprint === d.fingerprint,
    );
    const support = [...new Set([...d.support, ...(latest?.support ?? [])])];
    const rejection = append(store, d.revision, key, "rejection", {
      reason: reason.trim(),
      actor: userInfo().username,
      support,
    });
    record(store, {
      kind: "reject",
      proposal: key,
      previous: d.revision,
      revision: d.revision,
      generation: d.generation,
      reason: reason.trim(),
      experiment: null,
    });
    return { proposal: key, rejection };
  });
}
