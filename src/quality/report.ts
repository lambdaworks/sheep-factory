import { CommandError, id } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { load } from "../delivery/records.ts";
import { transaction } from "../storage/database.ts";
import { hash } from "../digest.ts";
import { append } from "./events.ts";
import type { ScoredResult } from "./targets.ts";

type Score = {
  status: string;
  recommend?: boolean;
  value?: number;
  version?: string;
  [field: string]: unknown;
};
type ResultScore = Score & { name?: string; result?: ScoredResult };
type Gate = {
  gateId: string;
  checkPassed?: boolean;
  digest: string;
  attempt: number;
  action?: string;
  outcome?: "good" | "defect" | "unknown";
  reasonKind?: string;
  reason?: string;
  reviewMs?: number;
  shadow?: Score;
  opened?: string;
  decided?: string;
  evidence?: string;
};
export type Case = {
  runId: string;
  logicalTask?: string;
  retryOf?: string;
  priorBuilds?: number;
  revision: string;
  factoryGeneration?: number;
  started: string;
  taskType: string;
  evaluator: string;
  cohort: string;
  state: string;
  attempts: number;
  costs: (number | null)[];
  gates: Gate[];
  corrections: { reason: string; digest: string; at: string }[];
  taskScore?: Score;
  scores?: ResultScore[];
};

function label(g?: Gate) {
  if (g?.action === "accept") return "good";
  if (g?.action && g.reasonKind === "defect" && g.reason?.trim())
    return "defect";
  return "unknown";
}
function ids(rows: Case[]) {
  return rows.map((r) => r.runId);
}
function ratio(n: Case[], d: Case[]) {
  return {
    numerator: ids(n),
    denominator: ids(d),
    value: d.length ? n.length / d.length : null,
  };
}
function scorerResults(rows: Case[]) {
  const groups = new Map<
    string,
    {
      version: string;
      name: string;
      kind: ScoredResult["kind"];
      results: {
        runId: string;
        stage?: string;
        worker?: string;
        attempt?: number;
        status: string;
        label?: unknown;
        passed?: unknown;
      }[];
    }
  >();
  const seen = new Set<string>();
  const latest = [...rows].sort((a, b) => b.started.localeCompare(a.started));
  for (const row of latest)
    for (const score of row.scores ?? []) {
      const { kind, ...target } = score.result ?? { kind: "task" as const };
      const { stage, worker, attempt } = target as Partial<
        Exclude<ScoredResult, { kind: "task" }>
      >;
      const version = String(score.version);
      const key = JSON.stringify([
        version,
        row.logicalTask ?? row.runId,
        stage ?? null,
      ]);
      if (seen.has(key)) continue;
      seen.add(key);
      let group = groups.get(version);
      if (!group)
        groups.set(
          version,
          (group = { version, name: String(score.name), kind, results: [] }),
        );
      const { status, label, passed } = score;
      group.results.push({
        runId: row.runId,
        stage,
        worker,
        attempt,
        status,
        label,
        passed,
      });
    }
  return [...groups.values()].map((group) => {
    const scored = group.results.filter((r) => r.status === "scored");
    const passed = scored.filter((r) => r.passed === true).length;
    return {
      ...group,
      scored: scored.length,
      passed,
      passRate: scored.length ? passed / scored.length : null,
    };
  });
}

