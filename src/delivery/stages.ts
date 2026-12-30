import { canonical } from "../factory/profile.ts";
import { beforeWrite, requireExecution } from "./policy.ts";
import { comparison, nextGate, visitAnswers } from "./gates.ts";
import { sourceEvidence } from "./entry.ts";
import { machineName } from "../projects/machine.ts";
import {
  currentStage,
  named,
  claimSession,
  confirmSession,
  follow,
  routeEdges,
  visibleReports,
} from "./blueprint.ts";
import { artifactContext, recordArtifacts } from "./artifacts.ts";
import {
  inventory,
  references,
  text,
  textLimit,
  validateReferences,
  validateScope,
} from "./scope.ts";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hash } from "../digest.ts";
import { type Job } from "../runtime/jobs.ts";
import { readObject } from "../storage/artifacts.ts";
import { ready, showFactory } from "../factory/revisions.ts";
import type { Store } from "../storage/store.ts";
import {
  git,
  verifyWorktree,
  apply,
  freeze,
  materialize,
  pathFor,
  changedPaths,
  onlyEdits,
  requireState,
  readable,
  restoreWork,
  tidy,
} from "./git.ts";
import { save, retain, type Run } from "./records.ts";
import { brokerLog, type StageMcp } from "../mcp/launch.ts";
import { requireMcp } from "../mcp/approvals.ts";
import { capturedImage } from "../mcp/images.ts";
import { result, type Input } from "./protocol.ts";

