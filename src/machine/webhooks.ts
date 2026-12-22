import { CommandError } from "../contract.ts";
import { wake } from "../delivery/coordinator.ts";
import { active, showFactory } from "../factory/revisions.ts";
import type { Core } from "../runtime/core.ts";
import type { Store } from "../storage/store.ts";
import { payloadObject } from "./event-match.ts";
import { emitEvent, intakeState, readInput } from "./events.ts";
import { verifyGithub, type Delivery } from "./github.ts";
import { forgetSecret, readSecret, saveSecret } from "./webhook-secrets.ts";

const bodyLimit = 1024 * 1024;
export const refusedStatus = 65;
export const retryStatus = 75;

export function receiveStatus(error: unknown) {
  return error instanceof CommandError &&
    ["refused", "unauthorized"].includes(error.code)
    ? refusedStatus
    : retryStatus;
}

function sources(store: Store) {
  return active(store).activeRevision
    ? (showFactory(store).manifest.webhooks ?? [])
    : [];
}

export function webhookRows(store: Store) {
  return sources(store).map((source) => ({
    ...source,
    secret: !!readSecret(store, source.secretName),
    recent: store.db
      .prepare(
        "SELECT sender_id AS senderId,delivery_id AS deliveryId,datetime(instant/1000,'unixepoch') AS utc FROM webhook_receipts WHERE project_id=? AND source=? ORDER BY rowid DESC LIMIT 10",
      )
      .all(store.projectId, source.name),
  }));
}

export function parseDelivery(input: Buffer): Delivery {
  let value: unknown;
  try {
    value = JSON.parse(input.toString("utf8"));
  } catch {}
  const headers: Record<string, string> = Object.create(null);
  let valid =
    payloadObject(value) &&
    payloadObject(value.headers) &&
    typeof value.body === "string";
  if (valid && payloadObject(value))
    for (const [name, text] of Object.entries(value.headers as object)) {
      const key = name.toLowerCase();
      if (typeof text !== "string" || key in headers) valid = false;
      else headers[key] = text;
    }
  const encoded = valid ? String((value as { body: string }).body) : "";
  const body = Buffer.from(encoded, "base64");
  if (!valid || body.toString("base64") !== encoded)
    throw new CommandError(
      "refused",
      "Provide JSON with a headers object and the exact request body in base64.",
    );
  if (body.length > bodyLimit)
    throw new CommandError("refused", "Limit the webhook body to 1 MiB.");
  return { headers, body };
}

export function receiveWebhook(
  store: Store,
  core: Core,
  name: string,
  delivery: Delivery,
  dryRun = false,
  dispatch = wake,
  intake = intakeState(store),
) {
  const source = sources(store).find((s) => s.name === name);
  if (!source?.enabled)
    throw new CommandError(
      source ? "refused" : "conflict",
      source
        ? "This webhook source is disabled in the factory."
        : "The active factory has no webhook source with this name.",
    );
  const secret = readSecret(store, source.secretName);
  if (!secret)
    throw new CommandError(
      "conflict",
      "Save the secret " + source.secretName + " on this Mac first.",
    );
  const verified = verifyGithub(delivery, secret, source.deliveryIdHeader);
  const { senderId, deliveryId, kind } = verified;
  if (!("event" in verified) || !verified.event || !verified.payload)
    return { source: name, senderId, event: kind, ignored: true as const };
  const { event, payload } = verified;
  return {
    source: name,
    senderId,
    event,
    ...emitEvent(
      store,
      core,
      event,
      deliveryId,
      payload,
      dryRun,
      dispatch,
      intake,
      { provider: "github", source: name, senderId },
    ),
  };
}

export async function webhookCommand(store: Store, core: Core, args: string[]) {
  const [command, name, flag] = args;
  if (command === "list" && args.length === 1) return webhookRows(store);
  if (command === "secret" && name && args.length === 2) {
    const value = await readInput(4098, "Limit the secret to 4096 bytes.");
    let end = value.length;
    if (value[end - 1] === 10) end--;
    if (value[end - 1] === 13) end--;
    saveSecret(store, name, value.subarray(0, end));
    return { secretName: name, saved: true };
  }
  if (command === "forget" && name && args.length === 2) {
    forgetSecret(store, name);
    return { secretName: name, saved: false };
  }
  if (
    command === "receive" &&
    name &&
    (args.length === 2 || (args.length === 3 && flag === "--dry-run"))
  ) {
    const intake = intakeState(store);
    const input = await readInput(
      bodyLimit * 1.5,
      "Limit the webhook body to 1 MiB.",
      "refused",
    );
    const result = receiveWebhook(
      store,
      core,
      name,
      parseDelivery(input),
      !!flag,
      wake,
      intake,
    );
    if (
      "results" in result &&
      result.results.some((r) => "status" in r && r.status === "rejected")
    )
      process.exitCode = refusedStatus;
    return result;
  }
  throw new CommandError(
    "invalid",
    "Use webhook list, secret NAME, forget NAME or receive SOURCE [--dry-run].",
  );
}
