import { availableHarnesses } from "./harnesses.ts";
import { requireFollowed } from "../factory/follow.ts";
import { git } from "./git.ts";
import { answerGate } from "./gates.ts";
import { readFileSync, realpathSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { CommandError, id } from "../contract.ts";
import { Store } from "../storage/store.ts";
import { showFactory, importFactory } from "../factory/revisions.ts";
import { resolveFactory } from "../factory/resolve.ts";
import type { Core } from "../runtime/core.ts";
import { create, drive, cancel, close, decide, clean } from "./engine.ts";
import { history, load, listDeliveries } from "./records.ts";
import { exclusive } from "./coordinator.ts";
import { requestCancel } from "./transitions.ts";
import { seed } from "./demo.ts";
import { signIn, supported as isHarness } from "../factory/harness.ts";
import { findCodex } from "./codex.ts";
import { probe, sessionSupport } from "./isolation.ts";

export function deliveryCommand(home: string, core: Core, args: string[]) {
  const [command, name, option, reason, ...extra] = args;
  if (command === "login" && args.length <= 2) {
    const type = name ?? "codex";
    if (isHarness(type)) return { command: signIn[type] };
  }
  if (command === "probe") {
    const storeRoot = existsSync(home) ? realpathSync(home) : resolve(home);
    const codex = findCodex(storeRoot);
    const supported = probe(codex);
    return {
      supported,
      sessionSupport: codex ? sessionSupport(codex) : false,
      codex: codex ?? null,
      login: signIn.codex,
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
    if (command === "harnesses" && args.length === 1)
      return { harnesses: availableHarnesses(store, core) };
    if (command === "list") return listDeliveries(store);
    const runId = id(name);
    if (command === "retry" && args.length === 3) {
      const previous = load(store, runId);
      const replacement = id(option);
      create(
        store,
        replacement,
        previous.task,
        previous.adapter !== "demo" ? core : undefined,
        {
          base: previous.base,
          revision: previous.revision,
          taskType: previous.taskType ?? "Bug fix",
          retryOf: runId,
          target: previous.entry?.target,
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
    if (
      command === "answer" &&
      option &&
      reason &&
      (extra.length === 1 || extra.length === 2)
    ) {
      const row = store.db
        .prepare(
          "SELECT version,json_extract(snapshot,'$.pendingGate') AS question FROM delivery_events WHERE project_id=? AND run_id=? AND json_extract(snapshot,'$.state')='await_gate' AND json_extract(snapshot,'$.pendingGate.gateId')=? ORDER BY version DESC LIMIT 1",
        )
        .get(store.projectId, runId, option);
      if (!row) throw new CommandError("stale", "Review the current gate.");
      const saved = answerGate(store, {
        version: 1,
        projectId: store.projectId,
        command,
        runId,
        gate: JSON.parse(String(row.question)),
        expectedVersion: Number(row.version),
        answer: reason,
        ...(extra.length === 2 && { feedback: extra[1] }),
        requestId: extra[0],
      });
      return saved.state === "running" ? run() : saved;
    }
    if (command === "cancel")
      return exclusive(
        store,
        runId,
        () => cancel(store, core, runId),
        () => {
          const r = load(store, runId);
          if (["running", "await_gate", "inspection"].includes(r.state))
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
      requireFollowed(store);
      if (option === "--demo") create(store, runId);
      else if (option === "--codex" || option === "--workers") {
        const adapter = core;
        const input = JSON.parse(readFileSync(0, "utf8"));
        const { target, ...task } = input;
        create(
          store,
          runId,
          task,
          adapter,
          target === undefined
            ? undefined
            : {
                base: git(store.projectRoot, "rev-parse", "HEAD"),
                revision: showFactory(store).revision,
                taskType: "Report",
                target,
              },
        );
      } else throw new CommandError("invalid", "Choose --demo or --workers.");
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
      "Use delivery demo, login, harnesses, probe, start, answer, retry, list, show, resume, cancel, close, rework, accept, discard, history or cleanup.",
    );
  } finally {
    store.close();
  }
}
