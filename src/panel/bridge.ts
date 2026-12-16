import {
  configure,
  history as scheduleHistory,
  schedules,
} from "../machine/schedules.ts";
import { destinations } from "../machine/remote.ts";
import { suggestions } from "../improve/generate.ts";
import { projects, manage } from "../machine/projects.ts";
import { createStarter } from "../factory/starter.ts";
import { review } from "../activation/service.ts";
import { cancelBenchmark } from "../benchmark/project.ts";
import { draft, replay, reject } from "../improve/project.ts";
import { examples, illustration } from "../improve/replay.ts";
import { quality } from "../quality/report.ts";
import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  readFileSync,
  unlinkSync,
  rmdirSync,
  lstatSync,
} from "node:fs";
import { basename, join } from "node:path";
import { CommandError, id, Store } from "../store.ts";
import { hash, projectRoot } from "../jobs.ts";
import { transaction } from "../database.ts";
import { type Core } from "../core.ts";
import { envelope } from "../commands.ts";
import { canonical } from "../factory/profile.ts";
import { readObject } from "../artifacts.ts";
import { FactoryError } from "../factory/source.ts";
import { resolveFactory } from "../factory/resolve.ts";
import {
  active,
  bindFactory,
  RevisionError,
  showFactory,
  importFactory,
} from "../factory/revisions.ts";
import { create } from "../delivery/engine.ts";
import { git, requireState } from "../delivery/git.ts";
import { requireCodex } from "../delivery/codex.ts";
import { demoTask } from "../delivery/demo.ts";
import { load, save } from "../delivery/records.ts";
import { type Task } from "../delivery/protocol.ts";
import { register, wake } from "./coordinator.ts";
import { snapshot, isDemo } from "./snapshot.ts";

const fields = {
  cancelBenchmark: ["experiment"],
  draft: ["pattern", "protocol"],
  compare: ["proposal"],
  reject: ["proposal", "reason"],
  schedule: ["key", "operation", "spec", "revision", "generation"],
  counts: ["value"],
  rebind: ["value"],
  createFactory: ["name", "model", "maxAttempts", "shadowThreshold"],
  import: ["directory"],
  bind: ["revision"],
  start: [
    "revision",
    "base",
    "runId",
    "expectedVersion",
    "taskType",
    "task",
    "adapter",
  ],
  cancel: ["runId", "expectedVersion"],
  resume: ["runId", "expectedVersion"],
};
export function mutate(
  store: Store,
  core: Core,
  data: Record<string, unknown>,
  dispatch = true,
) {
  const requestId = id(data.requestId);
  if (data.version !== 1)
    throw new CommandError("unsupported", "Use panel protocol version 1.");
  if (data.projectId !== store.projectId)
    throw new CommandError(
      "forbidden",
      "Project changed. Reopen the original checkout.",
    );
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
  if (data.command === "decide") {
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
  const allowed = [
    "version",
    "requestId",
    "projectId",
    "command",
    ...fields[command],
  ];
  if (
    allowed.length !== Object.keys(data).length ||
    !allowed.every((key) => Object.hasOwn(data, key))
  )
    throw new CommandError("invalid", "Unexpected panel request fields.");
  const digest = hash(canonical({ panel: data }));
  const result = transaction(store.db, () => {
    const prior = store.db
      .prepare(
        "SELECT payload_hash,response FROM receipts WHERE project_id=? AND request_id=?",
      )
      .get(store.projectId, requestId);
    if (prior) {
      requireState(
        prior.payload_hash === digest,
        "Request ID already used for another action.",
      );
      return JSON.parse(String(prior.response));
    }
    let result;
    if (command === "schedule") {
      const binding = active(store);
      requireState(
        binding.activeRevision === data.revision &&
          binding.generation === data.generation,
        "Refresh the factory revision.",
      );
      result = configure(store, id(data.key), id(data.operation), data.spec);
    } else if (command === "counts" || command === "rebind")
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
      const { revision } = importFactory(store, resolveFactory(data.directory));
      result = { revision };
    } else if (command === "bind") {
      result = bindFactory(store, id(data.revision));
    } else {
      const runId = id(data.runId);
      let r;
      if (command === "start") {
        const { taskType, adapter, base, revision } = data;
        requireState(
          data.expectedVersion === 0 &&
            typeof taskType === "string" &&
            taskType.trim() &&
            taskType.length <= 64,
          "Enter a task type.",
        );
        if (
          typeof base !== "string" ||
          typeof revision !== "string" ||
          active(store).activeRevision !== revision ||
          git(projectRoot(), "rev-parse", "HEAD") !== base
        )
          throw new CommandError(
            "stale",
            "Base commit or revision changed. Review the current settings.",
          );
        const task = data.task as Task;
        requireState(
          Array.isArray(task?.files) &&
            task.files.some(
              (path) =>
                typeof path === "string" && /\.test\.[cm]?js$/.test(path),
            ),
          "Include a new regression file such as retry.test.mjs.",
        );
        if (adapter === "demo") {
          requireState(
            isDemo(projectRoot()) && canonical(task) === canonical(demoTask),
            "Use the original reminders fixture and example task for demo mode.",
          );
        } else requireState(adapter === "codex", "Choose demo or Codex.");
        requireState(
          Object.values(core.capabilities().commands).every(Boolean),
          "Herdr Core capabilities unavailable.",
        );
        r = create(
          store,
          runId,
          task,
          adapter === "codex" ? requireCodex(store, core) : undefined,
          { base, revision, taskType },
        );
      } else {
        r = load(store, runId);
        if (data.expectedVersion !== r.version)
          throw new CommandError(
            "stale",
            "Run advanced. Review its current stage and try again.",
          );
        requireState(
          r.work.startsWith(store.root + "/delivery-") &&
            r.root === projectRoot(),
          "Use the original delivery store.",
        );
        if (command === "cancel") {
          requireState(
            ["inspection", "running"].includes(r.state),
            "Only an active delivery can be canceled.",
          );
          r.state = r.job ? "canceling" : "canceled";
          r.reason = r.job
            ? "Waiting for confirmed terminal exit."
            : "No live execution.";
          save(store, r, r.state);
        } else {
          requireState(
            ["running", "canceling", "accepting"].includes(r.state) ||
              r.state === "inspection",
            "This delivery cannot resume.",
          );
          if (r.state === "inspection") {
            r.state = "running";
            delete r.reason;
            save(store, r, "reconciling");
          }
        }
      }
      register(store, runId);
      result = { runId, state: r.state, version: r.version };
    }
    store.db
      .prepare("INSERT INTO receipts VALUES(?,?,?,?)")
      .run(store.projectId, requestId, digest, JSON.stringify(result));
    return result;
  });
  if (dispatch && result.runId) wake(store, result.runId);
  return result;
}

