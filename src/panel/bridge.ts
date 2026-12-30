import { autosave, openEditor } from "../factory/autosave.ts";
import { sessionSupport } from "../delivery/isolation.ts";
import { findCodex } from "../delivery/codex.ts";
import { visualFactory } from "../factory/visual.ts";
import { modelCatalog } from "../delivery/models.ts";
import { activateFactory, reviewFactory } from "../activation/manual.ts";
import { saveDraft, discardDraft, draftInfo } from "../factory/editor.ts";
import { preflight } from "./preflight.ts";
import { submit } from "../delivery/submit.ts";
import { validateRequest, withReceipt } from "../storage/receipts.ts";
import { isMcpCommand, mcpPanel } from "../mcp/panel.ts";
import { listServers } from "../mcp/service.ts";

import { availableHarnesses } from "../delivery/harnesses.ts";
function panelServers(store: Store) {
  try {
    return listServers(store);
  } catch {
    return [];
  }
}
import { execFileSync } from "node:child_process";
import { eventAccess, eventRows, eventTriggers } from "../machine/events.ts";
import {
  eventExample,
  eventIssue,
  payloadObject,
} from "../machine/event-match.ts";
import { configure } from "../machine/schedules.ts";
import { scheduleCounts } from "../machine/automation-schedules.ts";
import { scheduleRows } from "../machine/schedule-list.ts";
import { openPanelStore, panelSchedules } from "./checkout.ts";
import { destinations, linkDestination } from "../machine/remote.ts";
import {
  configureRunner,
  cancelQueuedRunner,
  abandonQueuedRunner,
  linkedRunners,
  queueRunner,
  refreshRunners,
  runnerAction,
  runnerQueue,
} from "../machine/runner-queue.ts";
import { herdrMachines } from "../machine/herdr-machines.ts";
import { panelProjects } from "./spaces.ts";
import { manage } from "../projects/registry.ts";
import { reviewRemoval, removeFactory } from "../factory/disconnect.ts";
import { recoverSave } from "../factory/save.ts";
import { recoverPublication } from "../factory/publication.ts";
import { destination } from "../factory/destination.ts";
import { createStarter } from "../factory/starter.ts";
import { review, revisionHistory } from "../activation/service.ts";
import { cancelBenchmark } from "../benchmark/project.ts";
import { draft, replay, reject } from "../improve/project.ts";
import { quality } from "../quality/report.ts";
import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  readFileSync,
  unlinkSync,
  rmdirSync,
  rmSync,
  readdirSync,
  lstatSync,
} from "node:fs";
import { basename, join } from "node:path";
import { CommandError, id } from "../contract.ts";
import type { Store } from "../storage/store.ts";
import { type Core } from "../runtime/core.ts";
import { panelArtifact } from "./artifact.ts";
import { envelope } from "../commands.ts";
import { readObject } from "../storage/artifacts.ts";

import { imports } from "../factory/shared-source.ts";
import { mapping, FactoryError } from "../factory/source.ts";
import { inspectFactory, compatibility } from "../factory/resolve.ts";
import {
  active,
  bindFactory,
  RevisionError,
  showSnapshot,
  importFactory,
} from "../factory/revisions.ts";
import { close, control, dismiss } from "../delivery/engine.ts";
import { requireState } from "../delivery/git.ts";
import { register, startQueued, wake } from "../delivery/coordinator.ts";
import { draftPreview, snapshot, promptPaths } from "./snapshot.ts";
import { changesFor, improvePage, panelPages } from "./pages.ts";

