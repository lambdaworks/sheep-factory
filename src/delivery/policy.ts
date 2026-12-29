import { randomUUID } from "node:crypto";
import { relative } from "node:path";
import type { Manifest } from "../factory/resolve.ts";
import type { Runner, Hook } from "../factory/requirements.ts";
import type { Entry } from "./entry.ts";
import { workerServers } from "../mcp/approvals.ts";
import { pathFor, requireState, type Edit } from "./git.ts";
import {
  checkoutHooks,
  HookError,
  hookFormat,
  loadHooks,
  runHook,
  toolName,
  type HookSource,
} from "./hooks.ts";

export const issues = {
  platform: "Requires a native macOS runner.",
  windows: "Windows runners are unavailable.",
  architecture: "CPU architecture does not match.",
  version: "Pinned OS versions are unavailable.",
  container: "Linux containers and registry access are unavailable.",
  shape: "Reserved CPU and memory are unavailable.",
  gui: "Computer use is unavailable.",
  setup: "Setup commands are disabled.",
  hook: "Cannot load this workflow's hooks from the pinned commit. Check hooks.json and the files beside it.",
  missing:
    "This workflow runs hooks that are not in the commit this run starts from. Commit the hook folder, then start the run.",
  event:
    "These hooks use an event or type Sheep Factory cannot run. Use command hooks for preToolUse.",
  format:
    "This workflow uses a hook that Sheep Factory can’t run. Remove it or change it to the cursor format.",
  hookPlatform: "Hooks need a macOS runner.",
  timeout: "Loading hooks timed out.",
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

function loader(root: string, base: string) {
  const deadline = performance.now() + 2000;
  const seen = new Map<string, HookSource>();
  return (hook: Hook): { source?: HookSource; issue?: Issue } => {
    if (hook.format !== hookFormat) return { issue: "format" };
    if (process.platform !== "darwin") return { issue: "hookPlatform" };
    try {
      let source = seen.get(hook.path);
      if (!source) {
        source = loadHooks(root, base, hook.path, deadline);
        seen.set(hook.path, source);
      }
      return { source };
    } catch (error) {
      if (error instanceof HookError) return { issue: error.issue };
      throw error;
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
      if (issue)
        hookPath = hook.path + (issue === "format" ? "" : "/hooks.json");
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
  tool?: string;
  path?: string;
  blocked?: boolean;
  outcome:
    | "logged"
    | "allowed"
    | "denied"
    | "unanswered"
    | "error"
    | "hook"
    | "timeout";
};

const reasons = {
  denied: "Proposed write denied.",
  unanswered: "Approval unavailable. Write denied.",
  error: "The hook failed. Write denied.",
  timeout: "The hook timed out. Write denied.",
};

export function beforeWrite(
  hooks: readonly Hook[],
  root: string,
  base: string,
  work: string,
  edits: Edit[],
  run: { id: string; worker: string; model: string; attempt: number },
) {
  const events: PolicyEvent[] = [];
  const load = loader(root, base);
  const { worker, attempt } = run;
  const label = (index: number) =>
    hooks[index]!.origin + " hook " + (index + 1) + " · ";
  const loaded: HookSource[] = [];
  for (const [index, hook] of hooks.entries()) {
    const { source, issue } = load(hook);
    if (!source) {
      events.push({
        worker,
        attempt,
        origin: hook.origin,
        order: index + 1,
        blocked: true,
        outcome: "hook",
      });
      return { events, reason: label(index) + issues[issue!], fail: true };
    }
    loaded.push(source);
  }
  const proposed = edits.map((edit) => ({
    ...edit,
    path: relative(work, pathFor(work, edit.path)),
  }));
  const place = checkoutHooks(root, loaded);
  const deadline = performance.now() + 60000;
  try {
    for (const [index, hook] of hooks.entries())
      for (const definition of loaded[index]!.definitions)
        for (const edit of proposed) {
          const tool = toolName(edit);
          if (definition.matcher && !definition.matcher.test(tool)) continue;
          const decision = runHook(
            definition,
            place,
            edit,
            { id: run.id, model: run.model, call: randomUUID() },
            deadline - performance.now(),
          );
          const outcome =
            decision.outcome === "ask" ? "unanswered" : decision.outcome;
          const failed = outcome === "error" || outcome === "timeout";
          const proceed =
            outcome === "allowed" ||
            (failed && !hook.strict && !definition.failClosed);
          events.push({
            worker,
            attempt,
            origin: hook.origin,
            order: index + 1,
            digest: loaded[index]!.digest,
            tool,
            path: edit.path,
            blocked: !proceed,
            outcome,
          });
          if (proceed) continue;
          return {
            events,
            reason:
              label(index) +
              reasons[outcome as keyof typeof reasons] +
              " (" +
              edit.path +
              ")" +
              (decision.message ? " " + decision.message : ""),
            fail: outcome === "unanswered" && hook.onAsk === "fail_run",
          };
        }
  } finally {
    place.remove();
  }
  return { events };
}

export function runServers(manifest: Manifest, entry?: Entry) {
  return workerServers(
    manifest,
    entry ? [entry.worker] : workflowWorkers(manifest),
  );
}