// Desktop exec has argv but no stdin. Only an opaque, one-use directory
// name appears in the process list. The direct CLI accepts the same JSON on stdin.
function request(home: string, token?: string) {
  if (!token) return JSON.parse(readFileSync(0, "utf8"));
  requireState(/^panel-[a-zA-Z0-9]{6}$/.test(token), "Invalid request token.");
  const dir = join(realpathSync(home), token),
    path = join(dir, "request.json");
  requireState(lstatSync(dir).isDirectory(), "Invalid request directory.");
  try {
    const stat = lstatSync(path);
    requireState(
      stat.isFile() && stat.nlink === 1 && stat.size <= 96 * 1024,
      "Expected a small regular request file.",
    );
    return JSON.parse(readFileSync(path, "utf8"));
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
      const dir = mkdtempSync(join(realpathSync(home), "panel-"));
      return {
        ok: true,
        result: { token: basename(dir), path: join(dir, "request.json") },
      };
    }
    const input = command === "send" ? request(home, option) : null;
    if (input) requestId = id(input.requestId);
    const root = projectRoot();
    try {
      if (git(root, "rev-parse", "--show-toplevel") !== root) throw Error();
      git(root, "rev-parse", "HEAD");
    } catch {
      throw new CommandError(
        "invalid",
        "Open a local Git checkout with a commit.",
      );
    }
    const store = new Store(home);
    try {
      if (command === "source") {
        const match = /^([a-f0-9]{64})-([0-9]+)$/.exec(option ?? "");
        requireState(match, "Select an imported file.");
        const file = showFactory(store, match[1]).manifest.files[
          Number(match[2])
        ];
        requireState(file, "Missing source file.");
        return {
          ok: true,
          requestId,
          result: {
            projectId: store.projectId,
            path: file.path,
            content: readObject(store.root, file.digest).toString("utf8"),
          },
        };
      }
      const result =
        command === "projects"
          ? {
              ...snapshot(store, undefined, undefined, false),
              directory: {
                ...projects(store),
                schedules: schedules(store).map((r) => ({
                  ...r,
                  recent: scheduleHistory(store, r.id).slice(0, 5),
                })),
                destinations: destinations(store),
              },
            }
          : command === "improve"
            ? {
                ...snapshot(store, undefined, undefined, false),
                improve: {
                  ...review(store),
                  instructions: suggestions(store),
                  examples: examples(),
                  illustration,
                },
              }
            : command === "quality"
              ? {
                  ...snapshot(store),
                  quality: quality(store, option ? JSON.parse(option) : {}),
                }
              : command === "snapshot"
                ? snapshot(store, option)
                : command === "blueprint"
                  ? snapshot(store, undefined, id(option))
                  : input
                    ? mutate(store, core, input)
                    : null;
      if (!result)
        throw new CommandError("invalid", "Expected a panel command.");
      return { ok: true, requestId, result };
    } finally {
      store.close();
    }
  } catch (error) {
    if (error instanceof FactoryError) {
      const { file, field, code, message } = error.diagnostic;
      return {
        ok: false,
        requestId,
        error: { code, message: file + "  " + field + "  " + message },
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
                message:
                  "Check Herdr Core, project access and factory storage.",
              };
    return { ok: false, requestId, error: detail };
  }
}
