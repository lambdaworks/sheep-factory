import { safeFailure } from "./codex-json.ts";
import { assertCheckout, capacity } from "../machine/projects.ts";
import { predict } from "../quality/events.ts";
import { evaluator } from "../quality/score.ts";
import { randomUUID } from "node:crypto";
import {
  readFileSync,
  accessSync,
  constants,
  mkdtempSync,
  realpathSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { userInfo } from "node:os";
import { CommandError, id, type Store } from "../store.ts";
import { transaction } from "../database.ts";
import { localAddress, type Core } from "../core.ts";
import { matches } from "../recover.ts";
import { canonical } from "../factory/profile.ts";
import { hash, projectRoot } from "../jobs.ts";
import { ready, showFactory } from "../factory/revisions.ts";
import {
  verifyWorktree,
  git,
  approvedFiles,
  publish,
  requireState,
  tree,
} from "./git.ts";
import { findCodex, factoryLogin } from "./codex.ts";
import { probe } from "./isolation.ts";
import { demoTask } from "./demo.ts";
import { load, save, verifyEvidence, type Run } from "./records.ts";
import { consume, prepare } from "./stages.ts";
import type { CodexAdapter } from "./codex.ts";
import type { Task } from "./protocol.ts";

export function create(
  store: Store,
  runId: string,
  task: Task = demoTask,
  adapter?: CodexAdapter,
  submission?: {
    base: string;
    revision: string;
    taskType: string;
    retryOf?: string;
  },
) {
  id(runId);
  requireState(
    task &&
      typeof task.task === "string" &&
      task.task.trim() &&
      typeof task.acceptance === "string" &&
      task.acceptance.trim(),
    "Provide a task and a reproducible acceptance case.",
  );
  requireState(
    Array.isArray(task.files) &&
      task.files.length > 0 &&
      task.files.length <= 24 &&
      task.files.every((f) => typeof f === "string"),
    "Provide up to 24 distinct approved file paths.",
  );
  requireState(
    Number.isInteger(task.seconds) && task.seconds >= 1 && task.seconds <= 300,
    "Set a per-stage budget of 1 to 300 seconds.",
  );
  if (task.bugId !== undefined) id(task.bugId);
  requireState(
    Object.keys(task).every((k) =>
      ["task", "files", "acceptance", "seconds", "bugId"].includes(k),
    ) && Buffer.byteLength(JSON.stringify(task)) < 65536,
    "Use task, acceptance, files, seconds and an optional bugId within 64 KiB.",
  );
  const root = projectRoot();
  requireState(
    [root, store.root].every((path) =>
      /^\/(Users|private|Volumes)\//.test(path),
    ),
    "Use private macOS project and storage directories covered by the sandbox.",
  );
  requireState(
    !store.root.startsWith(root + "/") && store.root !== root,
    "Keep factory storage outside the target repository.",
  );
  task = { ...task, files: approvedFiles(root, task.files) };
  requireState(
    git(root, "rev-parse", "--show-toplevel") === root,
    "Run from a trusted local Git checkout.",
  );
  const base = git(root, "rev-parse", "HEAD");
  let binary = adapter?.binary;
  if (binary) {
    requireState(
      binary.startsWith("/") && statSync(binary).isFile(),
      "Choose an absolute path to Codex.",
    );
    binary = realpathSync(binary);
    requireState(
      !binary.startsWith(root + "/") && !binary.startsWith(store.root + "/"),
      "Use a trusted external Codex executable.",
    );
  }
  requireState(
    probe(binary),
    "Worker isolation or Codex startup unavailable. No stage has started.",
  );
  return transaction(store.db, () => {
    const { revision, manifest, generation } = showFactory(store);
    if (
      submission &&
      (submission.base !== base ||
        submission.revision !== revision ||
        git(root, "rev-parse", "HEAD") !== base)
    )
      throw new CommandError(
        "stale",
        "The base commit or active revision changed. Review the launch settings again.",
      );
    requireState(
      manifest.settings.checks.length === 1 &&
        manifest.settings.checks[0]?.id === "node-test",
      "A trusted node-test plan is required.",
    );
    requireState(
      ready(store, revision),
      "Pinned checks or adapters are unavailable.",
    );
    requireState(
      !store.db
        .prepare(
          "SELECT 1 FROM deliveries WHERE project_id=? AND (run_id=? OR state NOT IN ('accepted','discarded','failed','canceled'))",
        )
        .get(store.projectId, runId),
      "Delivery ID taken or another delivery owns this project.",
    );
    assertCheckout(store);
    const { used, limit } = capacity(store);
    if (used >= limit)
      throw new CommandError(
        "busy",
        "This machine has reached its delivery limit.",
      );
    let retry;
    if (submission?.retryOf) {
      const previous = load(store, submission.retryOf);
      requireState(
        previous.state === "failed" &&
          previous.revision === revision &&
          previous.base === base &&
          previous.adapter === (adapter ? "codex" : "demo") &&
          canonical(previous.task) === canonical(task) &&
          !store.db
            .prepare(
              "SELECT 1 FROM delivery_events WHERE project_id=? AND ((run_id=? AND event='review_completed') OR (version=1 AND json_extract(snapshot,'$.retryOf')=?))",
            )
            .get(store.projectId, previous.runId, previous.runId),
        "Retry only the last failed delivery before its first owner review, on the same base and revision.",
      );
      const built = store.db
        .prepare(
          "SELECT 1 FROM delivery_events WHERE project_id=? AND run_id=? AND event='dispatch_claimed' AND json_extract(snapshot,'$.stage')='build'",
        )
        .get(store.projectId, previous.runId);
      retry = {
        retryOf: previous.runId,
        logicalTask: previous.logicalTask ?? previous.runId,
        priorBuilds: (previous.priorBuilds ?? 0) + Number(!!built),
      };
    }
    const work = join(mkdtempSync(join(store.root, "delivery-")), "work");
    git(root, "worktree", "add", "--detach", work, base);
    const run: Run = {
      projectId: store.projectId,
      runId,
      version: 0,
      ...retry,
      root,
      base,
      work,
      workHead: base,
      revision,
      factoryGeneration: generation,
      task,
      measurement: {
        threshold: manifest.settings.shadowThreshold,
        rate: manifest.settings.shadowSamplingRate ?? 100,
        version: evaluator,
      },
      taskType: submission?.taskType ?? "Bug fix",
      limit: manifest.settings.maxAttempts,
      stage: "scope",
      attempt: 1,
      adapter: binary ? "codex" : "demo",
      binary,
      auth: adapter?.auth,
      state: "running",
      evidence: {},
    };
    save(store, run, "queued");
    return run;
  });
}

function current(store: Store, r: Run) {
  requireState(
    r.work.startsWith(store.root + "/delivery-") && r.root === projectRoot(),
    "Only the original delivery store can mutate this run.",
  );
  if (load(store, r.runId).version !== r.version)
    throw new CommandError("stale", "Refresh this delivery before continuing.");
}
function update(store: Store, r: Run, change: () => void) {
  transaction(store.db, () => {
    current(store, r);
    change();
  });
}
function stop(store: Store, r: Run, state: Run["state"], reason: string) {
  update(store, r, () => {
    r.state = state;
    r.reason = reason;
    save(store, r, state);
  });
  return r;
}
function finishAcceptance(store: Store, r: Run) {
  current(store, r);
  publish(r.root, r.branch!, r.candidate!.commit);
  update(store, r, () => {
    r.state = "accepted";
    save(store, r, "branch_retained");
    if (r.decision?.requestId)
      store.db
        .prepare(
          "UPDATE receipts SET response=? WHERE project_id=? AND request_id=?",
        )
        .run(JSON.stringify(r), store.projectId, r.decision.requestId);
  });
  return r;
}

export function drive(store: Store, core: Core, runId: string) {
  let r = load(store, runId);
  if (r.state === "accepting") return finishAcceptance(store, r);
  if (
    r.state === "running" ||
    r.state === "canceling" ||
    r.state === "inspection"
  )
    current(store, r);
  if (r.state === "inspection") {
    update(store, r, () => {
      r.state = "running";
      delete r.reason;
      save(store, r, "reconciling");
    });
  }
  while (r.state === "running" || r.state === "canceling") {
    if (!r.job) {
      try {
        accessSync("/usr/bin/sandbox-exec", constants.X_OK);
        requireState(
          ready(store, r.revision),
          "Restore the pinned revision and check adapters before resuming.",
        );
        if (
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
      } catch {
        /* Resolve uncertain dispatch by the immutable execution label. */
      }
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
        if (r.adapter === "codex" && safeFailure(reason))
          detail = "Codex " + r.stage + " failed. " + reason;
      } catch {}
      return stop(store, r, "failed", detail);
    }
    try {
      update(store, r, () => consume(store, r, job));
      if (job.stage === "review" && r.gate) predict(store, r);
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

export function cancel(store: Store, core: Core, runId: string) {
  const r = load(store, runId);
  if (r.state === "canceled") return r;
  requireState(
    ["running", "canceling", "inspection"].includes(r.state),
    "Cancel only an active delivery.",
  );
  if (!r.job) return stop(store, r, "canceled", "No live execution.");
  stop(store, r, "canceling", "Waiting for the terminal to exit.");
  return drive(store, core, runId);
}

export function decide(
  store: Store,
  runId: string,
  gate: NonNullable<Run["gate"]>,
  action: string,
  reason: string,
  version?: number,
  requestId?: string,
  reasonKind?: string,
) {
  requireState(
    reasonKind === undefined ||
      ["defect", "scope", "other"].includes(reasonKind),
    "Choose defect, scope or other.",
  );
  const payload = hash(
    canonical({
      command: "decide",
      runId,
      gate,
      action,
      reason,
      version,
      reasonKind,
    }),
  );
  if (requestId) {
    const previous = store.db
      .prepare(
        "SELECT payload_hash,response FROM receipts WHERE project_id=? AND request_id=?",
      )
      .get(store.projectId, id(requestId));
    if (previous) {
      requireState(
        previous.payload_hash === payload,
        "Request ID reused with changed payload",
      );
      const saved: Run = JSON.parse(String(previous.response));
      return saved.state === "accepting"
        ? finishAcceptance(store, saved)
        : saved;
    }
  }
  const r = load(store, runId);
  const actual = r.gate;
  if (
    !actual ||
    gate.gateId !== actual.gateId ||
    gate.candidateDigest !== actual.candidateDigest ||
    gate.evidenceDigest !== actual.evidenceDigest ||
    (version !== undefined && version !== r.version)
  )
    throw new CommandError(
      "stale",
      "Decision does not match the current gate.",
    );
  requireState(
    r.state === "await_owner" ||
      (r.state === "exhausted" && action === "discard"),
    "This gate is closed.",
  );
  requireState(
    ["accept", "rework", "discard"].includes(action),
    "Unknown owner action.",
  );
  requireState(
    reason.length <= 8192 && (action === "accept" || reason.trim()),
    "Supply a reason.",
  );
  update(store, r, () => {
    requireState(
      ready(store, r.revision) || action === "discard",
      "Pinned factory evidence is unavailable.",
    );
    const routes = r.scope!.routes;
    const route = routes[action as keyof typeof routes];
    r.decision = {
      requestId,
      action,
      reason,
      actor: userInfo().username,
      ...(reasonKind ? { reasonKind } : {}),
      route,
    };
    if (action === "discard") {
      r.state = "discarded";
    } else {
      verifyWorktree(r.root, r.work, store.root);
      requireState(
        tree(r.work) === r.candidate!.tree,
        "The reviewed worktree changed. Discard and start a fresh run.",
      );
      verifyEvidence(store, r);
      if (action === "accept") {
        requireState(
          r.regression?.exit === 1 &&
            r.check?.exit === 0 &&
            r.review &&
            !r.review.findings.some((f) => f.severity === "blocking"),
          "Acceptance requires a reproduced failure, passing checks and no blocking finding.",
        );
        requireState(
          git(r.root, "rev-parse", r.candidate!.commit + "^{tree}") ===
            r.candidate!.tree,
          "Candidate commit mismatch.",
        );
        r.branch = "herdr/" + r.runId;
        requireState(
          !git(
            r.root,
            "for-each-ref",
            "--format=%(objectname)",
            "refs/heads/" + r.branch,
          ),
          "Acceptance branch already exists.",
        );
        r.state = "accepting";
      } else if (r.attempt >= r.limit) {
        r.state = "exhausted";
        r.gate = { ...actual, gateId: randomUUID() };
      } else {
        r.state = "running";
      }
    }
    save(store, r, "owner_" + action);
    if (r.state === "running") {
      r.stage = "build";
      r.attempt++;
      r.feedback = reason;
      delete r.decision;
      delete r.gate;
      delete r.review;
      delete r.check;
      delete r.regression;
      delete r.summary;
      delete r.candidate;
      r.evidence = { scope: r.evidence.scope! };
      save(store, r, "rework_queued");
    }
    if (requestId)
      store.db
        .prepare("INSERT INTO receipts VALUES (?,?,?,?)")
        .run(store.projectId, requestId, payload, JSON.stringify(r));
  });
  if (r.branch) return finishAcceptance(store, r);
  return r;
}

export function clean(store: Store, runId: string) {
  const r = load(store, runId);
  requireState(
    ["discarded", "accepted", "canceled", "failed"].includes(r.state),
    "Delivery is still active.",
  );
  if (r.cleaned) return r;
  update(store, r, () => {
    verifyWorktree(r.root, r.work, store.root);
    requireState(
      !git(r.work, "status", "--porcelain", "--ignored") &&
        git(r.work, "rev-parse", "HEAD") === r.workHead,
      "Preserve unexpected worktree edits for inspection.",
    );
    git(r.root, "worktree", "remove", r.work);
    r.cleaned = true;
    save(store, r, "cleaned");
  });
  return r;
}
