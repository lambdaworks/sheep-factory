import { execFile } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv } from "ajv";
import { apply, requireState } from "../delivery/git.ts";
import { offlineNode, scratch } from "../delivery/isolation.ts";
import { schemas, type Results } from "../delivery/protocol.ts";
import { digestOf } from "../improve/replay.ts";
import { provenance, type Prepared, type Slot } from "./plan.ts";

export const validBuild = new Ajv({ ownProperties: true }).compile<
  Results["build"]
>(schemas.build);
export type Trial = Slot & {
  provenance?: ReturnType<typeof provenance>;
  commit: string;
  inputDigest: string;
  durationMs: number;
  costUsd: number;
  editsDigest?: string;
  checks?: boolean;
  acceptance?: boolean;
  status: "complete" | "timeout" | "canceled" | "failed";
  detail?: string;
};

function execute(
  root: string,
  args: string[],
  deadline: number,
  signal: AbortSignal,
) {
  const job = offlineNode(root, args);
  const remaining = Math.ceil(deadline - performance.now());
  if (remaining <= 0) throw Error("timeout");
  signal.throwIfAborted();
  return new Promise<{ exit: number; output: string }>((resolve, reject) => {
    const child = execFile(
      job.program,
      job.args,
      {
        cwd: job.cwd,
        env: job.env,
        encoding: "utf8",
        killSignal: "SIGKILL",
        timeout: remaining,
        maxBuffer: 1024 * 1024,
      },
      (error, output) => {
        signal.removeEventListener("abort", stop);
        if (signal.aborted) return reject(Error("canceled"));
        if (
          performance.now() >= deadline ||
          (error?.killed && error.signal === "SIGKILL")
        )
          return reject(Error("timeout"));
        if (error && error.code !== 1) return reject(Error("sandbox failed"));
        resolve({ exit: error ? 1 : 0, output });
      },
    );
    function stop() {
      child.kill("SIGKILL");
    }
    signal.addEventListener("abort", stop, { once: true });
  });
}

const invoke = `import build from "./builder.mjs";
import {readFileSync} from "node:fs";
const result=await build(JSON.parse(readFileSync("input.json","utf8")));
console.log(JSON.stringify(result));`;

async function judge(
  root: string,
  code: string,
  deadline: number,
  signal: AbortSignal,
) {
  const path = "frozen.test.mjs";
  writeFileSync(join(root, path), code);
  const { exit, output } = await execute(
    root,
    ["--test", "--test-isolation=none", "--test-reporter=tap", "--", path],
    deadline,
    signal,
  );
  const count = (name: string) => {
    const matches = [
      ...output.matchAll(new RegExp("^# " + name + " ([0-9]+)$", "gm")),
    ];
    return matches.length === 1 ? Number(matches[0]![1]) : NaN;
  };
  const tests = count("tests"),
    passed = count("pass"),
    failed = count("fail");
  requireState(
    tests > 0 &&
      tests === passed + failed &&
      (exit === 0 ? passed === tests : failed > 0),
    "Missing or inconsistent test results.",
  );
  return exit === 0;
}

export async function grade(
  trial: Pick<Trial, "editsDigest" | "checks" | "acceptance">,
  task: Prepared["suite"]["tasks"][number],
  files: Record<string, string>,
  edits: Results["build"]["edits"],
  deadline: number,
  signal: AbortSignal,
  enter: (stage: string) => void,
) {
  const root = scratch();
  try {
    apply(
      root,
      Object.entries(files).map(([path, content]) => ({
        path,
        content,
        executable: false,
      })),
      task.files,
    );
    apply(root, edits, task.files);
    trial.editsDigest = digestOf(edits);
    for (const kind of ["checks", "acceptance"] as const) {
      enter(kind);
      trial[kind] = await judge(root, task[kind], deadline, signal);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export async function runTrial(
  p: Prepared,
  slot: Slot,
  signal: AbortSignal,
): Promise<Trial> {
  const task = p.suite.tasks.find((t) => t.id === slot.id)!,
    files = p.sources.get(task.id)!;
  const start = performance.now(),
    deadline = start + p.suite.config.timeoutMs;
  const trial: Trial = {
    ...slot,
    provenance: provenance(p.draft, p.worker, slot),
    commit: task.commit,
    inputDigest: digestOf(files),
    durationMs: 0,
    costUsd: 0,
    status: "failed",
  };
  let build = "";
  let stage = "builder";
  try {
    build = scratch();
    writeFileSync(join(build, "builder.mjs"), p.program);
    writeFileSync(
      join(build, "input.json"),
      JSON.stringify({
        instructions: p.builders[slot.arm].instructions,
        prompt: task.prompt,
        files,
        ...(p.draft.configurations
          ? { harness: p.builders[slot.arm].harness }
          : {}),
      }),
    );
    const { exit, output } = await execute(
      build,
      ["--input-type=module", "-e", invoke],
      deadline,
      signal,
    );
    requireState(exit === 0, "Builder failed.");
    const result: unknown = JSON.parse(output);
    requireState(validBuild(result), "Invalid builder response.");
    await grade(
      trial,
      task,
      files,
      result.edits,
      deadline,
      signal,
      (kind) => (stage = kind),
    );
    trial.status = performance.now() > deadline ? "timeout" : "complete";
  } catch (error) {
    trial.status = signal.aborted
      ? "canceled"
      : error instanceof Error && error.message === "timeout"
        ? "timeout"
        : "failed";
    trial.detail = stage + " " + trial.status;
  } finally {
    if (build) rmSync(build, { recursive: true, force: true });
    trial.durationMs = Math.round(performance.now() - start);
  }
  return trial;
}
