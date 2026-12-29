import { CommandError } from "../contract.ts";
import { mcpFactoryEdit } from "../factory/visual.ts";
import { remoteMcp } from "../machine/remote.ts";
import { validateRequest } from "../storage/receipts.ts";
import type { Store } from "../storage/store.ts";
import { approve } from "./approvals.ts";
import { type McpEntry, toServer } from "./entry.ts";
import {
  approveServer,
  checkServer,
  customDraft,
  type Draft,
  draftFromHarness,
  forgetCredentials,
  harnessServers,
  keepSecrets,
  listServers,
  probeDraft,
  remoteSignIn,
  revokeServer,
  setSecret,
  signInServer,
} from "./service.ts";

export const mcpCommands = [
  "mcpServers",
  "mcpHarnesses",
  "mcpApprove",
  "mcpRevoke",
  "mcpCheck",
  "mcpSecret",
  "mcpSignIn",
  "mcpForget",
  "mcpProbe",
  "mcpAdd",
  "mcpAttach",
  "mcpRemove",
  "mcpRemote",
] as const;

export const isMcpCommand = (c: unknown): boolean =>
  typeof c === "string" && (mcpCommands as readonly string[]).includes(c);

function draftFor(store: Store, data: Record<string, unknown>): Draft {
  const source = data.server as Record<string, unknown> | undefined;
  if (!source || typeof source !== "object")
    throw new CommandError(
      "invalid",
      "Choose a harness server or a custom server.",
    );
  const base =
    typeof source.harness === "string"
      ? draftFromHarness(store, source.harness)
      : customDraft((source.custom ?? {}) as Record<string, unknown>);
  const given = data.secrets;
  if (given && typeof given === "object" && !Array.isArray(given))
    for (const [k, v] of Object.entries(given))
      if (typeof v === "string" && v) base.secrets[k] = v;
  return base;
}

function describeDraft(draft: Draft, needed: string[]) {
  return {
    name: draft.name,
    entry: draft.entry,
    secrets: needed.map((name) => ({ name, known: !!draft.secrets[name] })),
  };
}

function neededSecrets(draft: Draft) {
  const auth = draft.entry["x-herdr-auth"]?.secret;
  return [...new Set([...Object.keys(draft.secrets), ...(auth ? [auth] : [])])];
}

export async function mcpPanel(store: Store, data: Record<string, unknown>) {
  validateRequest(store, data);
  switch (data.command) {
    case "mcpServers":
      return { servers: listServers(store) };
    case "mcpHarnesses":
      return { harnesses: harnessServers(store) };
    case "mcpApprove":
      return { server: await approveServer(store, data.name, data.digest) };
    case "mcpRevoke":
      return { server: revokeServer(store, data.name) };
    case "mcpCheck":
      return { server: await checkServer(store, data.name) };
    case "mcpSecret":
      return {
        server: await setSecret(store, data.name, data.secret, data.value),
      };
    case "mcpSignIn":
      return { server: await signInServer(store, data.name) };
    case "mcpForget":
      return { server: forgetCredentials(store, data.name) };
    case "mcpProbe": {
      const draft = draftFor(store, data);
      const needed = neededSecrets(draft);
      const missing = needed.filter((s) => !draft.secrets[s]);
      const probe = missing.length
        ? {
            ok: false,
            state: "token",
            detail: "Add " + missing.join(", ") + " to check the server.",
            tools: [],
          }
        : await probeDraft(store, draft);
      return { draft: describeDraft(draft, needed), probe };
    }
    case "mcpAdd": {
      const draft = draftFor(store, data);
      const tools = data.tools;
      if (
        !Array.isArray(tools) ||
        !tools.length ||
        !tools.every((t) => typeof t === "string")
      )
        throw new CommandError("invalid", "Tick at least one tool.");
      const needed = neededSecrets(draft);
      const entry: McpEntry = {
        ...draft.entry,
        "x-herdr-tools": tools as string[],
      };
      const commandSecrets = entry.url ? [] : needed;
      const { server: _server, ...request } = data;
      const result = mcpFactoryEdit(store, {
        ...request,
        name: draft.name,
        entry,
        secrets: commandSecrets,
      });
      if ("form" in result && result.form) {
        keepSecrets(
          store,
          draft.name,
          Object.fromEntries(
            needed.flatMap((s) =>
              draft.secrets[s] ? [[s, draft.secrets[s]!]] : [],
            ),
          ),
        );
        const secretsFor = entry.url ? needed : commandSecrets;
        approve(store, toServer(draft.name, entry, secretsFor));
      }
      return result;
    }
    case "mcpRemote": {
      const destination = String(data.destination ?? "");
      const request: Record<string, unknown> = {
        op: data.op,
        name: data.name,
        ...(data.digest !== undefined ? { digest: data.digest } : {}),
        ...(data.secret !== undefined ? { secret: data.secret } : {}),
        ...(data.value !== undefined ? { value: data.value } : {}),
      };
      if (data.op === "signin") {
        request.op = "credential";
        request.oauth = await remoteSignIn(store, data.name);
      }
      return { server: remoteMcp(store, destination, request) };
    }
    case "mcpAttach": {
      const { entry: _entry, ...rest } = data;
      return mcpFactoryEdit(store, rest);
    }
    case "mcpRemove":
      return mcpFactoryEdit(store, { ...data, remove: true });
    default:
      throw new CommandError("unsupported", "Unknown panel command.");
  }
}
