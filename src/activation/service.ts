import { checkout, differences, readTree } from "../factory/repository.ts";
import { pinned } from "../factory/editor.ts";
import { recoverSave, saveTree } from "../factory/save.ts";
import { userInfo } from "node:os";
import { prepare } from "../benchmark/plan.ts";
import { showBenchmark } from "../benchmark/project.ts";
import { transaction } from "../storage/database.ts";
import { requireState } from "../delivery/git.ts";
import { active, ready, registerRevision } from "../factory/revisions.ts";
import { resolveThreshold } from "../improve/candidate.ts";
import {
  improve,
  proposalState,
  replay,
  showProposal,
} from "../improve/project.ts";
import { compare, digestOf } from "../improve/replay.ts";
import { evaluator } from "../quality/score.ts";
import { CommandError, id } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { events, record, undecided, type Target } from "./events.ts";
import { observe, sample, type Policy } from "./observe.ts";

function request<T extends object>(store: Store, action: T) {
  const data = { version: 1, projectId: store.projectId, ...action };
  return { ...data, requestId: digestOf(data) };
}

// One decision per experiment. Also honor a decision recorded under the plan digest.
function undecidedBenchmark(
  store: Store,
  item: ReturnType<typeof showBenchmark>,
) {
  undecided(store, item.decisionKey);
  requireState(
    !store.db
      .prepare(
        "SELECT 1 FROM revision_events WHERE project_id=? AND proposal=? AND kind IN ('approve','reject') AND json_extract(payload,'$.experiment')=?",
      )
      .get(store.projectId, item.planDigest, item.id),
    "A final owner decision already exists.",
  );
}
function benchmarkTarget(item: ReturnType<typeof showBenchmark>): Target {
  const { plan } = item;
  return {
    proposal: item.decisionKey,
    comparison: item.digest,
    experiment: item.id,
    base: plan.baseline,
    candidate: plan.candidate,
    generation: plan.generation ?? 0,
  };
}
function thresholdTarget(item: ReturnType<typeof showProposal>): Target {
  const { draft: d, comparisons } = item;
  return {
    proposal: d.digest,
    comparison: comparisons.at(-1)?.digest ?? "",
    experiment: null,
    base: d.revision,
    candidate: d.candidate,
    generation: d.generation,
  };
}

export function revisionHistory(store: Store) {
  const binding = active(store);
  const history = events(store).map((event) => ({
    ...event,
    followup: event.kind === "approve" ? observe(store, event) : undefined,
  }));
  const latest = history.find((e) => e.kind !== "reject");
  const current =
    latest?.kind === "approve" &&
    latest.generation === binding.generation &&
    latest.revision === binding.activeRevision
      ? latest
      : null;
  const missingUndo =
    current && !ready(store, current.previous) ? current.previous : null;
  const undo =
    current && !missingUndo
      ? request(store, {
          command: "undo",
          activation: current.digest,
          generation: current.generation,
          base: current.revision,
          previous: current.previous,
        })
      : null;
  const latestImport =
    store.db
      .prepare(
        "SELECT revision FROM factory_imports WHERE project_id=? ORDER BY rowid DESC LIMIT 1",
      )
      .get(store.projectId)?.revision ?? null;
  return {
    projectId: store.projectId,
    ...binding,
    latestImport,
    history,
    undo,
    missingUndo,
  };
}

export function review(store: Store) {
  const data = improve(store);
  const revisions = revisionHistory(store);
  const items = reviewItems(store, data, revisions.history);
  return {
    ...data,
    ...revisions,
    ...items,
    activationEnabled:
      items.proposals.some((p) => p.approval) ||
      items.benchmarks.some((b) => b.approval),
  };
}

