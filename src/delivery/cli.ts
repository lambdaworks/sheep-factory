import { readFileSync, realpathSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { CommandError, id } from "../contract.ts";
import { Store } from "../storage/store.ts";
import { importFactory } from "../factory/revisions.ts";
import { resolveFactory } from "../factory/resolve.ts";
import type { Core } from "../runtime/core.ts";
import { create, drive, cancel, close, decide, clean } from "./engine.ts";
import { history, load, listDeliveries } from "./records.ts";
import { exclusive } from "./coordinator.ts";
import { requestCancel } from "./transitions.ts";
import { seed } from "./demo.ts";
import { findCodex, requireCodex, login, factoryLogin } from "./codex.ts";
import { probe, sessionSupport } from "./isolation.ts";

export function deliveryCommand(home: string, core: Core, args: string[]) {
  const [command, name, option, reason, ...extra] = args;
  if (command === "login" && args.length === 1) return login(home);
  if (command === "probe") {
    const storeRoot = existsSync(home) ? realpathSync(home) : resolve(home);
    const codex = findCodex(storeRoot);
    const supported = probe(codex);
    return {
      supported,
      sessionSupport: codex ? sessionSupport(codex) : false,
      codex: codex ?? null,
      factoryLogin: codex ? factoryLogin(storeRoot, codex) : "unchecked",
      workerCredential: codex
        ? (core.codexCredential?.() ?? "unknown")
        : "unchecked",
    };
  }
  if (command === "demo" && name && args.length === 2) {
    const dir = resolve(name);
    const metadata = seed(dir, { factory: true });
    const input = resolveFactory(join(dir, ".factory"));
    const store = new Store(home, Date.now, dir);
    try {
      return { ...metadata, ...importFactory(store, input, true) };
    } finally {
      store.close();
    }
  }
  const store = new Store(home);
  try {
    if (command === "list") return listDeliveries(store);
    const runId = id(name);
    if (command === "retry" && args.length === 3) {
      const previous = load(store, runId);
      const replacement = id(option);
      create(
        store,
        replacement,
        previous.task,
        previous.adapter === "codex" ? requireCodex(store, core) : undefined,
        {
          base: previous.base,
          revision: previous.revision,
          taskType: previous.taskType ?? "Bug fix",
          retryOf: runId,
        },
      );
      return exclusive(store, replacement, () =>
        drive(store, core, replacement),
      );
    }
    if (command === "show") return load(store, runId);
    if (command === "history") return history(store, runId);
    const run = () => exclusive(store, runId, () => drive(store, core, runId));
    if (command === "resume") return run();
    if (command === "cancel")
      return exclusive(
        store,
        runId,
        () => cancel(store, core, runId),
        () => {
          // The owning coordinator stops the worker when it next checks the run.
          const r = load(store, runId);
          if (["running", "inspection"].includes(r.state))
            requestCancel(store, r);
          return load(store, runId);
        },
      );
    if (command === "close" && option && args.length === 3)
      return close(store, core, runId, load(store, runId).version, option);
    if (command === "cleanup") return clean(store, runId);
    if (command === "start" && args.length === 3) {
      if (!Object.values(core.capabilities().commands).every(Boolean))
        throw new CommandError(
          "unsupported",
          "Required Herdr Core commands are unavailable.",
        );
      if (option === "--demo") create(store, runId);
      else if (option === "--codex") {
        const adapter = requireCodex(store, core);
        const input = JSON.parse(readFileSync(0, "utf8"));
        create(store, runId, input, adapter);
      } else throw new CommandError("invalid", "Choose --demo or --codex.");
      return run();
    }
    if (
      command &&
      ["accept", "rework", "discard"].includes(command) &&
      option &&
      extra.length <= 1
    ) {
      const r = load(store, runId);
      if (!r.gate) throw new CommandError("stale", "No open owner gate.");
      const after = decide(
        store,
        runId,
        { ...r.gate, gateId: option },
        command,
        reason ?? "",
        r.version,
        undefined,
        extra[0],
      );
      return after.state === "running" ? run() : after;
    }
    throw new CommandError(
      "invalid",
      "Use delivery demo, login, probe, start, retry, list, show, resume, cancel, close, rework, accept, discard, history or cleanup.",
    );
  } finally {
    store.close();
  }
}
