import { currentArtifacts } from "../delivery/artifacts.ts";
import {
  assess,
  issues,
  hostArch,
  workflowWorkers,
} from "../delivery/policy.ts";
import { entryOptions } from "../delivery/entry.ts";
import { machineName } from "../projects/machine.ts";
import { discoverFactories } from "../factory/destination.ts";
import { recoverSave } from "../factory/save.ts";
import {
  resolveDraft,
  committedTree,
  followCommit,
  type Follow,
} from "../factory/follow.ts";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import {
  checkout,
  committedFiles,
  repositoryStatus,
} from "../factory/repository.ts";
import { recoverPublication } from "../factory/publication.ts";
import { passesReview } from "../delivery/decision.ts";
import { qualityDetail } from "../quality/report.ts";
import { type Store } from "../storage/store.ts";
import { git, readable } from "../delivery/git.ts";
import { findCodex } from "../delivery/codex.ts";
import { demoCommit, demoTask } from "../delivery/demo.ts";
import {
  history,
  load,
  verifyEvidence,
  inboxRuns,
} from "../delivery/records.ts";
import {
  active,
  disconnected,
  showFactory,
  showSnapshot,
  ready,
  listRevisions,
  revisionSource,
} from "../factory/revisions.ts";
import { owner, startQueued, wake } from "../delivery/coordinator.ts";
import { queuePositions } from "../delivery/queue.ts";
import { capacity, projectCapacity } from "../projects/registry.ts";
import { mapping, rootFile } from "../factory/source.ts";
import { readObject } from "../storage/artifacts.ts";
import type { Manifest } from "../factory/resolve.ts";
import { taskScorerFile } from "../factory/scorers.ts";
import { commitCache } from "./commit-cache.ts";

function promptSources(store: Store, manifest: Manifest) {
  const config =
    manifest.components?.effective.find((f) => f.path === rootFile) ??
    manifest.files.find((f) => f.path === rootFile)!;
  return promptPaths(readObject(store.root, config.digest).toString("utf8"));
}
export function promptPaths(yaml: string) {
  const { blueprint } = mapping(rootFile, yaml) as {
    blueprint: {
      stages: Record<string, import("../factory/portable.ts").Stage>;
    };
  };
  const paths = new Map<string, string>();
  function walk(stages: typeof blueprint.stages) {
    for (const [name, s] of Object.entries(stages)) {
      paths.set(
        name,
        typeof s.prompt === "string" || !s.prompt ? rootFile : s.prompt.file,
      );
      if (s.stages) walk(s.stages);
    }
  }
  walk(blueprint.stages);
  return paths;
}