function reviewItems(
  store: Store,
  data: ReturnType<typeof proposalState>,
  history: ReturnType<typeof events>,
) {
  const decision = (proposal: string) =>
    history.find((e) => e.proposal === proposal && e.kind !== "undo");
  const proposals = data.proposals.map((item) => {
    const target = thresholdTarget(item);
    const resolved = decision(target.proposal);
    const eligible =
      !resolved &&
      !item.rejection &&
      !item.stale &&
      item.available &&
      item.comparisons.at(-1)?.status === "eligible";
    return {
      ...item,
      decision: resolved,
      approval: eligible
        ? request(store, { command: "approve", ...target })
        : null,
    };
  });
  const benchmarks = store.db
    .prepare(
      "SELECT experiment FROM benchmark_events WHERE project_id=? AND kind='plan' ORDER BY rowid DESC",
    )
    .all(store.projectId)
    .map((row) => {
      const item = showBenchmark(store, String(row.experiment)),
        target = benchmarkTarget(item);
      // Decisions made before decision keys used the plan digest and the experiment ID.
      const resolved = history.find(
        (e) =>
          e.kind !== "undo" &&
          (e.proposal === item.decisionKey ||
            (e.proposal === item.planDigest &&
              "experiment" in e &&
              e.experiment === item.id)),
      );
      const stale =
        target.base !== data.activeRevision ||
        target.generation !== data.generation;
      const available =
        ready(store, target.base) && ready(store, target.candidate);
      const eligible =
        !resolved && !stale && available && item.report.verdict === "eligible";
      return {
        id: item.id,
        suite: item.plan.suite,
        plan: item.plan,
        report: item.report,
        digest: item.digest,
        planDigest: item.planDigest,
        decisionKey: item.decisionKey,
        stale,
        available,
        decision: resolved,
        approval: eligible
          ? request(store, { command: "approve", ...target })
          : null,
      };
    });
  return { proposals, benchmarks };
}

// Polling Work needs the same eligibility checks as review, without running
// production discovery or computing follow-up metrics for past approvals.
export function pendingChanges(
  store: Store,
  items?: ReturnType<typeof review>,
) {
  const { proposals, benchmarks } =
    items ?? reviewItems(store, proposalState(store), events(store));
  return [
    ...proposals.flatMap(({ draft, approval }) =>
      approval
        ? [
            {
              kind: "threshold",
              id: draft.digest,
              title: draft.title,
              comparison: approval.comparison,
            },
          ]
        : [],
    ),
    ...benchmarks.flatMap(({ id, suite, approval }) =>
      approval
        ? [
            {
              kind: "benchmark",
              id,
              title: suite + " · " + id,
              comparison: approval.comparison,
            },
          ]
        : [],
    ),
  ];
}

function verifyThreshold(
  store: Store,
  key: string,
  comparison: string,
): Policy {
  const item = showProposal(store, key);
  const d = item.draft,
    c = item.comparisons.at(-1);
  requireState(
    !item.rejection &&
      d.projectId === store.projectId &&
      d.field === "x-herdr.shadowThreshold" &&
      d.evaluator === evaluator &&
      d.undo === d.revision,
    "This threshold proposal cannot be activated.",
  );
  requireState(
    c &&
      c.digest === comparison &&
      c.status === "eligible" &&
      d.protocol &&
      digestOf(d.protocol) === digestOf(c.protocol),
    "Select the latest eligible comparison and its original protocol.",
  );
  const { resolved, change } = resolveThreshold(store, d.revision);
  requireState(
    d.base === change.base &&
      d.target === change.target &&
      d.patch === change.patch &&
      d.candidate === change.candidate,
    "The proposed threshold or patch changed.",
  );
  // Rebuild the cohort and verify every pinned gate, score and artifact under the writer lock.
  requireState(
    replay(store, key).comparison === comparison,
    "Evidence changed. Compare again before approval.",
  );
  const pairs = c.decisions.map(({ before, after, ...row }) => row);
  const checked = compare(pairs, d.base, d.target, d.protocol, {
    elapsedMs: c.elapsedMs,
  });
  requireState(
    checked.status === "eligible" &&
      digestOf({ ...c, ...checked }) === digestOf(c),
    "The threshold comparison failed revalidation.",
  );
  const registered = store.db
    .prepare("SELECT 1 FROM factory_revisions WHERE project_id=? AND digest=?")
    .get(store.projectId, d.candidate);
  if (!registered) registerRevision(store, resolved, new Date().toISOString());
  return {
    rules: d.protocol,
    taskType: d.taskType,
    evaluator: d.evaluator,
    threshold: { base: d.base, target: d.target },
  };
}