export function summarize(rows: Case[]) {
  const presented = rows.filter((r) => r.gates.length);
  const labeled = presented.filter((r) => label(r.gates[0]) !== "unknown");
  const pairs = labeled.filter(
    (r) =>
      r.gates[0]!.shadow?.status === "scored" &&
      typeof r.gates[0]!.shadow?.recommend === "boolean",
  );
  const good = (r: Case) => label(r.gates[0]) === "good";
  const recommended = (r: Case) => r.gates[0]?.shadow?.recommend === true;
  const positives = pairs.filter(recommended),
    actual = pairs.filter(good);
  const metrics = {
    firstPass: ratio(
      labeled.filter(
        (r) => r.gates[0]!.attempt === 1 && !r.priorBuilds && good(r),
      ),
      labeled,
    ),
    coverage: ratio(pairs, presented),
    precision: ratio(positives.filter(good), positives),
    falsePositives: ratio(
      positives.filter((r) => !good(r)),
      positives,
    ),
    goodHeld: ratio(
      actual.filter((r) => !recommended(r)),
      actual,
    ),
    agreement: ratio(
      pairs.filter((r) => good(r) === recommended(r)),
      pairs,
    ),
  };
  const gap = (status: string) =>
    ids(presented.filter((r) => r.gates[0]!.shadow?.status === status));
  const gaps = {
    taskScoreGaps: ids(
      rows.filter(
        (r) =>
          r.taskScore && !["scored", "pending"].includes(r.taskScore.status),
      ),
    ),
    unknown: ids(
      presented.filter(
        (r) => r.gates[0]!.action && label(r.gates[0]) === "unknown",
      ),
    ),
    pending: ids(presented.filter((r) => !r.gates[0]!.action)),
    failed: ids(rows.filter((r) => r.state === "failed" && !r.gates.length)),
    canceled: ids(rows.filter((r) => r.state === "canceled")),
    disabled: gap("disabled"),
    unsampled: gap("unsampled"),
    late: gap("late"),
    timeout: gap("timeout"),
    invalid: gap("invalid-label"),
    missing: gap("missing"),
    corrected: ids(rows.filter((r) => r.corrections.length > 0)),
  };
  const reviews = rows
    .flatMap((r) =>
      r.gates
        .filter((g) => g.reviewMs !== undefined)
        .map((g) => ({ runId: r.runId, gateId: g.gateId, ms: g.reviewMs! })),
    )
    .sort((a, b) => a.ms - b.ms);
  const mid = Math.floor(reviews.length / 2);
  const medianReviewMs = reviews.length
    ? (reviews[mid]!.ms + reviews[Math.floor((reviews.length - 1) / 2)]!.ms) / 2
    : null;
  const accepted = rows.filter((r) => r.state === "accepted"),
    costs = rows.flatMap((r) => r.costs);
  const known = costs.filter((c) => c !== null),
    total = known.reduce((acc, c) => acc + c, 0);
  return {
    metrics,
    gaps,
    scorers: scorerResults(rows),
    medianReviewMs,
    reviews,
    cost: {
      known: known.length,
      attempts: costs.length,
      complete: costs.length > 0 && costs.length === known.length,
      knownUsd: known.length ? total : null,
      perAccepted:
        accepted.length && known.length ? total / accepted.length : null,
      accepted: ids(accepted),
      contributors: ids(rows.filter((r) => r.costs.some((c) => c !== null))),
    },
  };
}

