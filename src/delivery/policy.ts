import { relative } from "node:path";
import { hash } from "../digest.ts";
import type { Manifest } from "../factory/resolve.ts";
import type { Runner, Hook } from "../factory/requirements.ts";
import type { Entry } from "./entry.ts";
import { pathFor, requireState, timedGit, type Edit } from "./git.ts";

export const issues = {
  platform: "Requires a native macOS runner.",
  windows: "Windows runners are unavailable.",
  architecture: "CPU architecture does not match.",
  version: "Pinned OS versions are unavailable.",
  container: "Linux containers and registry access are unavailable.",
  shape: "Reserved CPU and memory are unavailable.",
  gui: "Computer use is unavailable.",
  setup: "Setup commands are disabled.",
  hook: "Cannot load a valid policy.json from the pinned commit.",
  missing:
    "A hook's policy.json is not in the commit this run starts from. Commit it, then start the run.",
  timeout: "Policy loading timed out.",
} as const;
export type Issue = keyof typeof issues;
export const hostArch =
  process.arch === "arm64"
    ? "aarch64"
    : process.arch === "x64"
      ? "x86_64"
      : "unknown";

export function runnerIssue(
  r: Runner,
  platform = process.platform,
  arch: string = hostArch,
): Issue | undefined {
  if (r.setupCount) return "setup";
  if (r.os === "linux") return "container";
  if (r.os === "windows") return "windows";
  if (platform !== "darwin") return "platform";
  if (r.arch && r.arch !== arch) return "architecture";
  if (r.version) return "version";
  if (r.vcpus) return "shape";
  if (r.computerUse) return "gui";
}

type Policy = {
  event: "beforeWrite";
  action: "log" | "deny" | "ask";
  paths?: string[];
};
function parse(text: string) {
  const p = JSON.parse(text) as Policy;
  if (
    !p ||
    p.event !== "beforeWrite" ||
    typeof p.action !== "string" ||
    !["log", "deny", "ask"].includes(p.action) ||
    Object.keys(p).some((k) => !["event", "action", "paths"].includes(k)) ||
    (p.paths !== undefined &&
      (!Array.isArray(p.paths) ||
        !p.paths.length ||
        p.paths.some(
          (path) =>
            typeof path !== "string" ||
            path
              .split("/")
              .some(
                (part) =>
                  !/^[-\w @()][-.\w @()]*$/.test(part) || part.trim() !== part,
              ),
        )))
  )
    throw Error("Invalid policy");
  return {
    action: p.action,
    paths: p.paths?.map((s) => s.toLowerCase()),
    digest: hash(text),
  };
}

function readPolicy(
  root: string,
  base: string,
  path: string,
  deadline: number,
) {
  function read(...args: string[]) {
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0) throw Error("timeout");
    return timedGit(root, remaining, "--no-replace-objects", ...args);
  }
  const entry = read(
    "ls-tree",
    "-l",
    base,
    "--",
    ":(literal)" + path + "/policy.json",
  );
  if (!entry.trim()) throw Error("missing");
  const match = /^100644 blob ([0-9a-f]{40,64}) +([0-9]+)\t/.exec(entry);
  if (!match || Number(match[2]) > 16384) throw Error("Invalid source");
  return parse(read("cat-file", "blob", match[1]!));
}

function loader(root: string, base: string) {
  const deadline = performance.now() + 2000;
  const seen = new Map<string, ReturnType<typeof parse>>();
  return (hook: Hook) => {
    try {
      let policy = seen.get(hook.path);
      if (!policy) {
        policy = readPolicy(root, base, hook.path, deadline);
        seen.set(hook.path, policy);
      }
      return { policy };
    } catch (e) {
      const timeout =
        performance.now() >= deadline ||
        (e as NodeJS.ErrnoException).code === "ETIMEDOUT" ||
        (e as Error).message === "timeout";
      return {
        issue: timeout
          ? ("timeout" as const)
          : (e as Error).message === "missing"
            ? ("missing" as const)
            : ("hook" as const),
      };
    }
  };
}

export function workflowWorkers({ blueprint: b }: Manifest) {
  return [
    ...new Set([
      b.worker,
      ...b.stages.filter((s) => !s.offPath).map((s) => s.worker),
    ]),
  ];
}

export function assess(
  manifest: Manifest,
  root: string,
  base: string,
  names = workflowWorkers(manifest),
) {
  const { execution } = manifest;
  if (!execution) return [];
  const load = loader(root, base);
  return names.map((worker) => {
    const w = execution.workers[worker]!;
    const runner = w.runner;
    let issue = runner
      ? runnerIssue(execution.runners.find((r) => r.name === runner)!)
      : undefined;
    let hookPath: string | undefined;
    for (const hook of w.hooks) {
      if (issue) break;
      issue = load(hook).issue;
      if (issue) hookPath = hook.path + "/policy.json";
    }
    return { worker, runner, issue, hookPath };
  });
}

export function requireExecution(
  manifest: Manifest,
  root: string,
  base: string,
  entry?: Entry,
) {
  const blocked = assess(
    manifest,
    root,
    base,
    entry ? [entry.worker] : undefined,
  ).find((row) => row.issue);
  if (blocked)
    requireState(
      false,
      blocked.worker +
        (blocked.runner ? " · " + blocked.runner : "") +
        " · " +
        issues[blocked.issue!] +
        (blocked.hookPath ? " (" + blocked.hookPath + ")" : ""),
    );
}

export type PolicyEvent = {
  origin: Hook["origin"];
  worker: string;
  attempt: number;
  order: number;
  digest?: string;
  outcome: "logged" | "denied" | "unanswered" | "hook" | "timeout";
};
export function beforeWrite(
  hooks: readonly Hook[],
  root: string,
  base: string,
  work: string,
  edits: Edit[],
  worker: string,
  attempt: number,
) {
  const paths = edits.map((edit) =>
    relative(work, pathFor(work, edit.path)).toLowerCase(),
  );
  const load = loader(root, base);
  const events: PolicyEvent[] = [];
  for (const [index, hook] of hooks.entries()) {
    const { policy, issue } = load(hook);
    if (policy?.paths && !policy.paths.some((path) => paths.includes(path)))
      continue;
    const outcome =
      (issue === "missing" ? "hook" : issue) ??
      (policy!.action === "ask"
        ? "unanswered"
        : policy!.action === "deny"
          ? "denied"
          : "logged");
    events.push({
      worker,
      attempt,
      origin: hook.origin,
      order: index + 1,
      digest: policy?.digest,
      outcome,
    });
    if (outcome !== "logged") {
      const reason = issue
        ? issues[issue]
        : outcome === "unanswered"
          ? "Approval unavailable. Write denied."
          : "Proposed write denied.";
      return {
        events,
        reason: hook.origin + " hook " + (index + 1) + " · " + reason,
        fail:
          !!issue || (outcome === "unanswered" && hook.onAsk === "fail_run"),
      };
    }
  }
  return { events };
}