export function prepare(store: Store, r: Run) {
  requireState(
    ready(store, r.revision),
    "Check the pinned factory and adapter configuration.",
  );
  const { manifest } = showFactory(store, r.revision);
  requireExecution(manifest, r.root, r.base, r.entry);
  const { stage, attempt } = r;
  const dir = mkdtempSync(join(store.root, "stage-"));
  const images: string[] = [];
  const context: Record<string, unknown> = {
    task: r.task,
    scope: r.scope,
    feedback: r.feedback,
  };
  let session: Input["session"], runtime: Input["runtime"];
  let instructions = "",
    model = "",
    reasoning: string | null = null,
    mcp: StageMcp | undefined;
  if (stage === "check" || stage === "regression") {
    requireState(
      manifest.settings.checks.length === 1 &&
        manifest.settings.checks[0]?.id === "node-test",
      "An independent node-test plan is required.",
    );
    const copy = join(dir, "copy");
    mkdirSync(copy, { mode: 0o700 });
    materialize(r.work, copy, r.candidate!, stage === "regression");
  } else {
    const b = manifest.blueprint;
    const item = currentStage(b, r);
    const binding = b.plan && !r.entry ? claimSession(b, r, item) : undefined;
    session = binding?.session;
    const workerName = binding?.worker ?? item.worker;
    const worker = manifest.workers[workerName]!;
    runtime = r.pins?.[workerName];
    requireState(
      !r.pins || runtime?.type === worker.harness.type,
      "Missing pinned worker harness.",
    );
    const routing = stage === "route";
    if (worker.mcp && r.adapter !== "demo" && !routing) {
      requireMcp(store, worker.mcp);
      mcp = { root: r.work, scope: store.projectId, servers: worker.mcp };
    }
    const parent =
      item.start && (!routing || r.routing?.entry) ? item.name : item.parent;
    const artifacts = artifactContext(
      store,
      r,
      !routing && !parent && worker.harness.type === "codex"
        ? images
        : undefined,
    );
    const described = (list: NonNullable<Run["reports"]>) =>
      list.map(({ name, summary, evidenceKey, index }) => ({
        name,
        summary,
        ...artifacts(evidenceKey ?? "analysis-" + index),
      }));
    const reports = visibleReports(r, parent);
    if (reports?.length) context.stageReports = described(reports);
    if (parent) {
      const scope = named(b, parent);
      context.enclosingScope = {
        name: parent,
        inputs: scope.inputs,
        outputs: scope.outputs,
      };
      if (scope.inputs) {
        const prior = visibleReports(r, scope.parent);
        if (prior?.length) context.handoff = described(prior);
      }
    }
    if (stage === "analysis" || routing) context.stageName = item.name;
    const offset = parent
      ? r.frames?.find((frame) => frame.name === parent)?.answerOffset
      : 0;
    const answers = r.answers
      ?.slice(offset ?? 0)
      .filter(
        (a) =>
          a.answer &&
          a.parent === parent &&
          (a.attempt === attempt || !a.candidate),
      );
    if (answers?.length)
      context.gateAnswers = answers.map(
        ({ stage, name, answer, feedback }) => ({
          stage,
          name,
          answer,
          ...(feedback && { feedback }),
        }),
      );
    if (routing) {
      context.conditions = r.routing!.condition
        ? [r.routing!.condition]
        : routeEdges(b, r).map((e) => e.when);
      if (r.review) context.review = r.review;
      if (r.summary) context.build = r.summary;
    }
    if ((b.plan || r.entry) && !routing) {
      context.inputs = item.inputs;
      context.expectedOutput = item.outputs;
    }
    const skills = Object.values(worker.skills).map((path) => {
      const file =
        manifest.components?.effective.find((f) => f.path === path) ??
        manifest.files.find((file) => file.path === path)!;
      return readObject(store.root, file.digest).toString();
    });
    instructions = [
      worker.body,
      routing
        ? "Evaluate the pinned route conditions."
        : item.start
          ? "Summarize only the declared result from this scope."
          : item.prompt,
      ...skills,
    ].join("\n");
    model = worker.harness.model;
    reasoning = worker.harness.reasoningLevel;
    if (stage === "scope")
      context.edges = b.stages.find((s) => s.gates?.disposition)!.to;
    if (r.entry) {
      if (r.entry.sourceRun)
        context.sourceRun = sourceEvidence(
          store,
          r.entry.sourceRun,
          r.entry.digest,
        );
      else context.paths = inventory(r, instructions);
    } else if (routing && !r.scope) {
      context.entry = true;
    } else if (
      stage === "review" ||
      ((stage === "analysis" || routing) && r.candidate)
    ) {
      Object.assign(context, {
        diff: readable(r.candidate!.diff),
        build: r.summary,
        regression: r.regression,
        check: r.check,
        ...(!parent && artifacts("build")),
      });
    } else if (stage === "scope" && !r.task.files) {
      context.paths = inventory(r, instructions);
    } else {
      tidy(r.work);
      requireState(
        git(r.work, "rev-parse", "HEAD") === r.workHead &&
          !git(r.work, "status", "--porcelain", "--ignored"),
        "Unexpected worktree edits before reading source.",
      );
      const opaque: { path: string; bytes: number; reason: string }[] = [];
      context.files = Object.fromEntries(
        (stage === "scope" ? r.task.files! : r.scope!.files).flatMap(
          (path): [string, string | null][] => {
            const full = pathFor(r.work, path);
            if (!existsSync(full)) return [[path, null]];
            const size = lstatSync(full).size;
            requireState(lstatSync(full).isFile(), "Select regular files.");
            if (size > textLimit) {
              opaque.push({ path, bytes: size, reason: "large" });
              return [];
            }
            const bytes = readFileSync(full);
            if (!text(bytes)) {
              opaque.push({ path, bytes: size, reason: "binary" });
              return [];
            }
            return [[path, bytes.toString()]];
          },
        ),
      );
      if (opaque.length) context.opaque = opaque;
    }
    if (r.scope && stage !== "scope") {
      const found = references(r);
      if (Object.keys(found.references).length)
        context.references = found.references;
      if (found.skipped.length) context.skippedReferences = found.skipped;
    }
  }
  const executionId = randomUUID();
  const input: Input = {
    executionId,
    session,
    tests: r.candidate?.tests,
    stage,
    attempt,
    adapter: r.adapter,
    seconds: r.task.seconds,
    runtime,
    ...(!runtime && { binary: r.binary, auth: r.auth }),
    instructions,
    context,
    ...(images.length && { images }),
    model,
    reasoning,
    ...(mcp ? { mcp } : {}),
  };
  const bytes = JSON.stringify(input);
  requireState(
    Buffer.byteLength(bytes) <= 4 * 1024 * 1024,
    "Stage input exceeds the local budget.",
  );
  writeFileSync(join(dir, "input.json"), bytes, {
    mode: 0o600,
    flag: "wx",
    flush: true,
  });
  const job: Job = {
    requestId: r.runId,
    executionId,
    stage,
    attempt,
    machine: machineName(store.db),
    project: r.root,
    directory: dir,
    inputDigest: hash(bytes),
    argv: [
      process.execPath,
      fileURLToPath(new URL("./worker.ts", import.meta.url)),
      hash(bytes),
    ],
  };
  r.job = job;
  save(store, r, "dispatch_claimed");
  return job;
}

