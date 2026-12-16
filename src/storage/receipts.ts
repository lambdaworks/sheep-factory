import { CommandError, id } from "../contract.ts";
import { hash } from "../digest.ts";
import { canonical } from "../factory/profile.ts";
import type { Store } from "./store.ts";
import { transaction } from "./database.ts";

export function validateRequest(store: Store, data: Record<string, unknown>) {
  const requestId = id(data.requestId);
  if (data.version !== 1)
    throw new CommandError("unsupported", "Use panel protocol version 1.");
  if (data.projectId !== store.projectId)
    throw new CommandError(
      "forbidden",
      "Project changed. Reopen the original checkout.",
    );
  return requestId;
}

// Preserve the version 1 payload digest for existing panel, scheduler and remote retries.
export function withReceipt<T>(
  store: Store,
  data: Record<string, unknown>,
  fields: string[],
  apply: () => T,
): T {
  const requestId = validateRequest(store, data);
  const allowed = ["version", "requestId", "projectId", "command", ...fields];
  if (
    allowed.length !== Object.keys(data).length ||
    !allowed.every((key) => Object.hasOwn(data, key))
  )
    throw new CommandError("invalid", "Unexpected panel request fields.");
  const digest = hash(canonical({ panel: data }));
  return transaction(store.db, () => {
    const prior = store.db
      .prepare(
        "SELECT payload_hash,response FROM receipts WHERE project_id=? AND request_id=?",
      )
      .get(store.projectId, requestId);
    if (prior) {
      if (prior.payload_hash !== digest)
        throw new CommandError(
          "conflict",
          "Request ID already used for another action.",
        );
      return JSON.parse(String(prior.response));
    }
    const result = apply();
    store.db
      .prepare("INSERT INTO receipts VALUES(?,?,?,?)")
      .run(store.projectId, requestId, digest, JSON.stringify(result));
    return result;
  });
}
