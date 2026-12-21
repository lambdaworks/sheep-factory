import { machineName } from "../projects/machine.ts";
import { buildIndex } from "../factory/profile.ts";
import { inventory, validateScope } from "./scope.ts";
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
  onlyEdits,
  requireState,
  restoreWork,
} from "./git.ts";
import { save, retain, openGate, type Run } from "./records.ts";
import { result, type Input } from "./protocol.ts";

export function prepare(store: Store, r: Run) {
  requireState(
    ready(store, r.revision),
    "Check the pinned factory and adapter configuration.",
  );
  const { manifest } = showFactory(store, r.revision);
  const { stage, attempt } = r;
  const dir = mkdtempSync(join(store.root, "stage-"));
  const context: Record<string, unknown> = {
    task: r.task,
    scope: r.scope,
    feedback: r.feedback,
  };
  let instructions = "",
    model = "",
    reasoning: string | null = null;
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
    const stages = manifest.blueprint.stages;
    const index = {
      scope: 0,
      build: buildIndex(stages),
      review: stages.length - 1,
      analysis: r.analysisIndex!,
    }[stage];
    if (r.reports?.length) context.stageReports = r.reports;
    if (stage === "analysis") context.stageName = stages[index]!.name;
    const item = manifest.blueprint.stages[index]!;
    const worker = manifest.workers[item.worker]!;
    const skills = Object.values(worker.skills).map((path) => {
      const file = manifest.files.find((file) => file.path === path)!;
      return readObject(store.root, file.digest).toString();
    });
    instructions = [worker.body, item.prompt, ...skills].join("\n");
    model = worker.harness.model;
    reasoning = worker.harness.reasoningLevel;
    if (stage === "scope") context.edges = stages.at(-1)!.to;
    if (stage === "review" || (stage === "analysis" && r.candidate)) {
      Object.assign(context, {
        diff: r.candidate!.diff,
        regression: r.regression,
        check: r.check,
      });
    } else if (stage === "scope" && !r.task.files) {
      context.paths = inventory(r).paths;
    } else {
      requireState(
        git(r.work, "rev-parse", "HEAD") === r.workHead &&
          !git(r.work, "status", "--porcelain", "--ignored"),
        "Unexpected worktree edits before reading source.",
      );
      context.files = Object.fromEntries(
        (stage === "scope" ? r.task.files! : r.scope!.files).map((path) => {
          const full = pathFor(r.work, path);
          if (!existsSync(full)) return [path, null];
          requireState(
            lstatSync(full).isFile() && lstatSync(full).size < 65536,
            "Select small regular files.",
          );
          const bytes = readFileSync(full);
          requireState(
            !bytes.includes(0) && Buffer.from(bytes.toString()).equals(bytes),
            "Only UTF-8 text files can be edited.",
          );
          return [path, bytes.toString()];
        }),
      );
    }
  }
  const executionId = randomUUID();
  const input: Input = {
    executionId,
    tests: r.candidate?.tests,
    stage,
    attempt,
    adapter: r.adapter,
    seconds: r.task.seconds,
    binary: r.binary,
    auth: r.auth,
    instructions,
    context,
    model,
    reasoning,
  };
  const bytes = JSON.stringify(input);
  requireState(
    Buffer.byteLength(bytes) <= 512 * 1024,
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
    info.isFile() && info.nlink === 1 && info.size <= 512 * 1024,
    "Invalid result file.",
  );
  const bytes = readFileSync(path);
  const value = JSON.parse(bytes.toString());
  const output = <S extends typeof r.stage>(stage: S) =>
    result(stage, job.executionId, job.inputDigest, value);
  const stage = r.stage;
  const stages = showFactory(store, r.revision).manifest.blueprint.stages;
  const build = buildIndex(stages);
  function advance(index: number) {
    delete r.analysisIndex;
    if (index === build) r.stage = "build";
    else if (index === stages.length - 1) r.stage = "review";
    else {
      r.stage = "analysis";
      r.analysisIndex = index;
    }
  }
  retain(
    store,
    r,
    stage === "analysis" ? "analysis-" + r.analysisIndex : stage,
    bytes,
  );
  if (stage === "scope") {
    r.scope = output(stage);
    const legacy = r.task.files;
    if (legacy)
      requireState(
        r.scope.files.length && r.scope.files.every((p) => legacy.includes(p)),
        "Foreman exceeded original scope.",
      );
    else validateScope(r, r.scope.files);
    const edges = stages.at(-1)!.to;
    const routes = r.scope.routes;
    if (
      !Array.isArray(edges) ||
      routes.rework.to !== edges[0]!.stage ||
      routes.accept.to !== edges[1]!.stage ||
      routes.discard.to !== edges[1]!.stage
    ) {
      r.state = "inspection";
      r.reason =
        "Foreman routes conflict with the pinned blueprint. Cancel and correct the task or factory.";
    } else advance(1);
  } else if (stage === "analysis") {
    const index = r.analysisIndex!;
    (r.reports ??= []).push({
      index,
      name: stages[index]!.name,
      summary: output(stage).summary,
      beforeBuild: index < build,
    });
    advance(index + 1);
  } else if (stage === "build") {
    const build = output(stage);
    r.summary = build.summary;
    verifyWorktree(r.root, r.work, store.root);
    const clean = () =>
      git(r.work, "rev-parse", "HEAD") === r.workHead &&
      !git(r.work, "status", "--porcelain", "--ignored");
    if (!clean() && onlyEdits(r.work, r.workHead, build.edits))
      restoreWork(r.work, r.workHead);
    requireState(
      clean(),
      "Unexpected worktree edits. Preserve them for inspection.",
    );
    try {
      apply(r.work, build.edits, r.scope!.files);
      r.candidate = freeze(r.work, r.base, r.attempt, r.scope!.files);
    } catch (error) {
      restoreWork(r.work, r.workHead);
      throw error;
    }
    r.workHead = r.candidate.commit;
    retain(store, r, "patch", Buffer.from(r.candidate.diff));
    if (r.task.files)
      requireState(
        r.candidate.tests.length,
        "Legacy delivery needs the original regression evidence.",
      );
    r.stage = r.candidate.tests.length ? "regression" : "check";
  } else if (stage === "regression") {
    r.regression = output(stage);
    r.stage = "check";
  } else if (stage === "check") {
    r.check = output(stage);
    advance(build + 1);
  } else {
    r.review = output(stage);
    openGate(r);
  }
  delete r.job;
  save(store, r, stage + "_completed");
}