function verifyBenchmark(
  store: Store,
  item: ReturnType<typeof showBenchmark>,
): Policy {
  const { plan, report } = item;
  requireState(
    report.verdict === "eligible" && plan.limits.protocol,
    "A complete eligible benchmark is required.",
  );
  const { discoveryIds, ...frozen } = plan;
  const { draft } = prepare(store, plan.suite, plan.candidate, plan.baseline);
  requireState(
    digestOf(frozen) === digestOf(draft),
    "The benchmark environment, inputs or allowed patch changed. Run a new comparison.",
  );
  return {
    rules: plan.limits.protocol,
    taskType: plan.limits.taskFamily,
    evaluator,
  };
}

function exact(data: Record<string, unknown>, expected: object) {
  if (digestOf(data) !== digestOf({ ...expected, requestId: data.requestId }))
    throw new CommandError(
      "stale",
      "Decision details changed. Refresh and inspect the latest evidence.",
    );
}
export function switchRevision(
  store: Store,
  base: string,
  generation: number,
  revision: string,
  requestId?: string,
) {
  requireState(
    ready(store, revision),
    "Restore the unavailable factory snapshot " +
      revision +
      " before switching.",
  );
  const root = checkout(store);
  requireState(root, "Activation requires a factory folder in this checkout.");
  if (requestId) {
    // Direct JSON approvals already identify the exact reviewed change. Keep
    // other disk changes and pending Desktop decisions out of that approval.
    const original = pinned(store, base),
      next = pinned(store, revision);
    const disk = readTree(store, root.directory, [
      ...original.keys(),
      ...next.keys(),
    ]);
    // A saved Desktop decision is pending only while its files are on disk.
    // Files back at the active revision leave nothing to protect.
    requireState(
      !differences(original, disk).length ||
        (!root.decision && !differences(next, disk).length),
      "The factory files changed. Review them before deciding.",
    );
    saveTree(store, requestId, root.directory, disk, next, revision);
    store.db
      .prepare(
        "UPDATE factory_checkout SET saved=?,unactivated=0,decision=NULL WHERE project_id=?",
      )
      .run(revision, store.projectId);
  } else {
    requireState(
      root.saved === revision && !root.unactivated,
      "Save the reviewed files before switching the active revision.",
    );
  }
  const changed = store.db
    .prepare(
      "UPDATE factory_bindings SET revision=?,generation=generation+1,activated=? WHERE project_id=? AND revision=? AND generation=?",
    )
    .run(revision, new Date().toISOString(), store.projectId, base, generation);
  if (!changed.changes)
    throw new CommandError(
      "stale",
      "Active revision changed. Refresh before deciding.",
    );
  // Retire grants in the activation transaction, including the local source
  // of a converted schedule. Already submitted deliveries retain their run.
  store.db
    .prepare("DELETE FROM event_grants WHERE project_id=?")
    .run(store.projectId);
  store.db
    .prepare(
      "UPDATE event_deliveries SET status='rejected',detail='Factory generation changed.' WHERE project_id=? AND status='pending'",
    )
    .run(store.projectId);
  store.db
    .prepare("UPDATE schedules SET enabled=0 WHERE project_id=?")
    .run(store.projectId);
  store.db
    .prepare(
      "UPDATE occurrences SET status='stale',detail='Factory generation changed.' WHERE project_id=? AND status='pending'",
    )
    .run(store.projectId);
}

