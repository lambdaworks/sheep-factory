import { qualityDetail } from "../quality/report.ts";
import { hostname } from "node:os";
import { projectRoot } from "../jobs.ts";
import { type Store } from "../store.ts";
import { git } from "../delivery/git.ts";
import { findCodex } from "../delivery/codex.ts";
import { buggy, demoTask } from "../delivery/demo.ts";
import { history, load, verifyEvidence } from "../delivery/records.ts";
import { active, showFactory, ready } from "../factory/revisions.ts";
import { wake } from "./coordinator.ts";

export function isDemo(root: string) {
  try {
    return (
      git(root, "show", "HEAD:reminders.mjs") === buggy.trimEnd() &&
      !git(root, "ls-tree", "HEAD", "--", "retry.test.mjs")
    );
  } catch {
    return false;
  }
}

function blueprint(store: Store, revision: string) {
  const { manifest } = showFactory(store, revision);
  const { settings, workers, blueprint } = manifest;
  const stages = blueprint.stages.map((stage) => {
    const role = workers[stage.worker]!;
    return {
      name: stage.name,
      worker: stage.worker,
      prompt: stage.prompt,
      mode: stage.mode,
      to: stage.to,
      gates: stage.gates,
      model: role.harness.model,
      role: role.role,
      skills: role.skills,
    };
  });
  return {
    name: manifest.name,
    source:
      store.db
        .prepare(
          "SELECT source FROM factory_imports WHERE project_id=? AND revision=? ORDER BY rowid DESC LIMIT 1",
        )
        .get(store.projectId, revision)?.source ?? null,
    revision,
    settings,
    stages,
    ready: ready(store, revision),
    sources: manifest.files.map((file) => file.path),
  };
}

function detail(store: Store, id: string) {
  const run = load(store, id);
  let issue = "";
  if (run.state === "await_owner") {
    try {
      verifyEvidence(store, run);
    } catch {
      issue = "Review evidence is missing or changed.";
    }
    if (!ready(store, run.revision)) issue = "Pinned factory is unavailable.";
  }
  const { candidate, gate, review, regression, check } = run;
  return {
    runId: id,
    version: run.version,
    state: run.state,
    task: run.task,
    taskType: run.taskType,
    revision: run.revision,
    stage: run.stage,
    attempt: run.attempt,
    limit: run.limit,
    adapter: run.adapter,
    base: run.base,
    reason: run.reason,
    scope: run.scope,
    summary: run.summary,
    branch: run.branch,
    gate,
    review,
    regression,
    check,
    issue,
    candidate: candidate && {
      digest: candidate.digest,
      diff: candidate.diff,
      tree: candidate.tree,
    },
    canAccept:
      !issue &&
      run.state === "await_owner" &&
      regression?.exit === 1 &&
      check?.exit === 0 &&
      !!review &&
      !review.findings.some((f) => f.severity === "blocking"),
    events: history(store, id),
    quality: qualityDetail(store, id),
  };
}

export function snapshot(
  store: Store,
  selected?: string,
  inspect?: string,
  recover = true,
) {
  const root = projectRoot();
  const base = git(root, "rev-parse", "HEAD");
  const { activeRevision, generation } = active(store);
  const revisions = store.db
    .prepare(
      "SELECT digest,imported FROM factory_revisions WHERE project_id=? ORDER BY rowid DESC",
    )
    .all(store.projectId);
  const revision = inspect ?? activeRevision ?? revisions[0]?.digest;
  let graph,
    diagnostic = "";
  if (revision) {
    try {
      graph = blueprint(store, String(revision));
      if (!graph.ready)
        diagnostic = "The pinned adapter or check plan is unavailable.";
    } catch {
      diagnostic =
        "Factory evidence is missing or invalid. Restore the original imported files.";
    }
  }
  const runs = store.db
    .prepare(
      `SELECT d.run_id AS runId,d.version,d.updated,d.state,d.revision,
   start.occurred AS started,json_extract(e.snapshot,'$.task.task') AS title,
   json_extract(e.snapshot,'$.attempt') AS attempt,json_extract(e.snapshot,'$.stage') AS stage,
   json_extract(e.snapshot,'$.branch') AS branch,c.run_id AS managed
   FROM deliveries d JOIN delivery_events e USING(project_id,run_id,version)
   JOIN delivery_events start ON start.project_id=d.project_id AND start.run_id=d.run_id AND start.version=1
   LEFT JOIN delivery_coordinators c ON c.project_id=d.project_id AND c.run_id=d.run_id
   WHERE d.project_id=? ORDER BY d.updated DESC`,
    )
    .all(store.projectId);
  for (const run of runs)
    if (
      recover &&
      run.managed &&
      ["running", "canceling", "accepting"].includes(String(run.state))
    )
      wake(store, String(run.runId));
  return {
    root,
    projectId: store.projectId,
    machine: hostname(),
    base,
    dirty: !!git(root, "status", "--porcelain"),
    revisions,
    activeRevision,
    generation,
    graph,
    diagnostic,
    demo: isDemo(root) ? demoTask : null,
    codex: !!findCodex(store.root, root),
    runs,
    detail: selected ? detail(store, selected) : null,
    refreshed: new Date().toISOString(),
  };
}