export type Filters = {
  cohort?: string;
  taskType?: string;
  revision?: string;
  evaluator?: string;
  from?: string;
  to?: string;
};
export function quality(
  store: Store,
  filters: Filters = {},
  selected?: string,
) {
  if (
    !filters ||
    typeof filters !== "object" ||
    Array.isArray(filters) ||
    Object.entries(filters).some(
      ([k, v]) =>
        !["cohort", "taskType", "revision", "evaluator", "from", "to"].includes(
          k,
        ) || typeof v !== "string",
    )
  )
    throw new CommandError(
      "invalid",
      "Use cohort, taskType, revision, evaluator, from or to.",
    );
  const { cohort = "production", from, to } = filters;
  if (
    !["production", "demo", "benchmark"].includes(cohort) ||
    [from, to].some(
      (d) =>
        d &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(d) ||
          !Number.isFinite(Date.parse(d)) ||
          new Date(d).toISOString().slice(0, 10) !== d),
    ) ||
    (from && to && from > to)
  )
    throw new CommandError(
      "invalid",
      "Choose production, demo or benchmark and an ordered UTC date range (YYYY-MM-DD).",
    );
  const p = store.projectId;
  const rows: Case[] = [];
  const runs = store.db
    .prepare(
      `SELECT d.run_id,d.state,d.revision,s.occurred,
 json_extract(s.snapshot,'$.logicalTask') AS logicalTask,json_extract(s.snapshot,'$.retryOf') as retryOf,json_extract(s.snapshot,'$.priorBuilds') as priorBuilds,json_extract(s.snapshot,'$.adapter') AS adapter,json_extract(s.snapshot,'$.taskType') AS taskType,
 json_extract(s.snapshot,'$.factoryGeneration') AS factoryGeneration,json_extract(s.snapshot,'$.measurement.version') AS evaluator,json_extract(f.snapshot,'$.attempt') AS attempts
 FROM deliveries d JOIN delivery_events s ON s.project_id=d.project_id AND s.run_id=d.run_id AND s.version=1
 JOIN delivery_events f ON f.project_id=d.project_id AND f.run_id=d.run_id AND f.version=d.version
 WHERE d.project_id=? AND (? IS NULL OR d.run_id=?)
 AND (? IS NOT NULL OR json_extract(s.snapshot,'$.draftFactory') IS NULL) ORDER BY s.occurred DESC,d.run_id`,
    )
    .all(p, selected ?? null, selected ?? null, selected ?? null);
  const gates = store.db
    .prepare(`SELECT version,event,occurred,json_extract(snapshot,'$.check.exit') as checkExit,json_extract(snapshot,'$.gate') as gate,
 json_extract(snapshot,'$.attempt') as attempt,json_extract(snapshot,'$.decision') as decision
 FROM delivery_events WHERE project_id=? AND run_id=? AND (event='review_completed' OR event IN ('owner_accept','owner_discard','owner_rework')) ORDER BY version`);
  const events = store.db.prepare(
    "SELECT * FROM quality_events WHERE project_id=? AND run_id=? ORDER BY rowid",
  );
  for (const raw of runs) {
    const runId = String(raw.run_id),
      started = String(raw.occurred),
      day = started.slice(0, 10),
      revision = String(raw.revision);
    const type = String(raw.taskType ?? "Bug fix"),
      version = String(raw.evaluator ?? "unscored");
    const group =
      raw.adapter === "demo"
        ? "demo"
        : raw.adapter === "benchmark"
          ? "benchmark"
          : "production";
    if (
      selected
        ? selected !== runId
        : group !== cohort ||
          (from && day < from) ||
          (to && day > to) ||
          (filters.taskType && filters.taskType !== type) ||
          (filters.evaluator && filters.evaluator !== version) ||
          (filters.revision && !revision.startsWith(filters.revision))
    )
      continue;
    const row: Case = {
      runId,
      logicalTask: String(raw.logicalTask ?? runId),
      ...(raw.retryOf
        ? { retryOf: String(raw.retryOf), priorBuilds: Number(raw.priorBuilds) }
        : {}),
      started,
      revision,
      factoryGeneration: Number(raw.factoryGeneration ?? 1),
      taskType: type,
      evaluator: version,
      cohort: group,
      state: String(raw.state),
      attempts: Number(raw.attempts),
      costs: Array(Number(raw.attempts)).fill(group === "demo" ? 0 : null),
      gates: [],
      corrections: [],
    };
    const closed = new Map<string, number>();
    const scores = new Map<string, ResultScore>();
    for (const e of gates.all(p, runId)) {
      if (e.event === "review_completed") {
        const gate = JSON.parse(String(e.gate));
        if (!gate) continue;
        row.gates.push({
          attempt: Number(e.attempt),
          gateId: gate.gateId,
          ...(e.checkExit === null ? {} : { checkPassed: e.checkExit === 0 }),
          digest: gate.candidateDigest,
          evidence: gate.evidenceDigest,
          opened: String(e.occurred),
        });
      } else {
        const g = row.gates.at(-1);
        if (!g || g.action || g.attempt !== Number(e.attempt)) continue;
        const { action, reason, reasonKind } = JSON.parse(String(e.decision));
        Object.assign(g, {
          action,
          reason,
          reasonKind,
          decided: e.occurred,
          reviewMs: Math.max(
            0,
            Date.parse(String(e.occurred)) - Date.parse(g.opened!),
          ),
          shadow: { status: "missing" },
        });
        g.outcome = label(g);
        closed.set(g.gateId, Number(e.version));
      }
    }
    for (const e of events.all(p, runId)) {
      const data = JSON.parse(String(e.payload));
      const at = String(e.occurred);
      if (e.kind === "shadow") {
        const g = row.gates.find((g) => g.gateId === e.subject);
        if (
          !g ||
          !g.action ||
          data.digest !== g.digest ||
          data.evidence !== g.evidence
        )
          continue;
        g.shadow = {
          ...data,
          at,
          status:
            Number(e.version) >= closed.get(g.gateId)! ? "late" : data.status,
        };
      } else if (e.kind === "correction") row.corrections.push({ ...data, at });
      else if (e.kind === "cost") row.costs[Number(e.subject) - 1] = data.usd;
      else if (e.kind === "requested")
        scores.set(String(e.subject), {
          ...data,
          at,
          status: Date.now() - Date.parse(at) > 60000 ? "timeout" : "pending",
        });
      else if (e.kind === "task")
        scores.set(String(e.subject), { ...data, at });
    }
    if (scores.size) row.scores = [...scores.values()];
    const task = scores.get(runId);
    if (task) row.taskScore = task;
    rows.push(row);
  }
  return {
    projectId: p,
    taskCount: new Set(rows.map((r) => r.logicalTask)).size,
    trend: [...new Set(rows.map((r) => r.started.slice(0, 7)))]
      .sort()
      .map((month) => {
        const { metrics } = summarize(
          rows.filter((r) => r.started.startsWith(month)),
        );
        return {
          month,
          firstPass: metrics.firstPass,
          agreement: metrics.agreement,
        };
      }),
    filters: { ...filters, cohort: selected ? rows[0]?.cohort : cohort },
    ...summarize(rows),
    cases: rows,
  };
}