export function decide(
  store: Store,
  data: Record<string, unknown>,
  verifyOnly = false,
  requestId?: string,
) {
  const { activeRevision: base, generation } = active(store);
  const { command } = data;
  if (command === "rejectBenchmark") {
    const item = showBenchmark(store, id(data.experiment));
    const { reason } = data;
    requireState(
      typeof reason === "string" && reason.trim() && reason.length <= 2048,
      "Give a benchmark rejection reason up to 2,048 characters.",
    );
    exact(
      data,
      request(store, {
        command,
        experiment: item.id,
        proposal: item.decisionKey,
        comparison: item.digest,
        reason,
      }),
    );
    requireState(
      item.report.state !== "running",
      "Cancel the running benchmark first.",
    );
    undecidedBenchmark(store, item);
    return record(store, {
      kind: "reject",
      proposal: item.decisionKey,
      experiment: item.id,
      reason: reason.trim(),
      generation: item.plan.generation ?? generation,
      previous: item.plan.baseline,
      revision: item.plan.baseline,
    });
  }
  if (!base || data.base !== base || data.generation !== generation)
    throw new CommandError(
      "stale",
      "Active revision or generation changed. Refresh and compare against the current base.",
    );
  if (command === "undo") {
    const current = events(store).find((e) => e.kind !== "reject");
    if (
      current?.kind !== "approve" ||
      current.generation !== generation ||
      current.revision !== base
    )
      throw new CommandError(
        "stale",
        "Only the current activation can be undone.",
      );
    exact(
      data,
      request(store, {
        command,
        activation: current.digest,
        generation,
        base,
        previous: current.previous,
      }),
    );
    if (verifyOnly) return;
    switchRevision(store, base, generation, current.previous, requestId);
    return record(store, {
      kind: "undo",
      proposal: current.proposal,
      previous: base,
      revision: current.previous,
      generation: generation + 1,
      activation: current.digest,
    });
  }
  requireState(command === "approve", "Choose an owner revision action.");
  const key = id(data.proposal);
  undecided(store, key);
  const benchmark =
    data.experiment === null ? null : showBenchmark(store, id(data.experiment));
  if (benchmark) undecidedBenchmark(store, benchmark);
  const target = benchmark
    ? benchmarkTarget(benchmark)
    : thresholdTarget(showProposal(store, key));
  exact(data, request(store, { command, ...target }));
  requireState(ready(store, base), "The current revision is unavailable.");
  const policy = benchmark
    ? verifyBenchmark(store, benchmark)
    : verifyThreshold(store, key, target.comparison);
  if (verifyOnly) return;
  const prior = sample(store, base, generation, policy, true);
  switchRevision(store, base, generation, target.candidate, requestId);
  return record(store, {
    kind: "approve",
    proposal: key,
    experiment: target.experiment,
    comparison: target.comparison,
    previous: base,
    revision: target.candidate,
    generation: generation + 1,
    policy,
    prior,
  });
}

export function revisionCommand(store: Store, data: Record<string, unknown>) {
  if (data.projectId !== store.projectId)
    throw new CommandError("forbidden", "Select this project explicitly.");
  const requestId = id(data.requestId);
  const digest = digestOf({
    revisionDecision: data,
    actor: userInfo().username,
  });
  recoverSave(store);
  try {
    return transaction(store.db, () => {
      const prior = store.db
        .prepare(
          "SELECT payload_hash,response FROM receipts WHERE project_id=? AND request_id=?",
        )
        .get(store.projectId, requestId);
      if (prior) {
        requireState(
          prior.payload_hash === digest,
          "Request ID already used for a different decision.",
        );
        return JSON.parse(String(prior.response));
      }
      const result = decide(store, data, false, requestId)!;
      store.db
        .prepare("INSERT INTO receipts VALUES(?,?,?,?)")
        .run(store.projectId, requestId, digest, JSON.stringify(result));
      return result;
    });
  } finally {
    recoverSave(store);
  }
}
