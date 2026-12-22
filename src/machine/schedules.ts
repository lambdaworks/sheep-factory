import { generate } from "../improve/generate.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CommandError, id } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { hash } from "../digest.ts";
import { transaction } from "../storage/database.ts";
import { showFactory, active } from "../factory/revisions.ts";

import { demoTask, isDemo } from "../delivery/demo.ts";
import { checkDescription } from "../delivery/intake.ts";
import { git, requireState } from "../delivery/git.ts";
import { history, schedules, type Spec } from "./schedule-list.ts";
export { history, schedules } from "./schedule-list.ts";
import { submit } from "../delivery/submit.ts";
import { wake } from "../delivery/coordinator.ts";
import type { Core } from "../runtime/core.ts";
import { capacity } from "../projects/registry.ts";
import { calendar, minute, preview } from "./calendar.ts";
import { cancelBenchmark, runBenchmark } from "../benchmark/project.ts";
import { prepare } from "../benchmark/plan.ts";

import { cronTimes } from "./cron.ts";
import { tickEvents } from "./events.ts";
import {
  authorizeTarget,
  automationSchedules,
  type CronSpec,
} from "./automation-schedules.ts";
import {
  draftInfo,
  openDraft,
  pinned,
  prepareDraft,
  saveDraft,
} from "../factory/editor.ts";

