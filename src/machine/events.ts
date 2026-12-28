import { followCommit } from "../factory/follow.ts";
import { CommandError, id } from "../contract.ts";
import { wake } from "../delivery/coordinator.ts";
import { git, requireState } from "../delivery/git.ts";
import { checkDescription, checkSlot } from "../delivery/intake.ts";
import { checkCore, submit } from "../delivery/submit.ts";
import { requireCodex } from "../delivery/codex.ts";
import { probe } from "../delivery/isolation.ts";
import { hash } from "../digest.ts";
import { canonical } from "../factory/profile.ts";
import { active } from "../factory/revisions.ts";
import { assertCheckout } from "../projects/identity.ts";
import type { Core } from "../runtime/core.ts";
import { transaction } from "../storage/database.ts";
import type { Store } from "../storage/store.ts";
import { authorizeTarget, automationPlans } from "./automation-schedules.ts";
import {
  eventIssue,
  matchEvent,
  payloadObject,
  type Payload,
} from "./event-match.ts";

export function eventTriggers(store: Store) {
  const grants = new Map(
    store.db
      .prepare(
        "SELECT trigger_id,review,source_run FROM event_grants WHERE project_id=?",
      )
      .all(store.projectId)
      .map((r) => [r.trigger_id, r]),
  );
  const rows = [];
  const seen = new Set<string>();
  for (const {
    a,
    job,
    problem,
    revision,
    generation,
    target,
    webhooks,
  } of automationPlans(store)) {
    for (const trigger of a.triggers) {
      const github = trigger.provider === "github" && !!webhooks.length;
      if (trigger.provider !== "custom" && !github) continue;
      const sources = webhooks.filter((w) => w.enabled).map((w) => w.name);
      const key = hash(
        canonical([
          a.name,
          trigger.event,
          trigger.filter ?? {},
          ...(github ? [trigger.provider] : []),
        ]),
      );
      if (seen.has(key)) continue;
      seen.add(key);
      const grant = grants.get(key);
      const spec = {
        ...(target ? { target } : {}),
        ...(github ? { sources } : {}),
        automation: a.name,
        label: a.displayName,
        trigger,
        revision,
        generation,
        task: job.task,
        taskType: job.taskType,
      };
      const review = hash(
        canonical([store.projectId, store.projectRoot, spec]),
      );
      const sourceRun =
        typeof grant?.source_run === "string" ? grant.source_run : undefined;
      const proof = sourceRun ? hash(canonical([review, sourceRun])) : review;
      const issue =
        problem ??
        eventIssue(trigger) ??
        (github && !sources.length
          ? "Enable a GitHub webhook source in the factory."
          : undefined);
      rows.push({
        id: key,
        spec,
        review,
        issue,
        sourceRun,
        proof,
        enabled:
          !issue &&
          grant?.review === proof &&
          (!target || !("stage" in target) || !!sourceRun),
      });
    }
  }
  return rows;
}
type Row = ReturnType<typeof eventTriggers>[number];

export function eventHistory(store: Store, key: string, limit = 50) {
  return store.db
    .prepare(
      `SELECT delivery_id AS deliveryId,datetime(instant/1000,'unixepoch') AS utc,
 generation,status,detail,run_id AS runId FROM event_deliveries
 WHERE project_id=? AND trigger_id=? ORDER BY rowid DESC LIMIT ?`,
    )
    .all(store.projectId, id(key), limit);
}
export function eventRows(store: Store) {
  return eventTriggers(store).map((row) => ({
    ...row,
    recent: eventHistory(store, row.id),
  }));
}

export function eventAccess(
  store: Store,
  key: string,
  operation: string,
  review: unknown,
) {
  const { db, projectId: p } = store;
  return transaction(db, () => {
    assertCheckout(store);
    const row = eventTriggers(store).find((r) => r.id === key);
    requireState(
      row && (operation === "authorize" || row.review === review),
      "Review the current event trigger and generation.",
    );
    if (operation === "authorize") {
      requireState(!row.issue, row.issue ?? "Unavailable trigger.");
      checkDescription(store, row.spec.task);
      const entry = authorizeTarget(store, row.spec.target, review, row.review);
      const source = entry?.sourceRun;
      const proof = source ? hash(canonical([row.review, source])) : row.review;
      db.prepare(
        "INSERT INTO event_grants(project_id,trigger_id,review,source_run) VALUES(?,?,?,?) ON CONFLICT(project_id,trigger_id) DO UPDATE SET review=excluded.review,source_run=excluded.source_run",
      ).run(p, key, proof, source ?? null);
    } else {
      requireState(operation === "pause", "Choose authorize or pause.");
      db.prepare(
        "DELETE FROM event_grants WHERE project_id=? AND trigger_id=?",
      ).run(p, key);
      db.prepare(
        "UPDATE event_deliveries SET status='rejected',detail='Delivery paused.' WHERE project_id=? AND trigger_id=? AND status='pending'",
      ).run(p, key);
    }
    return { id: key, enabled: operation === "authorize" };
  });
}

