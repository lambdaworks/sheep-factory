import { execFileSync } from "node:child_process";
import { labels } from "../../src/runtime/jobs.ts";
import type { Core, Terminal } from "../../src/runtime/core.ts";

// Run the actual offline worker and expose its terminal for failure injection.
export function localCore(env = process.env) {
  const terminals = new Map<string, Terminal>();
  const core: Core = {
    capabilities: () => ({ version: "fixture", commands: {} }),
    launch(job) {
      const address = "t" + (terminals.size + 1);
      const terminal: Terminal = {
        address,
        state: "finished",
        exit_code: 0,
        reason: "exited",
        cwd: job.directory,
        argv: job.argv,
        labels: labels(job),
      };
      terminals.set(job.executionId, terminal);
      try {
        execFileSync(process.execPath, job.argv.slice(1), {
          cwd: job.directory,
          // Allow the 30-second demo stage budget plus process startup.
          timeout: 45000,
          env,
        });
      } catch {
        terminal.exit_code = 1;
      }
      return address;
    },
    find(job) {
      const terminal = terminals.get(job.executionId);
      return terminal ? [terminal] : [];
    },
    attach() {},
    wait() {},
    cancel() {},
  };
  return { core, terminals };
}
