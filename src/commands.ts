import { answerGate } from "./delivery/gates.ts";
import { revisionCommand } from "./activation/service.ts";
import { decide } from "./delivery/engine.ts";
import { type Core } from "./runtime/core.ts";
import { start, reconcile } from "./runtime/recover.ts";
import { CommandError, id } from "./contract.ts";
import { Store, type Mutation } from "./storage/store.ts";

export function execute(
  store: Store,
  core: Core,
  request: Mutation,
  wake?: (runId: string, coordinatorId: string) => void,
) {
  const claim = store.begin(request);
  if ("result" in claim) {
    if (claim.wake) wake?.(request.runId, claim.wake);
    return claim.result;
  }
  const { lease } = claim;
  const checkpoint = () => store.checkpoint(lease);
  checkpoint();
  const job = lease.snapshot.job;
  const outcome = lease.dispatch
    ? start(core, job, !!request.loseReply, checkpoint)
    : reconcile(
        core,
        job,
        request.command === "cancel" ? "cancel" : request.action,
        checkpoint,
      );
  return store.finish(lease, outcome);
}

export function envelope(
  store: Store,
  core: Core,
  input: unknown,
  wake?: (runId: string, coordinatorId: string) => void,
) {
  let requestId: string | null = null;
  try {
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new CommandError("invalid", "Expected a JSON object");
    const data = input as Record<string, unknown>;
    requestId = id(data.requestId);
    if (data.version !== 1)
      throw new CommandError("unsupported", "Expected version 1");
    if (data.projectId !== undefined && data.projectId !== store.projectId)
      throw new CommandError(
        "forbidden",
        "Project does not match this checkout",
      );
    const command = data.command;
    if (command === "answer")
      return { ok: true as const, requestId, result: answerGate(store, data) };
    if (
      command === "approve" ||
      command === "undo" ||
      command === "rejectBenchmark"
    )
      return {
        ok: true as const,
        requestId,
        result: revisionCommand(store, data),
      };
    const fields = ["requestId", "version", "command", "projectId"];
    if (command !== "list") fields.push("runId");
    if (command === "create" || command === "cancel" || command === "reconcile")
      fields.push("expectedVersion");
    if (command === "decide")
      fields.push(
        "expectedVersion",
        "gateId",
        "candidateDigest",
        "evidenceDigest",
        "disposition",
        "reason",
        "reasonKind",
      );
    if (Object.keys(data).some((k) => !fields.includes(k)))
      throw new CommandError("invalid", "Unexpected command fields");
    const ok = (result: unknown) => ({ ok: true as const, requestId, result });
    if (command === "list") return ok(store.list());
    if (command === "show") return ok(store.show(id(data.runId)));
    if (command === "validate") return ok(store.validate(id(data.runId)));
    if (command === "history") return ok(store.history(id(data.runId)));
    if (command === "decide") {
      const {
        gateId,
        candidateDigest,
        evidenceDigest,
        disposition,
        reason = "",
        expectedVersion,
      } = data;
      if (
        typeof gateId !== "string" ||
        typeof candidateDigest !== "string" ||
        typeof evidenceDigest !== "string" ||
        typeof disposition !== "string" ||
        (data.reasonKind !== undefined &&
          typeof data.reasonKind !== "string") ||
        typeof reason !== "string" ||
        typeof expectedVersion !== "number" ||
        !Number.isSafeInteger(expectedVersion)
      )
        throw new CommandError(
          "invalid",
          "Expected a version, owner disposition and complete gate identity.",
        );
      return ok(
        decide(
          store,
          id(data.runId),
          { gateId, candidateDigest, evidenceDigest },
          disposition,
          reason,
          expectedVersion,
          requestId,
          data.reasonKind,
        ),
      );
    }
    if (command !== "create" && command !== "cancel" && command !== "reconcile")
      throw new CommandError("unsupported", "Unknown command");
    const expectedVersion = data.expectedVersion;
    if (
      typeof expectedVersion !== "number" ||
      !Number.isSafeInteger(expectedVersion) ||
      expectedVersion < 0 ||
      (command === "create" && expectedVersion !== 0)
    )
      throw new CommandError(
        "invalid",
        "Use the current run version, or 0 for create",
      );
    const result = execute(
      store,
      core,
      { requestId, command, runId: id(data.runId), expectedVersion },
      wake,
    );
    if (result.state === "needs_inspection")
      throw new CommandError(
        "needs_inspection",
        result.reason ?? "Inspect this run",
      );
    return ok(result);
  } catch (error) {
    return {
      ok: false as const,
      requestId,
      error:
        error instanceof CommandError
          ? { code: error.code, message: error.message }
          : { code: "unavailable", message: "Factory storage unavailable" },
    };
  }
}
