import { CommandError } from "../contract.ts";
import { nativeStatus, nativeAccess, runtimeSettings } from "./native.ts";
import { rmSync } from "node:fs";

import { signIn, names, types, type HarnessType } from "../factory/harness.ts";
import type { Manifest } from "../factory/resolve.ts";
import type { Store } from "../storage/store.ts";
import type { Core } from "../runtime/core.ts";
import type { Entry } from "./entry.ts";
import { workflowWorkers } from "./policy.ts";
import { requireState } from "./git.ts";
import { requireCodex, type CodexAdapter } from "./codex.ts";
import { executable, program } from "./access.ts";
import {
  codexVersion,
  harnessProcess,
  probe,
  scratch,
  sessionSupport,
} from "./isolation.ts";

export type Runtime = CodexAdapter & { type: HarnessType; version: string };
export type Pins = Record<
  string,
  Runtime & { model: string; reasoningLevel: string | null }
>;
function versionOf(type: HarnessType, binary: string) {
  if (type === "codex") return codexVersion(binary);
  const dir = scratch();
  try {
    const p = harnessProcess(
      dir,
      program(type, binary),
      ["--version"],
      "",
      5000,
      runtimeSettings(type, dir),
      false,
    );
    return p.status === 0
      ? p.stdout
          .trim()
          .match(/^(\d+\.\d+\.\d+[\w.+-]*)(?: \(Claude Code\))?$/)?.[1]
      : undefined;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function identify(store: Store, core: Core, type: HarnessType) {
  if (type === "codex") return requireCodex(store, core);
  const binary = executable(store, type);
  requireState(binary, "Install " + names[type] + " on this machine.");
  const access = nativeAccess(type, store);
  const auth = access && nativeStatus(type, binary, access);
  requireState(
    auth,
    "Sign in to " + names[type] + " with " + signIn[type] + ".",
  );
  return { binary, auth, access };
}
export function availableHarnesses(store: Store, core: Core) {
  return Object.fromEntries(
    types.map((type) => {
      const login = signIn[type];
      if (!executable(store, type))
        return [type, { status: "Not installed", login }];
      try {
        const { auth } = identify(store, core, type);
        return [type, { status: "Ready", auth, login }];
      } catch {
        return [type, { status: "Sign-in required", login }];
      }
    }),
  );
}
export class WorkerUnavailable extends CommandError {}
export function pinWorkers(
  store: Store,
  core: Core | CodexAdapter,
  manifest: Manifest,
  entry?: Entry,
): Pins {
  try {
    return resolveWorkers(store, core, manifest, entry);
  } catch (error) {
    if (error instanceof CommandError)
      throw new WorkerUnavailable(error.code, error.message);
    throw error;
  }
}
function resolveWorkers(
  store: Store,
  core: Core | CodexAdapter,
  manifest: Manifest,
  entry?: Entry,
): Pins {
  const found = new Map<HarnessType, Runtime>();
  const workers = entry ? [entry.worker] : workflowWorkers(manifest);
  const pins = Object.fromEntries(
    workers.map((name) => {
      const worker = manifest.workers[name]!;
      const { type, model, reasoningLevel } = worker.harness;
      requireState(
        !worker.mcp || type === "codex",
        name + " needs MCP tools. Select Codex or remove those tools.",
      );
      let pin = found.get(type);
      if (!pin) {
        const legacy = "binary" in core;
        requireState(
          !legacy || type === "codex",
          "Use the worker launch path for this harness.",
        );
        const adapter = legacy ? core : identify(store, core, type);
        const { binary } = adapter;
        const version = versionOf(type, binary);
        requireState(
          version,
          "Worker isolation or " +
            names[type] +
            " startup unavailable. No stage has started.",
        );
        if (type === "codex" && !entry && manifest.blueprint.plan)
          requireState(
            sessionSupport(binary),
            "This Codex adapter cannot confirm and resume worker sessions. Update Codex or choose a compatible machine. No work started.",
          );
        pin = { type, version, ...adapter };
        found.set(type, pin);
      }
      return [name, { ...pin, model, reasoningLevel }];
    }),
  );
  requireState(
    probe(found.get("codex")?.binary),
    "Worker isolation or Codex startup unavailable. No stage has started.",
  );
  return pins;
}
export function checkPin(store: Store, core: Core, pin: Runtime | undefined) {
  requireState(pin, "Missing pinned worker harness.");
  const { type, binary, auth, access, version } = pin;
  const current = identify(store, core, type);
  requireState(
    current.binary === binary &&
      current.auth === auth &&
      current.access?.file === access?.file &&
      current.access?.keychain === access?.keychain &&
      versionOf(type, binary) === version,
    "Restore the pinned " +
      names[type] +
      " version and sign-in method before resuming.",
  );
}
