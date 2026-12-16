import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { PlanningInput } from "../delivery/file-planner.ts";
import { labels, type Job } from "./jobs.ts";

export type Terminal = {
  address: string;
  labels: Record<string, string>;
  cwd: string;
  argv: string[];
  state: string;
  status?: { state: string } | string | null;
  reason?: string;
  exit_code?: number | null;
};

export interface Core {
  planFiles?(root: string, input: PlanningInput): unknown;
  codexCredential?(): "configured" | "missing" | "unknown";
  capabilities(): { version: string; commands: Record<string, boolean> };
  launch(job: Job): string;
  find(job: Job): Terminal[];
  wait(address: string): void;
  attach(address: string): void;
  cancel(address: string): void;
}

const commands = {
  run: [
    "--bg",
    "--no-parent",
    "--no-notify",
    "--outlive-parent",
    "--label",
    "--cwd",
  ],
  ls: ["--all", "--label"],
  get: ["--json"],
  wait: ["--timeout"],
  attach: ["--observe"],
  kill: ["--json"],
};

export function localAddress(address: string) {
  return typeof address === "string" && /^t[a-z0-9]+$/.test(address);
}

export function herdrCore(binary = "hc"): Core {
  function invoke(args: string[]) {
    return execFileSync(binary, args, {
      encoding: "utf8",
      timeout: 20000,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  }
  function json(command: string, ...args: string[]) {
    const data = JSON.parse(invoke([command, "--json", ...args]));
    if (!data || data.error) throw Error("Core command failed");
    return data;
  }
  return {
    planFiles(root, input) {
      const seconds = input.seconds + 10;
      const response = JSON.parse(
        execFileSync(
          binary,
          [
            "exec",
            "--json",
            "--stdin",
            "--timeout",
            String(seconds),
            "--cwd",
            root,
            "--",
            process.execPath,
            fileURLToPath(
              new URL("../delivery/file-planner.ts", import.meta.url),
            ),
          ],
          {
            encoding: "utf8",
            timeout: (seconds + 10) * 1000,
            input: JSON.stringify(input),
            stdio: ["pipe", "pipe", "pipe"],
          },
        ),
      );
      if (response.code !== 0 || response.timed_out || response.truncated)
        throw Error("File planner failed");
      return JSON.parse(
        Buffer.from(response.stdout, "base64").toString("utf8"),
      );
    },
    codexCredential() {
      // Check the worker environment. Only a status word crosses the Core API.
      try {
        const result = json(
          "exec",
          "--timeout",
          "5",
          "--cwd",
          "/",
          "--",
          process.execPath,
          "-e",
          'process.stdout.write(process.env.CODEX_API_KEY?.trim() ? "configured" : "missing")',
        );
        if (result.code !== 0 || result.timed_out || result.truncated)
          return "unknown";
        const state = Buffer.from(result.stdout, "base64").toString("utf8");
        return state === "configured" || state === "missing"
          ? state
          : "unknown";
      } catch {
        return "unknown";
      }
    },
    capabilities() {
      const version = invoke(["--version"]);
      const entries = Object.entries(commands).map(([command, flags]) => {
        const help = invoke([command, "--help"]);
        return [command, flags.every((flag) => help.includes(flag))];
      });
      return { version, commands: Object.fromEntries(entries) };
    },
    launch(job) {
      const tags = Object.entries(labels(job)).flatMap(([k, v]) => [
        "--label",
        k + "=" + v,
      ]);
      return json(
        "run",
        "--bg",
        "--no-parent",
        "--no-notify",
        "--outlive-parent",
        "--cwd",
        job.directory,
        ...tags,
        "--",
        ...job.argv,
      ).address;
    },
    find(job) {
      const list = json(
        "ls",
        "--all",
        "--label",
        "factory.execution=" + job.executionId,
      );
      if (!Array.isArray(list.terminals) || list.hidden_finished > 0)
        throw Error("Incomplete terminal listing");
      return list.terminals.map(({ address }: { address: string }) => {
        if (!localAddress(address)) return { address };
        const terminal = json("get", address);
        if (terminal.address !== address)
          throw Error("Terminal address changed");
        return terminal;
      });
    },
    wait(address) {
      json("wait", "--timeout", "5", address);
    },
    attach(address) {
      const result = spawnSync(binary, ["attach", "--observe", address], {
        stdio: "inherit",
      });
      if (result.status !== 0) throw Error("Could not open terminal");
    },
    cancel(address) {
      json("kill", address);
    },
  };
}
