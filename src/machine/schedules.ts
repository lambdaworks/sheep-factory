import { generate } from "../improve/generate.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CommandError, id } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { hash } from "../digest.ts";
import { transaction } from "../storage/database.ts";
import { showFactory, active } from "../factory/revisions.ts";

import { demoTask, isDemo } from "../delivery/demo.ts";
import { approvedFiles, git, requireState } from "../delivery/git.ts";
import type { Task } from "../delivery/protocol.ts";
import { submit } from "../delivery/submit.ts";
import { wake } from "../delivery/coordinator.ts";
import type { Core } from "../runtime/core.ts";
import { capacity } from "../projects/registry.ts";
import { calendar, minute, preview, type Daily } from "./calendar.ts";
import { runBenchmark } from "../benchmark/project.ts";
import { prepare } from "../benchmark/plan.ts";

type Spec = Daily & { revision: string; generation: number } & (
    | { adapter: "demo" | "codex"; taskType: string; task: Task }
    | { adapter: "benchmark"; candidate: string; suite: string }
  );
function specFor(store: Store, raw: any): Spec {
  const { revision, generation } = showFactory(store);
  const { time, zone, adapter } = raw ?? {};
  preview({ time, zone }, store.now());
  const daily = { time, zone, revision, generation };
  if (adapter === "experiment") {
    const suite = id(raw.suite);
    const draft = generate(
      store,
      suite,
      id(raw.source),
      id(raw.target ?? "worker"),
    );
    prepare(store, suite, draft.candidate, draft.baseline);
    return {
      ...daily,
      adapter: "benchmark",
      candidate: draft.candidate,
      suite,
    };
  }
  if (adapter === "benchmark") {
    const suite = id(raw.suite),
      candidate = id(raw.candidate);
    prepare(store, suite, candidate);
    return { ...daily, adapter, candidate, suite };
  }
  if (adapter === "demo") {
    requireState(
      isDemo(store.projectRoot),
      "Demo schedules require the original reminders fixture.",
    );
    return { ...daily, adapter, task: demoTask, taskType: "Bug fix" };
  }
  const task = raw?.task;
  requireState(
    adapter === "codex" &&
      typeof raw.taskType === "string" &&
      raw.taskType.trim() &&
      raw.taskType.length <= 64 &&
      typeof task?.task === "string" &&
      task.task.trim() &&
      typeof task.acceptance === "string" &&
      task.acceptance.trim() &&
      Array.isArray(task.files) &&
      task.files.length <= 24 &&
      task.files.every((f: unknown) => typeof f === "string") &&
      task.files.some((f: string) => /\.test\.[cm]?js$/.test(f)) &&
      Number.isInteger(task.seconds) &&
      task.seconds > 0 &&
      task.seconds <= 300 &&
      Object.keys(task).every((k) =>
        ["files", "acceptance", "task", "seconds", "bugId"].includes(k),
      ) &&
      Buffer.byteLength(JSON.stringify(task)) < 65536,
    "Provide a Codex task, taskType, acceptance, approved paths including a regression test and 1–300 seconds.",
  );
  if (task.bugId !== undefined) id(task.bugId);
  return {
    ...daily,
    adapter,
    taskType: raw.taskType,
    task: { ...task, files: approvedFiles(store.projectRoot, task.files) },
  };
}
export function checkScheduleId(store: Store, key: string) {
  requireState(
    !store.db
      .prepare("SELECT 1 FROM schedules WHERE project_id=? AND id=?")
      .get(store.projectId, id(key)),
    "Choose a new schedule ID.",
  );
}

export function previewDelivery(store: Store, key: string, input: unknown) {
  requireState(
    input &&
      typeof input === "object" &&
      "adapter" in input &&
      (input.adapter === "demo" || input.adapter === "codex"),
    "Choose demo or Codex.",
  );
  checkScheduleId(store, key);
  const spec = specFor(store, input);
  return preview(spec, store.now()).slice(0, 3);
}

