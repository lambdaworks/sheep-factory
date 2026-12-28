import { fixtureCatalog } from "./catalog.ts";
import { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { install } from "../../src/panel/install.ts";
import { seed } from "../../src/delivery/demo.ts";

export function privateDesktop(t: TestContext) {
  const home = mkdtempSync("/private/tmp/hf-window-");
  const project = join(home, "reminders"),
    store = join(home, "store");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HERDR_APP_HOME: home,
    SHEEP_FACTORY_HOME: store,
    HC_SESSION: basename(home),
    XDG_CONFIG_HOME: home,
    XDG_DATA_HOME: home,
    XDG_CACHE_HOME: home,
    XDG_RUNTIME_DIR: home,
    XDG_STATE_HOME: home,
  };
  delete env.HC_SOCKET;
  delete env.HC_TERMINAL_ID;
  const cli = join(process.cwd(), "src/cli.ts");
  const call = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, [cli, ...args], {
        cwd: project,
        env,
        encoding: "utf8",
      }),
    );

  let stop = () => {};
  t.after(() => {
    try {
      stop();
    } finally {
      if (existsSync(join(home, "herdr-core", basename(home), "core.json")))
        execFileSync("herdr-core", ["server", "stop"], { env, timeout: 15000 });
      rmSync(home, { recursive: true, force: true });
    }
  });
  const { base } = seed(project);

  function prepare(records = project) {
    const { dest } = install(home);
    const path = join(dest, "main.js");
    const source = readFileSync(path, "utf8");
    const folder = `let cwd=${JSON.stringify(project)};
     export function switchFixture(){cwd=${JSON.stringify(records)}}
     function location(){return {key:cwd,cwd}}`;
    const testSource = source.replace(
      /function location\(\)\s*\{[^}]+\}/,
      folder,
    );
    assert.notEqual(source, testSource);
    writeFileSync(join(dest, "controller.js"), testSource);
    // Desktop may recreate the login environment. Keep the test store explicit.
    const binary = fixtureCatalog(home);
    const runner = join(home, "runner.mjs");
    writeFileSync(
      runner,
      `process.env.SHEEP_FACTORY_HOME=${JSON.stringify(store)};process.env.SHEEP_FACTORY_CODEX=${JSON.stringify(binary)};await import(${JSON.stringify(cli)});`,
    );
    writeFileSync(
      join(dest, "config.js"),
      "export const node=" +
        JSON.stringify(process.execPath) +
        ",cli=" +
        JSON.stringify(runner) +
        ",panes=" +
        JSON.stringify(resolve("src/panel/run-panes.ts")) +
        ";",
    );

    return path;
  }
  async function open(cleanup = () => {}, overlay = true) {
    const layout = join(home, "layouts");
    mkdirSync(layout, { recursive: true });
    const backdrop = join(home, "mods", "hf-test-backdrop");
    mkdirSync(backdrop);
    writeFileSync(
      join(backdrop, "mod.json"),
      JSON.stringify({ place: "none" }),
    );
    writeFileSync(
      join(backdrop, "main.js"),
      'import {View,div} from "gpui-kit"; export default class Backdrop extends View{ render(){return div().size_full().bg("#202329")} }',
    );
    writeFileSync(
      join(layout, "review-test.json"),
      JSON.stringify({
        id: "root",
        type: "block",
        content: { mod: "hf-test-backdrop" },
      }),
    );
    writeFileSync(
      join(home, "shared.json"),
      JSON.stringify({ "frame.welcomed": "skipped" }),
    );
    const app = spawn("herdr-app", [], { cwd: project, env, stdio: "ignore" });
    const socket = join(home, "herdr-app.sock");
    const remote = (...args: string[]) => {
      assert.ok(
        existsSync(socket) && app.exitCode === null && app.signalCode === null,
      );
      return execFileSync("herdr-app", args, {
        cwd: project,
        env,
        encoding: "utf8",
        timeout: 10000,
        stdio: "pipe",
      });
    };

    stop = () => {
      if (app.exitCode === null && app.signalCode === null) app.kill("SIGTERM");

      cleanup();
    };
    async function waitFor(file: string, timeout = 60000, wake?: () => void) {
      let nextWake = Date.now() + 500;
      const deadline = Date.now() + timeout;
      while (!existsSync(join(home, file))) {
        if (existsSync(join(home, "failure")))
          throw Error(readFileSync(join(home, "failure"), "utf8"));
        if (existsSync(join(home, "sheep-factory.error")))
          throw Error(
            readFileSync(join(home, "sheep-factory.error"), "utf8").slice(
              0,
              600,
            ),
          );
        if (
          app.exitCode !== null ||
          app.signalCode !== null ||
          Date.now() > deadline
        )
          throw Error(
            "Desktop did not reach " +
              file +
              " (exit " +
              app.exitCode +
              ", runs " +
              JSON.stringify(call("delivery", "list")) +
              ")",
          );
        if (wake && Date.now() >= nextWake) {
          wake();
          nextWake = Date.now() + 500;
        }
        await delay(wake ? 35 : 150);
      }
    }
    await waitFor("herdr-app.sock", 30000);
    const deadline = Date.now() + 30000;
    for (;;) {
      await delay(500);
      try {
        const layout = JSON.parse(remote("status")).layout;
        if (layout === "review-test") break;
        if (layout)
          remote(
            "do",
            "layout.switch",
            JSON.stringify({ name: "review-test" }),
          );
      } catch (error) {
        if (Date.now() >= deadline) throw error;
      }
      if (Date.now() >= deadline) throw Error("Desktop layout was not ready.");
    }
    const select = () =>
      remote("do", "mod.open", JSON.stringify({ name: "sheep-factory" }));
    if (overlay) select();

    return { remote, select, waitFor };
  }
  return { home, store, project, cli, env, call, base, prepare, open };
}