const fields = {
  autosaveFactory: ["source", "token", "edits", "visual"],
  saveFactoryDraft: ["source", "token", "edits"],
  discardFactoryDraft: ["token"],
  activateFactory: [
    "base",
    "generation",
    "mode",
    "source",
    "token",
    "edits",
    "candidate",
    "comparison",
  ],
  cancelBenchmark: ["experiment"],
  draft: ["pattern", "protocol"],
  compare: ["proposal"],
  reject: ["proposal", "reason"],
  eventAccess: ["key", "operation", "review"],
  schedule: ["key", "operation", "spec", "revision", "generation"],
  counts: ["value"],
  activity: ["value"],
  limit: ["value"],
  parallel: ["value"],
  removeFactory: ["mode", "comparison"],
  linkMachine: ["name", "project", "identity"],
  rebind: ["value"],
  createFactory: [
    "destination",
    "name",
    "model",
    "reasoning",
    "maxAttempts",
    "shadowThreshold",
  ],
  import: ["directory"],
  bind: ["revision"],
  cancel: ["runId", "expectedVersion"],
  resume: ["runId", "expectedVersion"],
  dismiss: ["runId", "expectedVersion"],
  close: ["runId", "expectedVersion", "reason"],
};
function inspectImport(directory: string, data: Record<string, unknown>) {
  const repositories: Record<string, string> = Object.create(null);
  if (Object.hasOwn(data, "repositories")) {
    requireState(payloadObject(data.repositories), "Select local Git folders.");
    for (const [key, path] of Object.entries(data.repositories)) {
      requireState(
        typeof path === "string" && path.startsWith("/"),
        "Choose a local Git folder.",
      );
      repositories[key] = path;
    }
  }
  let addition;
  if (Object.hasOwn(data, "addition")) {
    const a = data.addition;
    requireState(
      payloadObject(a) &&
        typeof a.alias === "string" &&
        typeof a.yaml === "string",
      "Enter a new import alias and YAML.",
    );
    addition = { alias: a.alias, yaml: a.yaml };
  }
  return inspectFactory(directory, { repositories }, addition);
}

