import { currentStage, sessionBinding } from "./blueprint.ts";
import { checkPin } from "./harnesses.ts";
import { safeFailure } from "./codex-json.ts";
import { failureMessage } from "../mcp/launch.ts";
import { predict } from "../quality/events.ts";
import { existsSync, readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { requireIsolation } from "./isolation.ts";
import { join } from "node:path";
import { CommandError } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { localAddress, type Core } from "../runtime/core.ts";
import { matches } from "../runtime/recover.ts";
import { showFactory, ready } from "../factory/revisions.ts";
import { verifyWorktree, git, requireState } from "./git.ts";
import { findCodex, factoryLogin } from "./codex.ts";
import { load, type Run, save } from "./records.ts";
import { consume, prepare } from "./stages.ts";
import { current, update, stop, requestCancel, resume } from "./transitions.ts";
import { finishAcceptance } from "./decision.ts";
import { tidy, unchanged } from "./cleanup.ts";

export { create } from "./intake.ts";
export { clean } from "./cleanup.ts";
export { decide } from "./decision.ts";

export function drive(store: Store, core: Core, runId: string) {
  const r = advance(store, core, runId);
  return r.state === "reported" ? tidy(store, r) : r;
}

function advance(store: Store, core: Core, runId: string) {
  let r = load(store, runId);
  if (r.state === "accepting") return finishAcceptance(store, r);
  if (
    r.state === "running" ||
    r.state === "canceling" ||
    r.state === "inspection"
  )
    resume(store, r);
  while (r.state === "running" || r.state === "canceling") {
    if (!r.job) {
      try {
        requireIsolation(r.adapter !== "demo");
        requireState(
          ready(store, r.revision),
          "Restore the pinned revision and check adapters before resuming.",
        );
        if (r.pins && !["check", "regression"].includes(r.stage)) {
          const b = showFactory(store, r.revision).manifest.blueprint;
          const stage = currentStage(b, r);
          const worker =
            b.plan && !r.entry
              ? sessionBinding(b, r, stage).worker
              : stage.worker;
          checkPin(store, core, r.pins[worker]);
        } else if (
          r.adapter === "codex" &&
          !["check", "regression"].includes(r.stage)
        ) {
          requireState(
            r.binary && findCodex(store.root, r.root, r.binary) === r.binary,
            "Restore the pinned Codex executable before resuming.",
          );
          requireState(
            r.auth === "chatgpt"
              ? factoryLogin(store.root, r.binary) === "signed-in"
              : core.codexCredential?.() === "configured",
            "Restore the pinned Codex credential before resuming.",
          );
        }
      } catch (error) {
        return stop(
          store,
          r,
          "inspection",
          error instanceof CommandError
            ? error.message
            : "Restore worker isolation before resuming.",
        );
      }
      try {
        update(store, r, () => {
          verifyWorktree(r.root, r.work, store.root);
          prepare(store, r);
        });
      } catch (error) {
        if (error instanceof CommandError && error.code === "stale")
          throw error;
        return stop(
          store,
          r,
          "failed",
          error instanceof CommandError
            ? error.message
            : "Could not prepare the isolated stage.",
        );
      }
      current(store, r);
      let address: string | undefined;
      try {
        address = core.launch(r.job!);
      } catch {}
      if (address && localAddress(address))
        update(store, r, () => {
          r.job!.address = address;
          save(store, r, "launched");
        });
    }
    const job = r.job!;
    let list;
    try {
      list = core.find(job);
    } catch {
      return stop(
        store,
        r,
        r.state === "canceling" ? "canceling" : "inspection",
        "Core is unavailable. Resume to reconcile.",
      );
    }
    const terminal = list[0];
    if (
      list.length !== 1 ||
      !terminal ||
      !matches(job, terminal) ||
      (job.address && job.address !== terminal.address)
    ) {
      return stop(
        store,
        r,
        r.state === "canceling" ? "canceling" : "inspection",
        "No unique verified terminal. No launch was repeated.",
      );
    }
    if (!job.address)
      update(store, r, () => {
        job.address = terminal.address;
        save(store, r, "bound");
      });
    if (terminal.state === "live") {
      const status =
        typeof terminal.status === "object"
          ? terminal.status?.state
          : terminal.status;
      if (r.state !== "canceling" && status === "blocked")
        return stop(store, r, "inspection", "Terminal needs input.");
      try {
        if (r.state === "canceling" && !job.cancelSent) {
          core.cancel(terminal.address);
          update(store, r, () => {
            job.cancelSent = true;
            save(store, r, "stop_sent");
          });
        }
        core.wait(terminal.address);
      } catch {
        return stop(
          store,
          r,
          r.state === "canceling" ? "canceling" : "inspection",
          "Core action unconfirmed.",
        );
      }
      r = load(store, runId);
      continue;
    }
    if (terminal.state !== "finished")
      return stop(
        store,
        r,
        r.state === "canceling" ? "canceling" : "inspection",
        "Unknown Core state.",
      );
    if (r.state === "canceling")
      return stop(store, r, "canceled", "Terminal exit confirmed.");
    if (terminal.reason !== "exited" || terminal.exit_code !== 0) {
      let detail =
        "Worker exited unsuccessfully. Inspect the recorded terminal.";
      try {
        const reason = readFileSync(join(job.directory, "failure.txt"), "utf8");
        if (r.adapter !== "demo" && reason.trim() === "timeout")
          detail = timeoutMessage(r);
        else if (
          r.adapter === "workers" &&
          [
            "invalid-response",
            "invalid-session",
            "invalid-adapter",
            "harness-exit",
          ].includes(reason)
        )
          detail =
            reason === "harness-exit"
              ? "Worker harness failed. Check the model and sign-in on this machine."
              : "Worker did not confirm valid JSON and session evidence.";
        else if (r.adapter !== "demo" && safeFailure(reason))
          detail = "Codex " + r.stage + " failed. " + reason;
        else if (failureMessage(reason)) detail = failureMessage(reason)!;
      } catch {}
      return stop(store, r, "failed", detail);
    }
    try {
      update(store, r, () => consume(store, r, job));
      if (r.gate) predict(store, r);
    } catch (error) {
      if (error instanceof CommandError && error.code === "stale") throw error;
      r = load(store, runId);
      if (r.state === "canceling") continue;
      return stop(
        store,
        r,
        "failed",
        error instanceof CommandError
          ? error.message
          : "Missing or invalid stage evidence.",
      );
    }
  }
  return r;
}

export function timeoutMessage(r: Run) {
  const worker =
    [...(r.visits ?? [])].reverse().find((v) => v.name === r.cursor)?.worker ??
    r.stage;
  const seconds = r.task.seconds;
  const limit =
    seconds >= 60 && seconds % 60 === 0
      ? seconds / 60 + "-minute"
      : seconds + "-second";
  return (
    "The " +
    worker +
    " stopped after its " +
    limit +
    " limit without " +
    (r.stage === "build" ? "returning a patch." : "finishing.")
  );
}

export function cancel(store: Store, core: Core, runId: string) {
  const r = load(store, runId);
  if (r.state === "canceled") return r;
  if (r.state !== "canceling") requestCancel(store, r);
  return r.state === "canceling" ? drive(store, core, runId) : r;
}

export function close(
  store: Store,
  core: Core,
  runId: string,
  expectedVersion: unknown,
  reason: string,
) {
  const r = load(store, runId);
  if (expectedVersion !== r.version)
    throw new CommandError(
      "stale",
      "Run advanced. Review its current stage and try again.",
    );
  requireState(
    ["inspection", "canceling"].includes(r.state),
    "Close only a delivery that waits for inspection or cancellation.",
  );
  requireState(
    reason.trim().length > 0 && reason.length <= 8192,
    "Supply a reason.",
  );
  if (r.job) {
    let list;
    try {
      list = core.find(r.job);
    } catch {
      throw new CommandError(
        "unavailable",
        "Core is unavailable. Confirm the worker stopped before closing.",
      );
    }
    requireState(
      list.every((t) => t.state === "finished"),
      "The worker is still running. Cancel it and wait for it to exit.",
    );
  }
  r.closed = {
    actor: userInfo().username,
    reason,
    at: new Date().toISOString(),
  };
  return stop(store, r, "canceled", "Closed by the owner. " + reason);
}

export function control(
  store: Store,
  runId: string,
  action: "cancel" | "resume",
  expectedVersion: unknown,
) {
  const r = load(store, runId);
  if (expectedVersion !== r.version)
    throw new CommandError(
      "stale",
      "Run advanced. Review its current stage and try again.",
    );
  if (action === "cancel") return requestCancel(store, r);
  requireState(
    ["running", "canceling", "accepting", "inspection"].includes(r.state),
    "This delivery cannot resume.",
  );
  return resume(store, r);
}

export function dismiss(store: Store, runId: string, expectedVersion: unknown) {
  const r = load(store, runId);
  if (expectedVersion !== r.version)
    throw new CommandError("stale", "Run changed. Review it and try again.");
  requireState(
    ["failed", "canceled"].includes(r.state) && !r.dismissed,
    "Only a failed or canceled run can be dismissed.",
  );
  update(store, r, () => {
    let kept = false;
    if (!r.cleaned && existsSync(r.work)) {
      if (unchanged(store, r)) {
        git(r.root, "worktree", "remove", r.work);
        r.cleaned = true;
      } else kept = true;
    }
    r.dismissed = { at: new Date().toISOString(), kept };
    save(store, r, "dismissed");
  });
  return r;
}