export function schedules(store: Store) {
  return store.db
    .prepare("SELECT * FROM schedules WHERE project_id=? ORDER BY id")
    .all(store.projectId)
    .map((r) => {
      const spec: Spec = JSON.parse(String(r.spec));
      return {
        id: String(r.id),
        enabled: !!r.enabled,
        spec,
        next: preview(spec, store.now()),
      };
    });
}
export function configure(
  store: Store,
  key: string,
  action: string,
  input?: unknown,
) {
  const p = store.projectId,
    db = store.db;
  id(key);
  return transaction(db, () => {
    const now = minute(store.now());
    if (action === "add") {
      const spec = specFor(store, input);
      requireState(
        db
          .prepare("INSERT OR IGNORE INTO schedules VALUES(?,?,?,0,?)")
          .run(p, key, JSON.stringify(spec), now).changes,
        "Choose a new schedule ID.",
      );
    } else {
      requireState(
        ["enable", "disable", "pause"].includes(action),
        "Choose enable, pause or disable.",
      );
      const row = schedules(store).find((s) => s.id === key);
      requireState(row, "Unknown schedule.");
      const enabled = action === "enable";
      if (enabled)
        requireState(
          active(store).generation === row.spec.generation &&
            active(store).activeRevision === row.spec.revision,
          "Review the changed factory and create a new schedule.",
        );
      if (enabled !== row.enabled)
        db.prepare(
          "UPDATE schedules SET enabled=?,cursor=? WHERE project_id=? AND id=?",
        ).run(Number(enabled), now, p, key);
      if (!enabled)
        db.prepare(
          "UPDATE occurrences SET status='disabled' WHERE project_id=? AND id=? AND status='pending'",
        ).run(p, key);
    }
    return schedules(store).find((r) => r.id === key);
  });
}
export function history(store: Store, key: string) {
  return store.db
    .prepare(
      "SELECT datetime(instant/1000,'unixepoch') AS utc,status,detail,run_id AS runId FROM occurrences WHERE project_id=? AND id=? ORDER BY instant DESC",
    )
    .all(store.projectId, id(key));
}

