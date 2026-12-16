import { readFileSync, realpathSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Store, CommandError, id } from "../store.ts";
import { importFactory } from "../factory/revisions.ts";
import { resolveFactory } from "../factory/resolve.ts";
import type { Core } from "../core.ts";
import { create, drive, cancel, decide, clean } from "./engine.ts";
import { history, load } from "./records.ts";
import { seed } from "./demo.ts";
import { findCodex, requireCodex, login, factoryLogin } from "./codex.ts";
import { probe } from "./isolation.ts";

export function deliveryCommand(home: string, core: Core, args: string[]) {
  const [command, name, option, reason, ...extra] = args;
  if (command === "login" && args.length === 1) return login(home);
  if (command === "probe") {
    const storeRoot = existsSync(home) ? realpathSync(home) : resolve(home);
    const codex = findCodex(storeRoot);
    const supported = probe(codex);
    return {
      supported,
      codex: codex ?? null,
      factoryLogin: codex ? factoryLogin(storeRoot, codex) : "unchecked",
      workerCredential: codex
        ? (core.codexCredential?.() ?? "unknown")
        : "unchecked",
    };
  }
  if (command === "demo" && name && args.length === 2) {
    const dir = resolve(name);
    const metadata = seed(dir);
    const input = resolveFactory(
      fileURLToPath(new URL("../../examples/reminders", import.meta.url)),
    );
    process.chdir(dir);
    const store = new Store(home);
    try {
      return { ...metadata, ...importFactory(store, input, true) };
    } finally {
      store.close();
    }
  }
  const store = new Store(home);
  try {
    if (command === "list")
      return store.db
        .prepare(
          "SELECT run_id AS runId,state,version,updated FROM deliveries WHERE project_id=? ORDER BY updated DESC",
        )
        .all(store.projectId);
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
      return drive(store, core, replacement);
    }
    if (command === "show") return load(store, runId);
    if (command === "history") return history(store, runId);
    if (command === "resume") return drive(store, core, runId);
    if (command === "cancel") return cancel(store, core, runId);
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
      return drive(store, core, runId);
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
      return after.state === "running" ? drive(store, core, runId) : after;
    }
    throw new CommandError(
      "invalid",
      "Use delivery demo, login, probe, start, retry, list, show, resume, cancel, rework, accept, discard, history or cleanup.",
    );
  } finally {
    store.close();
  }
}
