import { createHmac, timingSafeEqual } from "node:crypto";
import { CommandError } from "../contract.ts";
import { hash } from "../digest.ts";
import { githubEvents, type GithubKind } from "../factory/github-events.ts";
import { payloadObject, type Payload } from "./event-match.ts";

export type Delivery = { headers: Record<string, string>; body: Buffer };

function refuse(message: string): never {
  throw new CommandError("refused", message);
}

export function verifyGithub(
  { headers, body }: Delivery,
  secret: Buffer,
  deliveryIdHeader = "X-GitHub-Delivery",
) {
  const signature = /^sha256=([0-9a-f]{64})$/.exec(
    headers["x-hub-signature-256"] ?? "",
  )?.[1];
  const expected = createHmac("sha256", secret).update(body).digest();
  if (!signature || !timingSafeEqual(Buffer.from(signature, "hex"), expected))
    throw new CommandError("unauthorized", "Webhook authentication failed.");
  const type = headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json")
    refuse("Set the webhook content type to application/json.");
  const senderId = headers[deliveryIdHeader.toLowerCase()] ?? "";
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(senderId))
    refuse("The delivery ID header is missing or malformed.");
  let payload: unknown;
  try {
    payload = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(body),
    );
  } catch {}
  if (!payloadObject(payload)) refuse("The signed body is not a JSON object.");
  return {
    senderId,
    deliveryId: "github-" + hash(body).slice(0, 48),
    ...githubEvent(headers["x-github-event"] ?? "", payload),
  };
}

const object = (value: unknown): Payload => (payloadObject(value) ? value : {});

function shape(p: Payload): string | undefined {
  const has = (key: string) => payloadObject(p[key]);
  if (has("pull_request"))
    return has("review") || has("comment") || has("thread")
      ? undefined
      : "pull_request";
  if (has("issue")) return has("comment") ? undefined : "issues";
  if (typeof p.ref === "string" && "before" in p && "after" in p) return "push";
  if (typeof p.zen === "string" && "hook_id" in p) return "ping";
}

export function githubEvent(header: string, p: Payload) {
  const known = Object.hasOwn(githubEvents, header) || header === "ping";
  const actual = shape(p);
  if ((known || actual) && header !== actual)
    refuse("The signed body does not match the event header.");
  if (!known || header === "ping") return { kind: header };
  const kind = header as GithubKind;
  const { fields, actions } = githubEvents[kind];
  if (actions.length && typeof p.action !== "string")
    refuse("The signed body has no action.");
  const item = object(p[kind === "issues" ? "issue" : "pull_request"]);
  const ref = typeof p.ref === "string" ? p.ref : "";
  const values: Payload = {
    repository: object(p.repository).full_name,
    sender: object(p.sender).login,
    action: p.action,
    number: item.number,
    author: object(item.user).login,
    label: object(p.label).name,
    base: object(item.base).ref,
    head: object(item.head).ref,
    draft: item.draft,
    merged: item.merged,
    ref: p.ref,
    branch: ref.startsWith("refs/heads/") ? ref.slice(11) : undefined,
  };
  return {
    kind: header,
    event: actions.length ? kind + "_" + String(p.action) : kind,
    payload: Object.fromEntries(
      fields
        .filter((key) =>
          ["string", "number", "boolean"].includes(typeof values[key]),
        )
        .map((key) => [key, values[key]]),
    ),
  };
}