function workerPlan(manifest: Manifest) {
  const { workers, blueprint } = manifest;
  return {
    entryOptions: entryOptions(manifest),
    needsSessions: !!blueprint.plan,
    workers: Object.fromEntries(
      Object.entries(workers).map(([name, w]) => [
        name,
        { ...w.harness, mcp: !!w.mcp },
      ]),
    ),
  };
}
export function draftPreview(store: Store) {
  try {
    const { revision, manifest } = resolveDraft(store);
    return {
      draftGraph: {
        revision,
        ...workerPlan(manifest),
        required: workflowWorkers(manifest),
        settings: manifest.settings,
        scorers: manifest.scorers,
        scorer: manifest.scorer,
        stages: manifest.blueprint.stages.map((stage) => {
          const h = manifest.workers[stage.worker]!.harness;
          return {
            name: stage.name,
            worker: stage.worker,
            harness: h.type,
            model: h.model,
            reasoning: h.reasoningLevel,
            offPath: stage.offPath,
          };
        }),
      },
    };
  } catch (error) {
    return {
      draftIssue:
        error instanceof Error ? error.message : "Check your workflow edits.",
    };
  }
}
function blueprint(store: Store, revision: string, base: string) {
  const { manifest } = showSnapshot(store, revision);
  if ("inspection" in manifest)
    return {
      revision,
      name: manifest.name,
      source: revisionSource(store, revision),
      ready: false,
      inspection: true,
      diagnostics: manifest.diagnostics,
      stages: [],
      sources: manifest.files.map((f) => f.path),
    };
  const { settings, workers, blueprint } = manifest;
  const required = workflowWorkers(manifest);
  const workerChecks = assess(manifest, store.projectRoot, base, [
    ...new Set([...required, ...Object.keys(workers)]),
  ]).map((row) => ({
    ...row,
    reason:
      row.issue &&
      issues[row.issue] +
        (row.hookPath && row.issue !== "format"
          ? " (" + row.hookPath + ")"
          : ""),
  }));
  const prompts = promptSources(store, manifest);
  const stages = blueprint.stages.map((stage) => {
    const role = workers[stage.worker]!;
    return {
      name: stage.name,
      worker: stage.worker,
      workerSource: role.file,
      promptSource: prompts.get(stage.name),
      inputs: stage.inputs,
      outputs: stage.outputs,
      reasoning: role.harness.reasoningLevel,
      harness: role.harness.type,
      prompt: stage.prompt,
      mode: stage.mode,
      to: stage.to,
      start: stage.start?.to,
      parent: stage.parent,
      offPath: stage.offPath,
      gates: stage.gates,
      gateOrder: stage.gateOrder,
      model: role.harness.model,
      role: role.role,
      skills: role.skills,
    };
  });
  return {
    name: manifest.name,
    diagnostics: manifest.diagnostics,
    source: revisionSource(store, revision),
    revision,
    settings,
    components: manifest.components,
    execution: manifest.execution,
    ...workerPlan(manifest),
    required,
    workerChecks,
    compatibility: workerChecks.slice(0, required.length),
    host: { platform: process.platform, arch: hostArch },

    start: blueprint.start,
    branched:
      Array.isArray(blueprint.start) ||
      stages.some(
        (s) =>
          s.start ||
          s.offPath ||
          (!s.gates?.disposition && Array.isArray(s.to)),
      ),
    automations: manifest.automations?.map(
      ({ name, displayName, enabled }) => ({ name, displayName, enabled }),
    ),
    scorer: manifest.scorer && {
      name: manifest.scorer.name,
      model: manifest.scorer.model,
      passingScore: manifest.scorer.passingScore,
      samplingRate: manifest.scorer.samplingRate,
      source: taskScorerFile(manifest),
    },
    scorers: manifest.scorers?.map(
      ({ name, model, passingScore, samplingRate, target, file }) => ({
        name,
        model,
        passingScore,
        samplingRate,
        target,
        source: file,
      }),
    ),
    stages,
    ready: ready(store, revision),
    sources: manifest.files.map((file) => file.path),
  };
}

function visibleArtifacts(run: ReturnType<typeof load>) {
  const stage = run.state === "await_gate" && run.pendingGate?.stage;
  const report = run.reports?.findLast((item) => item.name === stage);
  const key = report?.evidenceKey ?? (report && "analysis-" + report.index);
  const shown = currentArtifacts(run).filter((item) => !item.parent);
  return shown.map(({ key: evidence, ...item }) => ({
    ...item,
    asked:
      !!stage &&
      item.stage === stage &&
      (report ? evidence === key : evidence === "build"),
  }));
}

export function detail(store: Store, id: string) {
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
    pins:
      run.pins &&
      Object.fromEntries(
        Object.entries(run.pins).map(
          ([name, { type, model, version, auth, reasoningLevel }]) => [
            name,
            { type, model, version, auth, reasoningLevel },
          ],
        ),
      ),
    runId: id,
    hasJob: !!run.job,
    coordinated: owner(store, id),
    entry: run.entry,
    answers: run.answers,
    pendingGate: run.state === "await_gate" ? run.pendingGate : undefined,
    replaces: run.replaces,
    exhausted: run.exhausted,
    version: run.version,
    state: run.state,
    task: run.task,
    taskType: run.taskType,
    revision: run.revision,
    draftFactory: run.draftFactory,
    dismissed: run.dismissed,
    workName: basename(run.work),
    worktree:
      existsSync(run.work) && !["accepted", "discarded"].includes(run.state)
        ? run.work
        : null,
    stage: run.stage,
    artifacts: visibleArtifacts(run),
    reports: run.reports?.filter((report) => !report.parent),
    gateEvidence:
      run.state === "await_gate"
        ? run.reports?.findLast(
            (report) => report.name === run.pendingGate?.stage,
          )?.summary
        : undefined,
    cursor: run.cursor,
    routeBlocked: run.routeBlocked,
    routePending: !!run.routing,
    routeLog: run.routeLog,
    visits: run.visits?.map((visit) =>
      visit.parent ? { ...visit, summary: undefined } : visit,
    ),
    analysisName:
      run.analysisIndex !== undefined && ready(store, run.revision)
        ? showFactory(store, run.revision).manifest.blueprint.stages[
            run.analysisIndex
          ]?.name
        : undefined,
    terminal: run.job?.address
      ? { terminal: run.job.address, executionId: run.job.executionId }
      : null,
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
      diff: readable(candidate.diff),
      tree: candidate.tree,
    },
    canAccept: !issue && run.state === "await_owner" && passesReview(run),
    policyEvents: run.policyEvents,
    events: history(store, id),
    quality: qualityDetail(store, id),
  };
}