function route(rows: Row[], event: string, payload: Payload, provider: string) {
  const matched = new Map<string, Row>();
  for (const row of rows) {
    const { automation, trigger } = row.spec;
    if (!matchEvent(trigger, event, payload, provider).matched) continue;
    if (
      !matched.has(automation) ||
      (!matched.get(automation)?.enabled && row.enabled)
    )
      matched.set(automation, row);
  }
  return [...matched.values()];
}

function drain(store: Store, core: Core, rows: Row[]) {
  const { db, projectId: p } = store;
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const item of db
    .prepare(
      "SELECT rowid,* FROM event_deliveries WHERE project_id=? AND status='pending' ORDER BY instant,rowid",
    )
    .all(p)) {
    const row = byId.get(String(item.trigger_id));
    const finish = (
      status: string,
      detail: string,
      run: string | null = null,
    ) => {
      db.prepare(
        "UPDATE event_deliveries SET status=?,detail=?,run_id=? WHERE project_id=? AND rowid=?",
      ).run(status, detail, run, p, item.rowid!);
      if (run)
        db.prepare(
          "UPDATE event_deliveries SET run_id=? WHERE project_id=? AND delivery_id=? AND automation=? AND status='duplicate' AND run_id IS NULL",
        ).run(run, p, item.delivery_id!, item.automation!);
    };
    if (!row?.enabled || row.proof !== item.review) {
      finish("rejected", "Factory or authorization changed.");
      continue;
    }
    const runId =
      "event-" +
      hash(canonical([p, item.automation, item.delivery_id])).slice(0, 32);
    if (
      db
        .prepare(
          "SELECT 1 FROM event_deliveries e JOIN deliveries d USING(project_id,run_id) WHERE e.project_id=? AND e.automation=? AND d.state IN ('queued','running','canceling','accepting')",
        )
        .get(p, item.automation!)
    )
      continue;
    checkSlot(store, runId);
    try {
      checkCore(core);
      const codex = requireCodex(store, core);
      requireState(
        probe(codex.binary),
        "Worker isolation or Codex startup unavailable.",
      );
    } catch (error) {
      finish(
        "pending",
        "Waiting to retry. " +
          (error instanceof CommandError
            ? error.message
            : "Herdr Core is unavailable."),
      );
      break;
    }
    try {
      submit(store, core, {
        version: 1,
        command: "start",
        projectId: p,
        requestId: runId,
        runId,
        expectedVersion: 0,
        base: git(store.projectRoot, "rev-parse", "HEAD"),
        revision: row.spec.revision,
        adapter: "codex",
        task: row.spec.task,
        taskType: row.spec.taskType,
        ...(row.spec.target
          ? {
              target: {
                ...row.spec.target,
                ...(row.sourceRun ? { sourceRun: row.sourceRun } : {}),
              },
            }
          : {}),
      });
    } catch (error) {
      if (!(error instanceof CommandError)) {
        finish("pending", "Waiting to retry. Herdr Core is unavailable.");
        break;
      }
      if (error.code === "busy") break;
      finish("rejected", error.message);
      continue;
    }
    finish(
      "dispatched",
      row.spec.target
        ? "Started a read-only report."
        : "Foreman started a run.",
      runId,
    );
    break;
  }
}

function recover(store: Store, dispatch: typeof wake) {
  for (const row of store.db
    .prepare(
      `SELECT run_id FROM event_deliveries JOIN deliveries USING(project_id,run_id)
  WHERE project_id=? AND status='dispatched' AND state IN ('running','canceling','accepting')`,
    )
    .all(store.projectId))
    dispatch(store, String(row.run_id));
}
export function tickEvents(store: Store, core: Core, dispatch = wake) {
  const { db, projectId: p } = store;
  try {
    followCommit(store);
  } catch {}
  if (
    db
      .prepare(
        "SELECT 1 FROM event_deliveries WHERE project_id=? AND status='pending'",
      )
      .get(p)
  )
    transaction(db, () => {
      assertCheckout(store);
      drain(store, core, eventTriggers(store));
    });
  recover(store, dispatch);
}

