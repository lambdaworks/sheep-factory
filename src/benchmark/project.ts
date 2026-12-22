import { transaction } from "../storage/database.ts";
import { requireState } from "../delivery/git.ts";
import { probe } from "../delivery/isolation.ts";
import { canonical } from "../factory/profile.ts";
import { digestOf } from "../improve/replay.ts";
import { id } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { prepareComparison, type Draft, type Plan } from "./plan.ts";
import { compare, withinBudget } from "./report.ts";
import { overlaps, type Case } from "./suite.ts";
import { runTrial, type Trial } from "./trial.ts";

type Event =
  | { kind: "plan"; payload: Plan }
  | { kind: "trial"; payload: Trial }
  | { kind: "cancel"; payload: null }
  | { kind: "finish"; payload: "budget" | "complete" };

function append(store: Store, key: string, event: Event) {
  store.db
    .prepare("INSERT INTO benchmark_events VALUES (?,?,?,?,?,?,?)")
    .run(
      store.projectId,
      key,
      event.kind,
      event.kind === "trial" ? event.payload.ordinal : 0,
      new Date().toISOString(),
      canonical(event.payload),
      digestOf(event),
    );
}
function decode(row: Record<string, unknown>) {
  const event = {
    kind: row.kind,
    payload: JSON.parse(String(row.payload)),
  } as Event;
  requireState(
    digestOf(event) === row.digest,
    "Benchmark evidence failed verification.",
  );
  return event;
}
function exists(store: Store, key: string, kind: Event["kind"]) {
  return !!store.db
    .prepare(
      "SELECT 1 FROM benchmark_events WHERE project_id=? AND experiment=? AND kind=?",
    )
    .get(store.projectId, key, kind);
}
export function reserve(store: Store, draft: Draft) {
  const discovery: Case[] = store.db
    .prepare(
      "SELECT run_id,json_extract(snapshot,'$.logicalTask') AS logical,json_extract(snapshot,'$.task.task') AS prompt,json_extract(snapshot,'$.task.bugId') AS bug FROM delivery_events WHERE project_id=? AND version=1",
    )
    .all(store.projectId)
    .flatMap((row) => {
      const item = {
        id: String(row.run_id),
        bugId: String(row.bug ?? ""),
        prompt: String(row.prompt),
      };
      return row.logical && row.logical !== row.run_id
        ? [item, { ...item, id: String(row.logical) }]
        : [item];
    });
  discovery.push(...draft.limits.discovery);
  for (const row of store.db
    .prepare(
      "SELECT kind,payload,digest FROM benchmark_events WHERE project_id=? AND kind='plan' UNION ALL SELECT kind,payload,digest FROM live_events WHERE project_id=? AND kind='plan'",
    )
    .all(store.projectId, store.projectId)) {
    const e = decode(row);
    if (e.kind === "plan") {
      discovery.push(...e.payload.limits.discovery);
      if (
        e.payload.candidate !== draft.candidate ||
        e.payload.baseline !== draft.baseline ||
        canonical(e.payload.configurations) !== canonical(draft.configurations)
      )
        discovery.push(...e.payload.tasks);
    }
  }
  for (const task of draft.tasks) {
    requireState(
      !discovery.some((d) => overlaps(task, d)),
      "Choose unseen holdout cases. " +
        task.id +
        " overlaps discovery or an earlier comparison.",
    );
  }
  return [...new Set(discovery.map((d) => d.id))].sort();
}
export function requireNew(store: Store, key: string) {
  requireState(
    !store.db
      .prepare(
        "SELECT 1 FROM benchmark_events WHERE project_id=? AND experiment=? UNION ALL SELECT 1 FROM live_events WHERE project_id=? AND experiment=?",
      )
      .get(store.projectId, key, store.projectId, key),
    "Choose a new experiment ID.",
  );
}
function freeze(store: Store, key: string, draft: Draft) {
  transaction(store.db, () => {
    requireNew(store, key);
    const discoveryIds = reserve(store, draft);
    append(store, key, {
      kind: "plan",
      payload: {
        ...draft,
        discoveryIds,
      },
    });
  });
}

export function showBenchmark(store: Store, key: string) {
  const rows = store.db
    .prepare(
      "SELECT * FROM benchmark_events WHERE project_id=? AND experiment=? ORDER BY rowid",
    )
    .all(store.projectId, id(key));
  const events = rows.map(decode);
  const first = events[0];
  requireState(first?.kind === "plan", "Unknown benchmark experiment.");
  const plan = first.payload;
  const trials = events.flatMap((e) => (e.kind === "trial" ? [e.payload] : []));
  const end = events.find((e) => e.kind === "finish");
  const state = events.some((e) => e.kind === "cancel")
    ? "canceled"
    : end?.kind === "finish"
      ? end.payload
      : "running";
  const report = compare(plan, trials, state);
  return {
    id: key,
    created: rows[0]!.occurred,
    planDigest: digestOf(plan),
    decisionKey: digestOf({ plan: digestOf(plan), experiment: key }),
    plan,
    trials,
    report,
    digest: digestOf({ plan, trials, report }),
  };
}
export function listBenchmarks(store: Store) {
  return store.db
    .prepare(
      "SELECT experiment FROM benchmark_events WHERE project_id=? AND kind='plan' ORDER BY rowid DESC",
    )
    .all(store.projectId)
    .map((row) => {
      const { id, plan, created, report } = showBenchmark(
        store,
        String(row.experiment),
      );
      return { id, suite: plan.suite, created, report };
    });
}
export function cancelBenchmark(store: Store, key: string) {
  return transaction(store.db, () => {
    const prior = showBenchmark(store, key);
    if (prior.report.state !== "running") return prior;
    append(store, key, { kind: "cancel", payload: null });
    return showBenchmark(store, key);
  });
}

export async function runBenchmark(
  store: Store,
  key: string,
  suite: string,
  candidate?: string,
  base?: string,
) {
  id(key);
  requireNew(store, key);
  const prepared = prepareComparison(store, suite, candidate, base);
  requireState(
    probe(),
    "Offline isolation unavailable. Verify sandbox-exec before running benchmarks.",
  );
  const { draft } = prepared;
  freeze(store, key, draft);
  const controller = new AbortController();
  const canceled = () => exists(store, key, "cancel");
  const interrupt = () => {
    cancelBenchmark(store, key);
    controller.abort();
  };
  const poll = setInterval(() => {
    if (canceled()) controller.abort();
  }, 50);
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    const trials: Trial[] = [];
    for (const slot of draft.order) {
      if (canceled() || !withinBudget(draft.limits, trials)) break;
      const trial = await runTrial(prepared, slot, controller.signal);
      trials.push(trial);
      append(store, key, { kind: "trial", payload: trial });
    }
    transaction(store.db, () => {
      if (!canceled())
        append(store, key, {
          kind: "finish",
          payload: trials.length < draft.order.length ? "budget" : "complete",
        });
    });
    return showBenchmark(store, key);
  } finally {
    clearInterval(poll);
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}
