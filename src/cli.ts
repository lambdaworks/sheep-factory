import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { enableCompileCache } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { CommandError } from "./contract.ts";

function compileCache(root: string) {
  try {
    const dir = join(root, "compile-cache");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    enableCompileCache(dir);
  } catch {}
}

const [action, name, option, ...extra] = process.argv.slice(2);
const jsonMode = action === "json" || !action;
const bridgeMode =
  action === "remote" && ["serve", "serve-machine"].includes(name ?? "");
async function main() {
  if (process.env.SHEEP_FACTORY_WORKER === "1")
    throw new CommandError("forbidden", "Workers cannot issue owner commands.");
  if (action === "restore" && name && option && !extra.length) {
    const { restore } = await import("./storage/database.ts");
    return restore(name, option);
  }
  const root =
    process.env.SHEEP_FACTORY_HOME ||
    join(homedir(), ".local/state/sheep-factory/fixtures");
  if (action === "panel" && name === "spaces" && option && !extra.length) {
    const { spaceActivity } = await import("./panel/spaces.ts");
    return { ok: true, result: spaceActivity(root, JSON.parse(option)) };
  }
  compileCache(root);
  const { herdrCore } = await import("./runtime/core.ts");
  const core = herdrCore();
  if (action === "capabilities" && !name) return core.capabilities();
  if (action === "improve" && name === "examples" && !option) {
    const { examples } = await import("./improve/replay.ts");
    return examples();
  }
  if (action === "benchmark") {
    const { benchmarkCommand } = await import("./benchmark/cli.ts");
    return benchmarkCommand(root, process.argv.slice(3));
  }
  if (action === "panel") {
    if (name === "schedules") {
      const { panelSchedules } = await import("./panel/checkout.ts");
      return panelSchedules(root);
    }
    const { panelCommand, panelMcp } = await import("./panel/bridge.ts");
    return (
      (await panelMcp(root, name, option)) ??
      panelCommand(root, core, name, option)
    );
  }
  if (action === "delivery") {
    const { deliveryCommand } = await import("./delivery/cli.ts");
    const result = deliveryCommand(root, core, process.argv.slice(3));
    if (
      "state" in result &&
      (result.state === "failed" || result.state === "inspection")
    )
      process.exitCode = 1;
    return result;
  }
  if (action === "factory" && name === "mcp") {
    const { mcpCommand } = await import("./mcp/cli.ts");
    return mcpCommand(root, process.argv.slice(4));
  }
  if (action === "factory") {
    const { factoryCommand } = await import("./factory/cli.ts");
    return factoryCommand(root, process.argv.slice(3));
  }
  if (action === "remote" && name === "serve-machine" && !option) {
    const { serveMachine } = await import("./machine/remote.ts");
    return serveMachine(root, core);
  }
  const { Store } = await import("./storage/store.ts");
  const { backup, cleanup } = await import("./storage/database.ts");
  const store = new Store(root);
  try {
    if (action === "remote") {
      if (name === "queue" || name === "tick" || name === "queued") {
        const { queueRunner, refreshRunners, runnerQueue } = await import(
          "./machine/runner-queue.ts"
        );
        if (name === "queued" && !option) return runnerQueue(store);
        if (name === "tick" && !option) return refreshRunners(store, core);
        if (name === "queue" && !option)
          return queueRunner(store, core, JSON.parse(readFileSync(0, "utf8")));
      }
      const { remote } = await import("./machine/remote.ts");
      return remote(store, core, process.argv.slice(3));
    }
    if (action === "event") {
      const { eventCommand } = await import("./machine/events.ts");
      return await eventCommand(store, core, process.argv.slice(3));
    }
    if (action === "webhook") {
      const { webhookCommand } = await import("./machine/webhooks.ts");
      return await webhookCommand(store, core, process.argv.slice(3));
    }
    if (action === "schedule") {
      const { scheduleCommand } = await import("./machine/schedules.ts");
      return await scheduleCommand(store, core, process.argv.slice(3));
    }
    if (action === "projects") {
      const { projects, manage } = await import("./projects/registry.ts");
      if ((!name || name === "list") && !option) return projects(store);
      if (name && option && !extra.length) return manage(store, name, option);
      throw new CommandError("invalid", "Check the project command arguments.");
    }
    if (action === "improve") {
      if (name === "experiment") {
        const { experiment } = await import("./improve/generate.ts");
        return await experiment(store, process.argv.slice(4));
      }
      if (name === "suggestions") {
        const { suggestions } = await import("./improve/generate.ts");
        return suggestions(store);
      }
      const { improveCommand } = await import("./improve/cli.ts");
      return improveCommand(store, process.argv.slice(3));
    }
    if (action === "quality") {
      const { qualityCommand } = await import("./quality/report.ts");
      return qualityCommand(store, process.argv.slice(3));
    }
    const { envelope, execute } = await import("./commands.ts");
    if (jsonMode && !name) {
      let input: unknown;
      try {
        input = JSON.parse(readFileSync(0, "utf8"));
      } catch {
        throw new CommandError("invalid", "Invalid JSON");
      }
      const result = envelope(store, core, input, (runId, coordinatorId) => {
        const worker = spawn(
          process.execPath,
          [
            fileURLToPath(new URL("./runtime/coordinator.ts", import.meta.url)),
            runId,
            coordinatorId,
          ],
          {
            stdio: "ignore",
            detached: true,
            env: { ...process.env, SHEEP_FACTORY_HOME: store.root },
          },
        );
        worker.on("error", () =>
          console.error("Coordinator unavailable. Reconcile the recorded run."),
        );
        worker.unref();
      });
      if (!result.ok) process.exitCode = 1;
      return result;
    }
    if (action === "list" && !name) return store.list();
    if (action === "show" && name && !option) return store.show(name);
    if (action === "validate" && name && !option) return store.validate(name);
    if (action === "history" && name && !option) return store.history(name);
    if (action === "backup" && name && !option)
      return backup(store.db, store.root, name);
    if (action === "rebuild" && !name) return store.rebuild();
    if (action === "cleanup" && (!name || name === "--apply") && !option)
      return cleanup(store.db, store.root, name === "--apply");
    if (
      !name ||
      extra.length ||
      (option && (action !== "start" || option !== "--lose-reply")) ||
      (action !== "start" &&
        action !== "recover" &&
        action !== "wait" &&
        action !== "attach" &&
        action !== "cancel")
    ) {
      throw new CommandError(
        "invalid",
        "Expected json, list, show, validate, history, start, recover, wait, attach, cancel, backup, restore, cleanup or rebuild",
      );
    }
    const result = execute(store, core, {
      requestId: randomUUID(),
      runId: name,
      command:
        action === "start"
          ? "create"
          : action === "cancel"
            ? "cancel"
            : "reconcile",
      action: action === "start" ? "recover" : action,
      loseReply: option === "--lose-reply",
    });
    if (result.state === "failed" || result.state === "needs_inspection")
      process.exitCode = 1;
    return { requestId: name, ...result };
  } finally {
    store.close();
  }
}

function print(value: unknown) {
  console.log(
    JSON.stringify(value, null, process.stdout.isTTY && !jsonMode ? 2 : 0),
  );
}
try {
  print(await main());
} catch (error) {
  const detail =
    error instanceof CommandError
      ? { code: error.code, message: error.message }
      : {
          code: "unavailable",
          message:
            "Operation failed. Check the database version, paths and evidence integrity.",
        };
  if (jsonMode || bridgeMode)
    print({ ok: false, requestId: null, error: detail });
  else console.error(JSON.stringify({ error: detail }));
  if (action === "webhook" && name === "receive") {
    const { receiveStatus } = await import("./machine/webhooks.ts");
    process.exitCode = receiveStatus(error);
  } else process.exitCode = 1;
}