export function emitEvent(
  store: Store,
  core: Core,
  event: string,
  deliveryId: string,
  payload: Payload,
  dryRun = false,
  dispatch = wake,
  intake?: ReturnType<typeof intakeState>,
  webhook?: { provider: string; source: string; senderId: string },
) {
  id(deliveryId);
  const provider = webhook?.provider ?? "custom";
  requireState(
    payloadObject(payload) && !eventIssue({ provider: "custom", event }),
    "Provide a custom event name and JSON object.",
  );
  const recorded = webhook ? provider + "/" + event : event;
  const { db, projectId: p } = store;
  const result = transaction(db, () => {
    assertCheckout(store);
    requireState(
      active(store).activeRevision,
      "Activate a factory in this checkout first.",
    );
    const rows = eventTriggers(store);
    if (dryRun) {
      const routed = new Set(
        route(rows, event, payload, provider).map((r) => r.id),
      );
      return {
        dryRun: true as const,
        results: rows
          .filter(
            ({ spec: { trigger } }) =>
              trigger.event === event && trigger.provider === provider,
          )
          .map((r) => ({
            automation: r.spec.automation,
            id: r.id,
            authorized: r.enabled,
            ...matchEvent(r.spec.trigger, event, payload, provider),
            routed: routed.has(r.id),
            issue: r.issue,
          })),
      };
    }
    const now = store.now();
    const received =
      webhook &&
      db
        .prepare(
          "SELECT delivery_id FROM webhook_receipts WHERE project_id=? AND source=? AND sender_id=?",
        )
        .get(p, webhook.source, webhook.senderId);
    if (received && received.delivery_id !== deliveryId)
      throw new CommandError(
        "refused",
        "Delivery ID already used for a different body.",
      );
    const prior = db
      .prepare(
        "SELECT event FROM event_intake WHERE project_id=? AND delivery_id=?",
      )
      .get(p, deliveryId);
    if (prior) {
      requireState(
        prior.event === recorded,
        "Delivery ID already used for a different event.",
      );
      db.prepare(
        `INSERT INTO event_deliveries SELECT project_id,delivery_id,automation,trigger_id,review,generation,?,'duplicate',
     'Already received. Original outcome was ' || status || '.',run_id FROM event_deliveries
     WHERE project_id=? AND delivery_id=? AND status!='duplicate'`,
      ).run(now, p, deliveryId);
    } else {
      db.prepare("INSERT INTO event_intake VALUES(?,?,?)").run(
        p,
        deliveryId,
        recorded,
      );
      const grants = intake && intakeState(store);
      const matches = route(rows, event, payload, provider);
      let queued = false;
      for (const row of matches) {
        const changed =
          row.enabled && intake && intake.get(row.id) !== grants?.get(row.id);
        const allowed = row.enabled && !changed;
        queued ||= allowed;
        db.prepare(
          "INSERT INTO event_deliveries VALUES(?,?,?,?,?,?,?,?,?,NULL)",
        ).run(
          p,
          deliveryId,
          row.spec.automation,
          row.id,
          row.proof,
          row.spec.generation,
          now,
          allowed ? "pending" : "rejected",
          changed
            ? "Factory or access changed during intake."
            : row.enabled
              ? "Waiting for a delivery slot."
              : (row.issue ?? "This Mac needs permission for this generation."),
        );
      }
      if (queued) drain(store, core, rows);
    }
    if (webhook && !received)
      db.prepare("INSERT INTO webhook_receipts VALUES(?,?,?,?,?)").run(
        p,
        webhook.source,
        webhook.senderId,
        deliveryId,
        now,
      );
    const results = db
      .prepare(
        "SELECT automation,status,detail,run_id AS runId FROM event_deliveries WHERE project_id=? AND delivery_id=? AND status!='duplicate' ORDER BY automation",
      )
      .all(p, deliveryId);
    return { dryRun: false as const, deliveryId, duplicate: !!prior, results };
  });
  if (!dryRun) recover(store, dispatch);
  return result;
}

export function intakeState(store: Store) {
  return new Map(
    store.db
      .prepare(
        "SELECT trigger_id,review,hex(grant_id) AS token FROM event_grants WHERE project_id=?",
      )
      .all(store.projectId)
      .map((r) => [String(r.trigger_id), String(r.review) + String(r.token)]),
  );
}

export async function readInput(
  limit: number,
  message: string,
  code = "invalid",
) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of process.stdin) {
    size += part.length;
    if (size > limit) throw new CommandError(code, message);
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

async function readPayload() {
  const input = await readInput(65536, "Limit the event payload to 64 KiB.");
  try {
    const value = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(input),
    );
    if (payloadObject(value)) return value;
  } catch {}
  throw new CommandError("invalid", "Provide a JSON object on stdin.");
}

export async function eventCommand(store: Store, core: Core, args: string[]) {
  const [cmd, key, arg, deliveryId, flag] = args;
  if (cmd === "list" && args.length === 1) return eventTriggers(store);
  if (cmd === "tick" && args.length === 1) {
    tickEvents(store, core);
    return { ok: true };
  }
  if (cmd === "history" && args.length === 2)
    return eventHistory(store, id(key), -1);
  if (cmd === "authorize" && args.length === 4)
    return eventAccess(store, id(key), cmd, {
      review: arg,
      sourceRun: deliveryId,
    });
  if ((cmd === "authorize" || cmd === "pause") && args.length === 3)
    return eventAccess(store, id(key), cmd, arg);
  if (
    cmd === "emit" &&
    key &&
    arg === "--id" &&
    deliveryId &&
    (args.length === 4 || (args.length === 5 && flag === "--dry-run"))
  ) {
    const intake = intakeState(store);
    const result = emitEvent(
      store,
      core,
      key,
      id(deliveryId),
      await readPayload(),
      !!flag,
      wake,
      intake,
    );
    if (result.results.some((r) => "status" in r && r.status === "rejected"))
      process.exitCode = 1;
    return result;
  }
  throw new CommandError(
    "invalid",
    "Use event list, history ID, authorize ID REVIEW, pause ID REVIEW, tick or emit NAME --id DELIVERY_ID [--dry-run].",
  );
}