function legacyScope(spec: Spec | CronSpec) {
  return spec.adapter === "codex" && "files" in spec.task;
}
const obsoleteSchedule = "File permissions changed. Create a new schedule.";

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
      raw.taskType.length <= 64,
    "Provide a Codex task type.",
  );
  checkDescription(store, task);
  return {
    ...daily,
    adapter,
    taskType: raw.taskType,
    task,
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
    if (action === "authorize") {
      const row = automationSchedules(store).find((r) => r.id === key);
      requireState(row, "Review the current automation and generation.");
      requireState(!row.issue, row.issue ?? "Unavailable automation.");
      const entry = authorizeTarget(store, row.spec.target, input, row.review);
      if (entry) row.spec.target = entry.target;
      checkDescription(store, row.spec.task);
      const prior = db
        .prepare(
          "SELECT spec,enabled FROM schedules WHERE project_id=? AND id=?",
        )
        .get(p, key);
      if (prior) {
        const old = JSON.parse(String(prior.spec));
        requireState(
          old.automation === row.spec.automation &&
            old.trigger === row.spec.trigger,
          "Schedule identity conflict.",
        );
        if (
          prior.enabled &&
          old.generation === row.spec.generation &&
          old.revision === row.spec.revision &&
          JSON.stringify(old.target) === JSON.stringify(row.spec.target)
        )
          return schedules(store).find((r) => r.id === key);
        clearPending(store, key);
      }
      db.prepare(
        "INSERT INTO schedules VALUES(?,?,?,1,?) ON CONFLICT(project_id,id) DO UPDATE SET spec=excluded.spec, enabled=1,cursor=excluded.cursor",
      ).run(p, key, JSON.stringify(row.spec), now);
    } else if (action === "convert") {
      const row = schedules(store).find((r) => r.id === key);
      const edit = row && "convert" in row ? row.convert : null;
      requireState(
        row &&
          edit &&
          "path" in edit &&
          edit.path &&
          edit.content &&
          input === edit.review,
        "Review an eligible UTC daily schedule first.",
      );
      const source = row.spec.revision;
      requireState(
        !pinned(store, source).has(edit.path),
        "Choose an unused automation folder.",
      );
      const draft = {
        mode: "edit",
        source,
        token: null,
        edits: [{ path: edit.path, content: edit.content }],
      };
      if (draftInfo(store)) {
        const saved = openDraft(store, { source });
        requireState(
          saved.source === source &&
            !saved.unfinished &&
            JSON.stringify(saved.edits) === JSON.stringify(draft.edits),
          "Finish the current factory draft first.",
        );
      } else {
        const result = prepareDraft(store, draft, false);
        requireState(
          !result.diagnostic,
          result.diagnostic?.message ?? "Review the generated file.",
        );
        saveDraft(store, draft);
      }
    } else if (action === "add") {
      requireState(
        !/^cron-[a-f0-9]{48}$/.test(key),
        "Choose a local schedule ID outside the automation namespace.",
      );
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
      if (enabled) {
        requireState(
          !("automation" in row.spec),
          "Review and authorize this automation on this machine.",
        );
        requireState(!legacyScope(row.spec), obsoleteSchedule);
        requireState(
          active(store).generation === row.spec.generation &&
            active(store).activeRevision === row.spec.revision,
          "Review the changed factory and create a new schedule.",
        );
      }
      if (enabled !== row.enabled)
        db.prepare(
          "UPDATE schedules SET enabled=?,cursor=? WHERE project_id=? AND id=?",
        ).run(Number(enabled), now, p, key);
      if (!enabled) clearPending(store, key);
    }
    return schedules(store).find((r) => r.id === key);
  });
}
function clearPending(store: Store, key: string) {
  store.db
    .prepare(
      "UPDATE occurrences SET status='disabled' WHERE project_id=? AND id=? AND status='pending'",
    )
    .run(store.projectId, key);
}

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export async function tick(store: Store, core: Core, dispatch = wake) {
  try {
    tickEvents(store, core, dispatch);
  } catch {
    /* Events keep their pending rows. Schedules still run this tick. */
  }
  const p = store.projectId,
    db = store.db;
  // Reuse a verified immutable plan for all triggers in this tick. Check the
  // binding inside each claim transaction in case activation interleaves.
  let plan:
    | {
        generation: number;
        revision: string | null;
        rows: ReturnType<typeof automationSchedules>;
      }
    | undefined;
  const batch = 2048;
  // A benchmark claim names the process running it. Close claims whose process
  // is gone, so a killed tick neither stays claimed nor blocks a rebind.
  for (const row of db
    .prepare(
      "SELECT id,instant,detail,run_id FROM occurrences WHERE project_id=? AND status='claimed'",
    )
    .all(p)) {
    const pid = Number(/process (\d+)/.exec(String(row.detail))?.[1]);
    if (pid && alive(pid)) continue;
    let status = "failed",
      detail = "Interrupted before the benchmark finished.";
    try {
      // A benchmark that finished before the crash keeps its own result.
      const { report } = cancelBenchmark(store, String(row.run_id));
      if (report.state !== "canceled") {
        status = report.state === "complete" ? "completed" : report.state;
        detail = report.verdict;
      }
    } catch {
      /* The tick stopped before the benchmark recorded a plan. */
    }
    db.prepare(
      "UPDATE occurrences SET status=?,detail=? WHERE project_id=? AND id=? AND instant=? AND status='claimed'",
    ).run(status, detail, p, String(row.id), Number(row.instant));
  }
  // Claim every schedule at this tick's time before a benchmark runs, so a
  // long benchmark cannot turn later slots into missed ones.
  const benchmarks: {
    spec: Extract<Spec | CronSpec, { adapter: "benchmark" }>;
    runId: string;
  }[] = [];
  for (const entry of db
    .prepare(
      "SELECT id FROM schedules WHERE project_id=? AND enabled=1 ORDER BY id",
    )
    .all(p)) {
    const key = String(entry.id);
    const launch = transaction(db, () => {
      const row = db
        .prepare(
          "SELECT * FROM schedules WHERE project_id=? AND id=? AND enabled=1",
        )
        .get(p, key);
      if (!row) return;
      const spec: Spec | CronSpec = JSON.parse(String(row.spec)),
        now = minute(store.now()),
        cursor = Number(row.cursor);
      if (now < cursor) {
        // The clock moved back. Occurrence keys stop a slot running twice.
        db.prepare(
          "UPDATE schedules SET cursor=? WHERE project_id=? AND id=?",
        ).run(now, p, key);
        return;
      }
      if ("automation" in spec) {
        const { activeRevision: revision, generation } = active(store);
        if (
          !plan ||
          plan.revision !== revision ||
          plan.generation !== generation
        )
          plan = { generation, revision, rows: automationSchedules(store) };
        const current = plan.rows.find((r) => r.id === key);
        if (
          !current ||
          current.issue ||
          JSON.stringify(current.spec) !== String(row.spec)
        ) {
          db.prepare(
            "UPDATE schedules SET enabled=0 WHERE project_id=? AND id=?",
          ).run(p, key);
          db.prepare(
            "UPDATE occurrences SET status='stale',detail='Factory changed. Review authorization.' WHERE project_id=? AND id=? AND status='pending'",
          ).run(p, key);
          return;
        }
      }
      const slots =
        "automation" in spec
          ? cronTimes(spec.cron, cursor, now, batch)
          : calendar(spec, cursor, now);
      for (const when of slots) {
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
      ).run(slots.length === batch ? slots.at(-1)! : now, p, key);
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
      const legacy = legacyScope(spec);
      if (
        legacy ||
        active(store).generation !== spec.generation ||
        active(store).activeRevision !== spec.revision
      ) {
        record(
          "stale",
          legacy ? obsoleteSchedule : "Factory changed. Review a new schedule.",
        );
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
            "SELECT 1 FROM deliveries WHERE project_id=? AND state NOT IN ('reported','accepted','discarded','canceled','failed')",
          )
          .get(p)
      ) {
        record("pending", "Waiting for a delivery slot.");
        return;
      }
      if (spec.adapter === "benchmark") {
        record("claimed", "Benchmark running in process " + process.pid, runId);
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
          task: spec.adapter === "demo" ? demoTask : spec.task,
          taskType: spec.taskType,
          ...("automation" in spec && spec.target
            ? { target: spec.target }
            : {}),
        });
        record("submitted", "", runId);
      } catch (e) {
        record(
          "failed",
          e instanceof CommandError ? e.message : "Delivery failed validation.",
        );
      }
    });
    if (launch) benchmarks.push(launch);
  }
  // Recover the commit-to-wake window without issuing a second start.
  for (const row of db
    .prepare(
      "SELECT run_id FROM occurrences JOIN deliveries USING(project_id,run_id) WHERE project_id=? AND status='submitted' AND state IN ('running','canceling','accepting')",
    )
    .all(p))
    dispatch(store, String(row.run_id));
  // A stop signal cancels the running benchmark. Do not start the next one.
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    for (const { spec, runId } of benchmarks) {
      let status = "completed",
        detail = "";
      if (stopping) {
        db.prepare(
          "UPDATE occurrences SET status='failed',detail=? WHERE project_id=? AND run_id=?",
        ).run("Stopped before the benchmark started.", p, runId);
        continue;
      }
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
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
  if (stopping) process.exitCode = 130;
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
<key>EnvironmentVariables</key><dict><key>SHEEP_FACTORY_HOME</key><string>${escape(store.root)}</string><key>PATH</key><string>${escape(process.env.PATH ?? "/usr/bin:/bin")}</string></dict>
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
  if (cmd === "authorize" && key && args.length === 4)
    return configure(store, key, cmd, { review: args[2], sourceRun: args[3] });
  if ((cmd === "authorize" || cmd === "convert") && key && args.length === 3)
    return configure(store, key, cmd, args[2]);
  if (!key || args.length !== 2)
    throw new CommandError(
      "invalid",
      "Use schedule add, preview, authorize, convert, enable, pause, disable, history, list, agent or tick.",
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