export function qualityDetail(store: Store, runId: string) {
  const entry = quality(store, {}, runId).cases[0]!;
  const evidence = store.db
    .prepare(
      "SELECT snapshot FROM delivery_events WHERE project_id=? AND run_id=? AND event='review_completed' ORDER BY version",
    )
    .all(store.projectId, runId);
  return {
    ...entry,
    evidence: evidence.map((e) => {
      const { gate, candidate, review, regression, check } = JSON.parse(
        String(e.snapshot),
      );
      return { gate, candidate, review, regression, check };
    }),
  };
}

export function qualityCommand(store: Store, args: string[]) {
  const [action, name, param, ...rest] = args;
  if (!args.length || action === "report") {
    const filters: Record<string, string> = {};
    for (const flag of args.slice(1)) {
      const match = /^--(\w+)=(.+)$/.exec(flag);
      if (!match)
        throw new CommandError("invalid", "Use --field=value filters.");
      filters[match[1]!] = match[2]!;
    }
    return quality(store, filters);
  }
  const run = load(store, id(name));
  if (action === "show" && args.length === 2) {
    return qualityDetail(store, run.runId);
  }
  if (
    action === "correct" &&
    args.length === 3 &&
    run.state === "accepted" &&
    param?.trim() &&
    param.length <= 2048
  ) {
    const data = { digest: run.candidate!.digest, reason: param.trim() };
    transaction(store.db, () =>
      append(store, run, "correction", hash(JSON.stringify(data)), data),
    );
    return data;
  }
  if (
    action === "cost" &&
    args.length === 4 &&
    Number.isSafeInteger(Number(param)) &&
    Number(param) > 0 &&
    Number(param) <= run.attempt &&
    /^[0-9]+(\.[0-9]+)?$/.test(rest[0]!) &&
    Number.isFinite(Number(rest[0])) &&
    ["reported", "accepted", "discarded", "failed", "canceled"].includes(
      run.state,
    )
  ) {
    const usd = Number(rest[0]);
    transaction(store.db, () => {
      const attempt = String(Number(param));
      if (!append(store, run, "cost", attempt, { usd })) {
        const prior = store.db
          .prepare(
            "SELECT payload FROM quality_events WHERE project_id=? AND run_id=? AND kind='cost' AND subject=?",
          )
          .get(store.projectId, run.runId, attempt);
        if (JSON.parse(String(prior?.payload)).usd !== usd)
          throw new CommandError("conflict", "Cost already recorded.");
      }
    });
    return { usd };
  }
  throw new CommandError(
    "invalid",
    "Use quality report, show ID, correct ACCEPTED_ID REASON or cost CLOSED_ID ATTEMPT USD.",
  );
}