export function snapshot(
  store: Store,
  selected?: string,
  inspect?: string | null,
  recover = true,
) {
  recoverPublication(store);
  const interruptedSave = recoverSave(store);
  const root = store.projectRoot;
  const status = git(root, "status", "--porcelain=v2", "--branch").split("\n");
  const base = status
    .find((line) => line.startsWith("# branch.oid "))
    ?.slice("# branch.oid ".length);
  if (!base || !/^[0-9a-f]{40,64}$/.test(base))
    throw Error("The checkout has no commit.");
  const cached = commitCache(store, base);
  let committed: Follow;
  try {
    committed = followCommit(store, base, (folder) =>
      cached("tree:" + folder, () => committedTree(store, base, folder)),
    );
  } catch (error) {
    committed = {
      status: "invalid",
      commit: "",
      message: error instanceof Error ? error.message : "Unavailable.",
    };
  }
  const { activeRevision, generation } = active(store);
  const repository = repositoryStatus(
    store,
    activeRevision,
    committed.status === "none"
      ? undefined
      : cached("files:" + checkout(store)?.directory, () =>
          committedFiles(store, base),
        ),
  );
  const removal = !activeRevision && disconnected(store);
  const savedRevisions = listRevisions(store);
  const revisions = removal
    ? savedRevisions.filter((r) => r.digest === removal.setup_revision)
    : savedRevisions;
  const revision = inspect ?? activeRevision ?? revisions[0]?.digest;
  let graph,
    diagnostic = "";
  if (revision) {
    try {
      graph = blueprint(store, String(revision), base);
      if (graph.inspection) {
        const issue = graph.diagnostics.find((d) => d.severity === "error")!;
        diagnostic = issue.file + " " + issue.field + " · " + issue.message;
      } else if (!graph.ready)
        diagnostic = "The pinned adapter or check plan is unavailable.";
    } catch {
      diagnostic =
        "Factory evidence is missing or invalid. Restore the original imported files.";
    }
  }
  if (recover)
    try {
      startQueued(store, false);
    } catch {}
  const positions = queuePositions(store);
  const settings = store.db
    .prepare("SELECT counts,activity FROM project_settings WHERE project_id=?")
    .get(store.projectId);
  const runs = inboxRuns(store);
  for (const run of runs) {
    const position = positions.get(String(run.runId));
    if (position) run.queuePosition = position;
  }
  for (const run of runs)
    if (
      recover &&
      run.managed &&
      ["running", "canceling", "accepting"].includes(String(run.state))
    )
      wake(store, String(run.runId));
  return {
    root,
    ...(store.worktree ? { worktree: store.worktree } : {}),
    projectId: store.projectId,
    machine: machineName(store.db),
    base,
    dirty: status.some((line) => line && !line.startsWith("#")),
    committed,
    revisions,
    repository,
    ...(interruptedSave ? { interruptedSave } : {}),
    discovered:
      !activeRevision && !revisions.length ? discoverFactories(store) : [],
    showProjectCounts: settings?.counts === 1,
    showActivity: settings?.activity === 1,
    activeRevision,
    generation,
    graph,
    diagnostic,
    demo: cached("demo", () => demoCommit(root, base)) ? demoTask : null,
    codex: !!findCodex(store.root, root),
    runs,
    parallel: { project: projectCapacity(store), machine: capacity(store) },
    detail: selected ? detail(store, selected) : null,
    refreshed: new Date().toISOString(),
  };
}
