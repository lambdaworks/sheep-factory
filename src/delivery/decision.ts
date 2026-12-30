import { currentArtifacts } from "./artifacts.ts";
import { randomUUID } from "node:crypto";
import { userInfo } from "node:os";
import { basename } from "node:path";
import { CommandError, id } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { canonical } from "../factory/profile.ts";
import { hash } from "../digest.ts";
import { ready } from "../factory/revisions.ts";
import { verifyWorktree, git, publish, requireState, tree } from "./git.ts";
import { load, save, verifyEvidence, type Run } from "./records.ts";
import { current, stop, update } from "./transitions.ts";
import { tidy } from "./cleanup.ts";
import { requestedPaths } from "./scope.ts";

export function passesReview(r: Run) {
  return (
    (!r.task.files || r.regression?.exit === 1) &&
    r.check?.exit === 0 &&
    !!r.review &&
    !r.review.findings.some((f) => f.severity === "blocking")
  );
}

function acceptanceBranch(store: Store, r: Run) {
  const branches = git(
    r.root,
    "for-each-ref",
    "--ignore-case",
    "--format=%(refname:strip=2)",
    "refs/heads/herdr",
  );
  const taken = new Set(
    branches
      .toLowerCase()
      .split("\n")
      .map((ref) => ref.split("/", 2).join("/")),
  );
  requireState(
    !taken.has("herdr"),
    "A branch named herdr blocks the acceptance branch. Rename it and accept again.",
  );
  const pending = store.db
    .prepare(
      `SELECT json_extract(snapshot,'$.branch') AS branch
       FROM deliveries JOIN delivery_events USING(project_id,run_id,version)
       WHERE project_id=? AND state='accepting'`,
    )
    .all(store.projectId);
  for (const row of pending) taken.add(String(row.branch).toLowerCase());
  const base = "herdr/" + basename(r.work);
  let branch = base;
  for (let n = 2; taken.has(branch); n++) branch = base + "-" + n;
  return branch;
}

export function finishAcceptance(store: Store, r: Run) {
  current(store, r);
  if (r.state === "accepted") return r;
  requireState(r.state === "accepting", "This delivery is not accepting.");
  try {
    publish(r.root, r.branch!, r.candidate!.commit);
  } catch (error) {
    const message =
      error instanceof CommandError
        ? `Another change took ${r.branch}. Accept again to use an available name, or discard.`
        : `Could not create ${r.branch}. Check the repository and try again, or discard.`;
    delete r.branch;
    return stop(store, r, "await_owner", message);
  }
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
  return tidy(store, r);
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
      return saved.state === "accepting" && !store.db.isTransaction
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
    delete r.reason;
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
          passesReview(r),
          "Acceptance requires passing checks and no blocking finding.",
        );
        requireState(
          git(r.root, "rev-parse", r.candidate!.commit + "^{tree}") ===
            r.candidate!.tree,
          "Candidate commit mismatch.",
        );
        r.branch = acceptanceBranch(store, r);
        r.state = "accepting";
      } else if (r.attempt >= r.limit) {
        r.state = "exhausted";
        r.exhausted = true;
        r.gate = { ...actual, gateId: randomUUID() };
      } else {
        r.state = "running";
      }
    }
    save(store, r, "owner_" + action);
    if (r.state === "running") {
      r.stage = "build";
      if (r.cursor) r.cursor = routes.rework.to;
      r.attempt++;
      r.feedback = reason;
      if (!r.task.files)
        r.scope!.files = requestedPaths(r, r.scope!.files, reason);
      delete r.decision;
      delete r.gate;
      delete r.review;
      delete r.check;
      delete r.regression;
      delete r.summary;
      delete r.candidate;
      const scopeEvidence: Record<string, string> = {
        scope: r.evidence.scope!,
      };
      if (r.reports) {
        r.reports = r.reports.filter((report) => report.beforeBuild);
        for (const report of r.reports) {
          const key = report.evidenceKey ?? "analysis-" + report.index;
          scopeEvidence[key] = r.evidence[key]!;
        }
      }
      for (const [key, value] of Object.entries(r.evidence))
        if (key.startsWith("plan-")) scopeEvidence[key] = value;
      for (const item of currentArtifacts(r))
        if (item.type === "png" && scopeEvidence[item.key])
          scopeEvidence[item.id] = r.evidence[item.id]!;
      r.evidence = scopeEvidence;
      if (r.artifacts) r.artifacts = currentArtifacts(r);
      save(store, r, "rework_queued");
    }
    if (requestId)
      store.db
        .prepare("INSERT INTO receipts VALUES (?,?,?,?)")
        .run(store.projectId, requestId, payload, JSON.stringify(r));
  });
  if (r.branch && !store.db.isTransaction) return finishAcceptance(store, r);
  return action === "discard" ? tidy(store, r) : r;
}