export function mutate(
  store: Store,
  core: Core,
  data: Record<string, unknown>,
) {
  if (data.command === "start") {
    const result = submit(store, core, data);
    wake(store, result.runId);
    return result;
  }
  const requestId = validateRequest(store, data);
  recoverPublication(store);
  recoverSave(store);
  if (data.command === "reviewRemoval") return reviewRemoval(store);
  if (data.command === "remoteStart") return queueRunner(store, core, data);
  if (data.command === "remoteCancelQueued")
    return cancelQueuedRunner(store, data);
  if (data.command === "remoteAbandonQueued")
    return abandonQueuedRunner(store, data);
  if (data.command === "remoteRefresh") return refreshRunners(store, core);
  if (data.command === "remoteAction") return runnerAction(store, core, data);
  if (data.command === "configureRunner")
    return configureRunner(store, core, data);
  if (data.command === "previewDestination") {
    const { directory } = destination(store, data.directory);
    return { directory };
  }
  if (data.command === "previewImport") {
    requireState(
      typeof data.directory === "string" && data.directory.startsWith("/"),
      "Select a local factory folder.",
    );
    if (
      lstatSync(data.directory, { throwIfNoEntry: false })?.isDirectory() &&
      !readdirSync(data.directory).length
    ) {
      return {
        empty: true,
        directory: destination(store, data.directory).directory,
      };
    }
    const { source, effective, manifest, revision } = inspectImport(
      data.directory,
      data,
    );
    let grants = {};
    if ([...source.files.keys()].some((f) => f.startsWith("imports/"))) {
      try {
        const root = mapping("factory.yaml", source.read("factory.yaml"));
        const sources = imports(
          source,
          Array.isArray(root.codeForges) ? root.codeForges : [],
        ).map(({ info }) => info);
        grants = { sources };
      } catch (error) {
        if (!(error instanceof FactoryError)) throw error;
      }
    }
    if ("inspection" in manifest)
      return {
        revision,
        ...compatibility(manifest, data.addition ? undefined : source),
        ...grants,
        files: manifest.files.map((f) => f.path),
      };
    const prompts = new Set(
      promptPaths(
        effective.files.get("factory.yaml")!.toString("utf8"),
      ).values(),
    );
    prompts.delete("factory.yaml");
    return {
      revision,
      ...compatibility(manifest, data.addition ? undefined : source),
      ...grants,
      ...(manifest.components ? { pins: manifest.components.pins } : {}),
      workers: Object.keys(manifest.workers).length,
      prompts: prompts.size,
      checks: manifest.settings.checks.map((check) => check.argv.join(" ")),
    };
  }
  if (data.command === "copyEvent") {
    const event = data.event;
    requireState(
      typeof event === "string" &&
        payloadObject(data.filter) &&
        !eventIssue({ provider: "custom", event, filter: data.filter }),
      "Check the custom event and filters.",
    );
    try {
      execFileSync("/usr/bin/pbcopy", [], {
        input: eventExample(event, data.filter),
        timeout: 3000,
      });
    } catch {
      throw new CommandError(
        "conflict",
        "Could not copy the command. Select the example manually.",
      );
    }
    return { copied: true };
  }
  if (data.command === "visualFactory") return visualFactory(store, data);
  if (data.command === "openFactoryDraft") return openEditor(store, data);
  if (data.command === "reviewFactory") return reviewFactory(store, data);
  if (data.command === "preflight") return preflight(store, core, data);
  if (
    data.command === "approve" ||
    data.command === "undo" ||
    data.command === "rejectBenchmark"
  ) {
    const reply = envelope(store, core, data);
    if (!reply.ok)
      throw new CommandError(reply.error.code, reply.error.message);
    return reply.result;
  }
  if (data.command === "decide" || data.command === "answer") {
    const reply = envelope(store, core, data);
    if (!reply.ok)
      throw new CommandError(reply.error.code, reply.error.message);
    const runId = id(data.runId);
    register(store, runId);
    wake(store, runId);
    const run = reply.result as { version: number; state: string };
    return { runId, version: run.version, state: run.state };
  }
  const command = data.command as keyof typeof fields;
  if (typeof command !== "string" || !Object.hasOwn(fields, command))
    throw new CommandError("unsupported", "Unknown panel command.");
  const expected =
    command === "createFactory" && !Object.hasOwn(data, "reasoning")
      ? fields.createFactory.filter((key) => key !== "reasoning")
      : command === "import" && Object.hasOwn(data, "revision")
        ? [
            "directory",
            "revision",
            ...["repositories", "addition"].filter((key) =>
              Object.hasOwn(data, key),
            ),
          ]
        : fields[command];
  const requestFields =
    command === "activateFactory"
      ? [
          ...expected,
          ...["destination", "saveOnly", "resolution", "decision"].filter(
            (key) => Object.hasOwn(data, key),
          ),
        ]
      : expected;
  if (command === "activateFactory" || command === "removeFactory") {
    try {
      return withReceipt(store, data, requestFields, () =>
        command === "removeFactory"
          ? removeFactory(store, data, requestId)
          : activateFactory(store, data, requestId),
      );
    } finally {
      recoverPublication(store);
      recoverSave(store);
    }
  }
  const result = withReceipt(store, data, requestFields, () => {
    if (command === "linkMachine")
      return linkDestination(
        store,
        id(data.name),
        id(data.project),
        id(data.identity),
      );
    if (command === "autosaveFactory") return autosave(store, data);
    if (command === "saveFactoryDraft") return saveDraft(store, data);
    if (command === "discardFactoryDraft")
      return discardDraft(store, data.token);
    let result;
    if (command === "eventAccess")
      return eventAccess(store, id(data.key), id(data.operation), data.review);
    if (command === "schedule") {
      const binding = active(store);
      requireState(
        binding.activeRevision === data.revision &&
          binding.generation === data.generation,
        "Refresh the factory revision.",
      );
      result = configure(store, id(data.key), id(data.operation), data.spec);
    } else if (
      command === "counts" ||
      command === "activity" ||
      command === "rebind" ||
      command === "limit" ||
      command === "parallel"
    )
      result = manage(store, command, id(data.value));
    else if (command === "draft")
      result = draft(store, id(data.pattern), data.protocol);
    else if (command === "cancelBenchmark")
      result = { report: cancelBenchmark(store, id(data.experiment)).report };
    else if (command === "compare") result = replay(store, id(data.proposal));
    else if (command === "reject")
      result = reject(store, id(data.proposal), data.reason);
    else if (command === "createFactory") result = createStarter(store, data);
    else if (command === "import") {
      requireState(
        typeof data.directory === "string" && data.directory.startsWith("/"),
        "Select a local factory folder.",
      );
      const input = inspectImport(data.directory, data);
      if (Object.hasOwn(data, "revision"))
        requireState(
          data.revision === input.revision,
          "The selected factory changed. Choose the folder again to review its current files.",
        );
      const { revision } = importFactory(store, input);
      result = { revision, ...compatibility(input.manifest) };
    } else if (command === "bind") {
      result = bindFactory(store, id(data.revision));
    } else {
      const runId = id(data.runId);
      const r =
        command === "close"
          ? close(store, core, runId, data.expectedVersion, String(data.reason))
          : command === "dismiss"
            ? dismiss(store, runId, data.expectedVersion)
            : control(store, runId, command, data.expectedVersion);
      register(store, runId);
      result = { runId, state: r.state, version: r.version };
    }
    return result;
  });
  if (result && "runId" in result && result.runId) wake(store, result.runId);
  if (data.command === "limit" || data.command === "parallel")
    startQueued(store, data.command === "limit");
  return result;
}