export async function tick(store: Store, core: Core, dispatch = wake) {
  const p = store.projectId,
    db = store.db;
  for (const { id: key } of schedules(store)) {
    const launch = transaction(db, () => {
      const row = db
        .prepare(
          "SELECT * FROM schedules WHERE project_id=? AND id=? AND enabled=1",
        )
        .get(p, key);
      if (!row) return;
      const spec: Spec = JSON.parse(String(row.spec)),
        now = minute(store.now()),
        cursor = Number(row.cursor);
      if (now < cursor) return;
      for (const when of calendar(spec, cursor, now)) {
        const pending = db
          .prepare(
            "SELECT 1 FROM occurrences WHERE project_id=? AND id=? AND status='pending'",
          )
          .get(p, key);
        const status =
          when < now ? "missed" : pending ? "coalesced" : "pending";
        db.prepare(
          "INSERT OR IGNORE INTO occurrences VALUES(?,?,?,?,?,NULL)",
        ).run(p, key, when, status, "");
      }
      db.prepare(
        "UPDATE schedules SET cursor=? WHERE project_id=? AND id=?",
      ).run(now, p, key);
      const due = db
        .prepare(
          "SELECT instant FROM occurrences WHERE project_id=? AND id=? AND status='pending'",
        )
        .get(p, key);
      if (!due) return;
      const stamp = Number(due.instant);
      const runId =
        "daily-" + hash(JSON.stringify([p, key, stamp])).slice(0, 32);
      const record = (status: string, detail = "", run: string | null = null) =>
        db
          .prepare(
            "UPDATE occurrences SET status=?,detail=?,run_id=? WHERE project_id=? AND id=? AND instant=?",
          )
          .run(status, detail, run, p, key, stamp);
      if (
        active(store).generation !== spec.generation ||
        active(store).activeRevision !== spec.revision
      ) {
        record("stale", "Factory changed. Review a new schedule.");
        db.prepare(
          "UPDATE schedules SET enabled=0 WHERE project_id=? AND id=?",
        ).run(p, key);
        return;
      }
      const { used, limit } = capacity(store);
      if (
        used >= limit ||
        db
          .prepare(
            "SELECT 1 FROM deliveries WHERE project_id=? AND state NOT IN ('accepted','discarded','canceled','failed')",
          )
          .get(p)
      ) {
        record("pending", "Waiting for a delivery slot.");
        return;
      }
      if (spec.adapter === "benchmark") {
        record("claimed", "", runId);
        return { spec, runId };
      }
      try {
        submit(store, core, {
          command: "start",
          version: 1,
          projectId: p,
          requestId: runId,
          runId,
          expectedVersion: 0,
          base: git(store.projectRoot, "rev-parse", "HEAD"),
          revision: spec.revision,
          adapter: spec.adapter,
          task: spec.task,
          taskType: spec.taskType,
        });
        record("submitted", "", runId);
      } catch (e) {
        record(
          "failed",
          e instanceof CommandError ? e.message : "Delivery failed validation.",
        );
      }
    });
    if (launch) {
      const { spec, runId } = launch;
      let status = "completed",
        detail = "";
      try {
        const result = await runBenchmark(
          store,
          runId,
          spec.suite,
          spec.candidate,
          spec.revision,
        );
        detail = result.report.verdict;
        if (result.report.state !== "complete") status = result.report.state;
      } catch (e) {
        status = "failed";
        detail = e instanceof CommandError ? e.message : "Benchmark failed.";
      }
      db.prepare(
        "UPDATE occurrences SET status=?,detail=? WHERE project_id=? AND run_id=?",
      ).run(status, detail, p, runId);
    }
  }
  // Recover the commit-to-wake window without issuing a second start.
  for (const row of db
    .prepare(
      "SELECT run_id FROM occurrences JOIN deliveries USING(project_id,run_id) WHERE project_id=? AND status='submitted' AND state IN ('running','canceling','accepting')",
    )
    .all(p))
    dispatch(store, String(row.run_id));
  return schedules(store);
}

function agent(store: Store) {
  const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const args = [
    process.execPath,
    fileURLToPath(new URL("../cli.ts", import.meta.url)),
    "schedule",
    "tick",
    store.projectId,
  ];
  const label = "local.herdr.factory." + store.projectId;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>${args.map((a) => "<string>" + escape(a) + "</string>").join("")}</array>
<key>WorkingDirectory</key><string>${escape(store.projectRoot)}</string>
<key>EnvironmentVariables</key><dict><key>HERDR_FACTORY_HOME</key><string>${escape(store.root)}</string><key>PATH</key><string>${escape(process.env.PATH ?? "/usr/bin:/bin")}</string></dict>
<key>StartInterval</key><integer>30</integer></dict></plist>`;
  return { label, xml };
}
export function scheduleCommand(store: Store, core: Core, args: string[]) {
  const [cmd, key] = args;
  if (cmd === "tick" && args.length <= 2) {
    requireState(
      !key || store.projectId === key,
      "Scheduled checkout changed.",
    );
    return tick(store, core);
  }
  if (cmd === "agent" && !key) return agent(store);
  if (!cmd || cmd === "list") return schedules(store);
  if (!key || args.length !== 2)
    throw new CommandError(
      "invalid",
      "Use schedule add, preview, enable, pause, disable, history, list, agent or tick.",
    );
  if (cmd === "history") return history(store, key);
  if (cmd === "preview")
    return schedules(store).find((r) => r.id === key) ?? null;
  return configure(
    store,
    key,
    cmd,
    cmd === "add" ? JSON.parse(readFileSync(0, "utf8")) : undefined,
  );
}
