import { type Core, localAddress, type Terminal } from "./core.ts";
import {
  bind,
  type Checkpoint,
  labels,
  validateResult,
  type Job,
} from "./jobs.ts";

export type Action = "recover" | "wait" | "attach" | "cancel";
export type Outcome = {
  state:
    | "pending"
    | "needs_inspection"
    | "blocked"
    | "completed"
    | "failed"
    | "canceled";
  address?: string;
  reason?: string;
  digest?: string;
};

export function matches(job: Job, terminal: Terminal) {
  return (
    localAddress(terminal.address) &&
    terminal.cwd === job.directory &&
    JSON.stringify(terminal.argv) === JSON.stringify(job.argv) &&
    Object.entries(labels(job)).every(
      ([key, value]) => terminal.labels?.[key] === value,
    )
  );
}

export function start(
  core: Core,
  job: Job,
  loseReply: boolean,
  checkpoint: Checkpoint = () => {},
): Outcome {
  let address;
  try {
    address = core.launch(job);
  } catch {
    // A failed reply cannot tell us whether the server accepted the job.
    return reconcile(core, job, "recover", checkpoint);
  }
  if (loseReply) return { state: "pending", reason: "simulated response loss" };
  if (!localAddress(address) || !bind(job, address, checkpoint))
    return {
      state: "needs_inspection",
      reason: "invalid or conflicting launch address",
    };
  return reconcile(core, job, "recover", checkpoint);
}

export function reconcile(
  core: Core,
  job: Job,
  action: Action = "recover",
  checkpoint: Checkpoint = () => {},
): Outcome {
  let found;
  try {
    found = core.find(job);
  } catch {
    return { state: "pending", reason: "Core lookup unavailable" };
  }
  const terminal = found[0];
  if (found.length !== 1 || !terminal)
    return {
      state: "needs_inspection",
      reason: "terminal matches: " + found.length,
    };
  const { address, state, reason, exit_code } = terminal;
  if (!matches(job, terminal) || !bind(job, address, checkpoint))
    return { state: "needs_inspection", reason: "terminal identity conflict" };

  if (state === "finished") {
    if (reason !== "exited" || exit_code !== 0) {
      if (job.cancelSent) return { state: "canceled", address };
      return {
        state: "failed",
        address,
        reason: "fixture did not exit successfully",
      };
    }
    try {
      return { state: "completed", address, digest: validateResult(job) };
    } catch {
      return {
        state: "failed",
        address,
        reason: "missing, changed or invalid result",
      };
    }
  }
  if (state !== "live")
    return {
      state: "needs_inspection",
      address,
      reason: "unknown terminal state",
    };
  const status =
    typeof terminal.status === "object"
      ? terminal.status?.state
      : terminal.status;
  if (status === "blocked" && action !== "attach" && action !== "cancel")
    return { state: "blocked", address, reason: "input needed" };
  if (action === "recover") return { state: "pending", address };

  try {
    if (action === "attach") core.attach(address);
    if (action === "cancel" && !job.cancelSent) {
      core.cancel(address);
      job.cancelSent = true;
      checkpoint();
    }
    if (action !== "attach") core.wait(address);
  } catch {
    return { state: "pending", address, reason: "Core action unconfirmed" };
  }
  return reconcile(core, job, "recover", checkpoint);
}