const unusedAge = 60 * 60 * 1000;
function removeUnused(home: string) {
  for (const name of readdirSync(home)) {
    if (!/^panel-[a-zA-Z0-9]{6}$/.test(name)) continue;
    const dir = join(home, name);
    try {
      const stat = lstatSync(dir);
      if (stat.isDirectory() && Date.now() - stat.mtimeMs > unusedAge)
        rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
}

function request(home: string, token?: string) {
  if (!token) return JSON.parse(readFileSync(0, "utf8"));
  requireState(/^panel-[a-zA-Z0-9]{6}$/.test(token), "Invalid request token.");
  const dir = join(realpathSync(home), token),
    path = join(dir, "request.json");
  requireState(lstatSync(dir).isDirectory(), "Invalid request directory.");
  try {
    const stat = lstatSync(path);
    requireState(
      stat.isFile() &&
        stat.nlink === 1 &&
        stat.size <= 8 * 1024 * 1024 + 96 * 1024,
      "Expected a small regular request file.",
    );
    const data = JSON.parse(readFileSync(path, "utf8"));
    requireState(
      stat.size <= 96 * 1024 ||
        [
          "autosaveFactory",
          "saveFactoryDraft",
          "reviewFactory",
          "activateFactory",
          "visualFactory",
          "mcpAdd",
          "mcpAttach",
          "mcpRemove",
        ].includes(data?.command),
      "Expected a small regular request file.",
    );
    return data;
  } finally {
    unlinkSync(path);
    rmdirSync(dir);
  }
}

export function panelCommand(
  home: string,
  core: Core,
  command?: string,
  option?: string,
) {
  let requestId: string | null = null;
  try {
    if (command === "prepare") {
      mkdirSync(home, { recursive: true, mode: 0o700 });
      removeUnused(realpathSync(home));
      const dir = mkdtempSync(join(realpathSync(home), "panel-"));
      return {
        ok: true,
        result: { token: basename(dir), path: join(dir, "request.json") },
      };
    }
    const input = command === "send" ? request(home, option) : null;
    if (input) requestId = id(input.requestId);
    if (command === "schedules") return panelSchedules(home);
    const store = openPanelStore(home);
    try {
      if (command === "harnesses")
        return { ok: true, requestId, result: availableHarnesses(store, core) };
      if (command === "models")
        return {
          ok: true,
          requestId,
          result: {
            projectId: store.projectId,
            ...modelCatalog(store.root, store.projectRoot),
          },
        };
      if (command === "source") {
        const match = /^([a-f0-9]{64})-([0-9]+)$/.exec(option ?? "");
        requireState(match, "Select an imported file.");
        const file = showSnapshot(store, match[1]).manifest.files[
          Number(match[2])
        ];
        requireState(file, "Missing source file.");
        return {
          ok: true,
          requestId,
          result: {
            projectId: store.projectId,
            revision: match[1],
            path: file.path,
            content: readObject(store.root, file.digest).toString("utf8"),
          },
        };
      }
      if (command === "artifact")
        return { ok: true, requestId, result: panelArtifact(store, option) };
      if (command === "pages")
        return { ok: true, requestId, result: panelPages(store, option) };
      if (input)
        return { ok: true, requestId, result: mutate(store, core, input) };
      if (
        ![
          "projects",
          "improve",
          "revisions",
          "quality",
          "snapshot",
          "intake",
          "events",
          "blueprint",
        ].includes(command ?? "")
      )
        throw new CommandError("invalid", "Expected a panel command.");
      const base = snapshot(
        store,
        command === "snapshot" ? option : undefined,
        command === "blueprint"
          ? option === undefined
            ? null
            : id(option)
          : undefined,
        !["projects", "improve", "revisions"].includes(command!),
      );
      const edits =
        command === "intake" &&
        (base.repository?.uncommitted ?? base.repository?.activeChanges)?.length
          ? draftPreview(store)
          : undefined;
      const binary =
        command === "intake" &&
        [base.graph, edits?.draftGraph].some(
          (g) =>
            g &&
            "needsSessions" in g &&
            g.needsSessions &&
            g.required?.some((name) => g.workers?.[name]?.type === "codex"),
        )
          ? findCodex(store.root, store.projectRoot)
          : undefined;
      const evidence = command === "improve" ? review(store) : undefined;
      const result = {
        ...base,
        ...edits,
        ...(binary ? { sessionSupport: sessionSupport(binary) } : {}),
        remoteRunners: linkedRunners(store),
        remoteQueue: runnerQueue(store),
        factoryDraft: draftInfo(store),
        mcpServers: panelServers(store),
        changes: changesFor(store, evidence),
        scheduleCounts: scheduleCounts(store),
        ...(command === "events" && { eventRows: eventRows(store) }),
        ...(command === "blueprint" &&
          !option && {
            eventTriggers: eventTriggers(store).map(
              ({
                spec: { automation, label, trigger, generation },
                ...row
              }) => ({ ...row, automation, label, trigger, generation }),
            ),
          }),
        ...(command === "projects" && {
          directory: {
            ...panelProjects(store, option ? JSON.parse(option) : []),
            schedules: scheduleRows(store),
            destinations: destinations(store),
            herdrMachines: herdrMachines(),
          },
        }),
        ...(evidence && {
          improve: improvePage(store, evidence),
        }),
        ...(command === "revisions" && { history: revisionHistory(store) }),
        ...(command === "quality" && {
          quality: quality(store, option ? JSON.parse(option) : {}),
        }),
      };
      return { ok: true, requestId, result };
    } finally {
      store.close();
    }
  } catch (error) {
    const { ok, error: detail } = failure(error, requestId);
    return { ok, requestId, error: detail };
  }
}

export async function panelMcp(
  home: string,
  command?: string,
  option?: string,
) {
  if (command !== "send" || !/^panel-[a-zA-Z0-9]{6}$/.test(option ?? ""))
    return undefined;
  try {
    const peek = JSON.parse(
      readFileSync(join(realpathSync(home), option!, "request.json"), "utf8"),
    );
    if (!isMcpCommand(peek?.command)) return undefined;
  } catch {
    return undefined;
  }
  let input: Record<string, unknown>;
  try {
    input = request(home, option);
  } catch (error) {
    return failure(error, null);
  }
  let requestId: string | null = null;
  try {
    requestId = id(input.requestId);
  } catch (error) {
    return failure(error, null);
  }
  return mcpEnvelope(home, input, requestId);
}

async function mcpEnvelope(
  home: string,
  input: Record<string, unknown>,
  requestId: string | null,
) {
  try {
    const store = openPanelStore(home);
    try {
      return { ok: true, requestId, result: await mcpPanel(store, input) };
    } finally {
      store.close();
    }
  } catch (error) {
    return failure(error, requestId);
  }
}

function failure(error: unknown, requestId: string | null) {
  if (error instanceof FactoryError) {
    const { file, field, code, message } = error.diagnostic;
    return {
      ok: false,
      requestId,
      error: {
        code,
        message: file + "  " + field + "  " + message,
        diagnostic: error.diagnostic,
      },
    };
  }
  const detail =
    error instanceof CommandError
      ? { code: error.code, message: error.message }
      : error instanceof RevisionError
        ? { code: "conflict", message: error.message }
        : error instanceof SyntaxError
          ? { code: "invalid", message: "Invalid panel JSON." }
          : {
              code: "unavailable",
              message: "Check Herdr Core, project access and factory storage.",
            };
  return { ok: false, requestId, error: detail };
}