export function consume(store: Store, r: Run, job: Job) {
  requireState(
    job.directory.startsWith(store.root + "/stage-") &&
      lstatSync(job.directory).isDirectory(),
    "Unknown stage directory.",
  );
  const path = join(job.directory, "result.json"),
    info = lstatSync(path);
  requireState(
    info.isFile() && info.nlink === 1 && info.size <= 4 * 1024 * 1024,
    "Invalid result file.",
  );
  const bytes = readFileSync(path);
  const value = JSON.parse(bytes.toString());
  const payload = result(
    r.stage,
    job.executionId,
    job.inputDigest,
    value,
    r.claimedSession
      ? (r.pins?.[r.claimedSession.worker]?.type ?? true)
      : false,
  );
  const output = <S extends typeof r.stage>(stage: S) => {
    requireState(stage === r.stage, "Unexpected stage result.");
    return payload as import("./protocol.ts").Results[S];
  };
  const stage = r.stage;
  const { manifest } = showFactory(store, r.revision);
  const b = manifest.blueprint;
  const item = currentStage(b, r);
  const review = b.stages.find((s) => s.gates?.disposition)!;
  const advance = () => nextGate(b, r, item);
  const prefix = r.candidate ? "post-" : "plan-";
  const first = "analysis-" + r.analysisIndex;
  const key = r.routing?.condition
    ? prefix + "condition-" + r.pendingGate!.visit + "-" + r.pendingGate!.index
    : stage === "route"
      ? prefix + "route-" + (r.routeLog?.length ?? 0)
      : stage === "analysis"
        ? r.evidence[first]
          ? prefix + first + "-" + r.reports!.length
          : first
        : stage;
  retain(store, r, key, bytes);
  const calls = join(job.directory, brokerLog);
  const usedMcp = existsSync(calls);
  if ("artifacts" in payload) {
    for (const [i, artifact] of (payload.artifacts ?? []).entries()) {
      if (artifact.type !== "png") continue;
      requireState(
        usedMcp,
        "Screenshots require a tool response from this stage.",
      );
      retain(store, r, key + ":" + i, capturedImage(calls, artifact.source));
    }
  }
  if (usedMcp) {
    const log = readFileSync(calls);
    if (log.length) retain(store, r, key + "-mcp", log.subarray(0, 512 * 1024));
    const discarded = stage !== "build" ? changedPaths(r.work, r.workHead) : [];
    if (discarded.length) {
      restoreWork(r.work, r.workHead);
      const note =
        "\n\nDiscarded MCP changes to " +
        discarded.slice(0, 5).join(", ") +
        (discarded.length > 5
          ? " and " + (discarded.length - 5) + " more"
          : "") +
        ". Only the build stage keeps file changes.";
      if ("summary" in payload && typeof payload.summary === "string")
        payload.summary += note;
    }
  }
  if (r.claimedSession) {
    confirmSession(
      r,
      item,
      r.claimedSession.worker,
      value.session,
      "summary" in payload ? payload.summary : undefined,
    );
  }
  if (stage === "route") {
    const { from, entry, condition, visit } = r.routing!;
    const assessment = output(stage);
    if (condition) {
      const q = r.pendingGate!;
      requireState(
        assessment.matches.length === 1 && assessment.reason.trim(),
        "Expected a single gate assessment with evidence.",
      );
      nextGate(b, r, item, q.index, q.visit, assessment);
    } else {
      const edges = routeEdges(b, r);
      if (visit !== undefined) {
        const answers = visitAnswers(r, from, visit);
        edges.forEach((e, i) => {
          const match = comparison(e.when, answers);
          if (match !== undefined && i < assessment.matches.length)
            assessment.matches[i] = match;
        });
      }
      follow(b, r, from, edges, entry, assessment);
    }
  } else if (stage === "scope") {
    r.scope = output(stage);
    const legacy = r.task.files;
    if (legacy)
      requireState(
        r.scope.files.length && r.scope.files.every((p) => legacy.includes(p)),
        "Foreman exceeded original scope.",
      );
    else validateScope(r, r.scope.files);
    if (r.scope.references?.length) validateReferences(r, r.scope.references);
    const edges = review.to;
    const routes = r.scope.routes;
    if (
      !Array.isArray(edges) ||
      routes.rework.to !== edges[0]!.stage ||
      routes.accept.to !== edges[1]!.stage ||
      routes.discard.to !== edges[1]!.stage
    ) {
      r.state = "inspection";
      delete r.scope;
      r.reason =
        "Foreman routes conflict with the pinned blueprint. Resume to request a fresh scope proposal.";
    } else advance();
  } else if (stage === "analysis") {
    const index = r.analysisIndex!;
    if (item.start) {
      requireState(
        r.frames?.pop()?.name === item.name,
        "Unexpected child result.",
      );
      if (item.mode === "child" && r.sessions)
        delete r.sessions["scope/" + item.name];
    }
    (r.reports ??= []).push({
      index,
      name: item.name,
      parent: item.parent,
      evidenceKey: key,
      summary: output(stage).summary,
      beforeBuild: !r.candidate,
    });
    recordArtifacts(r, key, item.name, output(stage), item.parent);
    advance();
  } else if (stage === "build") {
    const build = output(stage);
    r.summary = build.summary;
    verifyWorktree(r.root, r.work, store.root);
    tidy(r.work);
    const clean = () =>
      git(r.work, "rev-parse", "HEAD") === r.workHead &&
      !git(r.work, "status", "--porcelain", "--ignored");
    const served = usedMcp ? changedPaths(r.work, r.workHead) : [];
    const outside = served.find((p) => !r.scope!.files.includes(p));
    requireState(
      !outside,
      "An MCP server changed " +
        outside +
        ", which is outside the scope. Preserve it for inspection.",
    );
    if (
      !served.length &&
      !clean() &&
      onlyEdits(r.work, r.workHead, build.edits)
    )
      restoreWork(r.work, r.workHead);
    requireState(
      served.length || clean(),
      "Unexpected worktree edits. Preserve them for inspection.",
    );
    const hooks = manifest.execution?.workers[item.worker]?.hooks;
    if (hooks?.length) {
      const result = beforeWrite(hooks, r.root, r.base, r.work, build.edits, {
        id: r.runId,
        worker: item.worker,
        model: manifest.workers[item.worker]!.harness.model ?? "",
        attempt: r.attempt,
      });
      (r.policyEvents ??= []).push(...result.events);
      retain(store, r, "policy", Buffer.from(canonical(r.policyEvents)));
      if (result.reason) {
        r.reason = result.reason;
        r.state = result.fail ? "failed" : "inspection";
        delete r.job;
        save(store, r, "write_denied");
        return;
      }
    }
    try {
      apply(r.work, build.edits, r.scope!.files);
      r.candidate = freeze(r.work, r.base, r.attempt, r.scope!.files);
    } catch (error) {
      restoreWork(r.work, r.workHead);
      throw error;
    }
    r.workHead = r.candidate.commit;
    recordArtifacts(r, key, item.name, build);
    retain(store, r, "patch", Buffer.from(r.candidate.diff));
    if (r.task.files)
      requireState(
        r.candidate.tests.length,
        "Legacy delivery needs the original regression evidence.",
      );
    if (!manifest.settings.checks.length && !r.task.files) {
      r.check = {
        empty: true,
        skipped: true,
        argv: [],
        nodeVersion: "",
        exit: 0,
        log: "This factory has no automated checks.",
        durationMs: 0,
      };
      advance();
    } else r.stage = r.candidate.tests.length ? "regression" : "check";
  } else if (stage === "regression") {
    r.regression = output(stage);
    r.stage = "check";
  } else if (stage === "check") {
    r.check = output(stage);
    advance();
  } else {
    r.review = output(stage);
    advance();
  }
  delete r.job;
  save(
    store,
    r,
    stage === "review" && !r.gate ? "review_recorded" : stage + "_completed",
  );
  if (stage !== "review" && r.gate) save(store, r, "review_completed");
}
