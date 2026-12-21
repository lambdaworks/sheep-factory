import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function branchFixture(project: string) {
  const factory = join(project, ".factory"),
    config = join(factory, "factory.yaml");
  mkdirSync(join(factory, "workers/analyst"));
  writeFileSync(
    join(factory, "workers/analyst/worker.md"),
    "---\nworkerRole: custom\n---\nInvestigate retries.\n",
  );
  const yaml = readFileSync(config, "utf8").replace(
    "to: implement",
    `to: plan
    plan:
      worker: foreman
      prompt: Choose the next step.
      to:
        - stage: diagnose
          when: A retry can duplicate a reminder.
        - stage: implement
          when: The bug is reproducible.
    diagnose:
      worker: analyst
      inputs: Scoped files and retry case.
      outputs: Cause and reproduction.
      start: {to: trace}
      stages:
        trace:
          worker: analyst
          prompt: Trace the retry.
          to: isolate
        isolate:
          worker: analyst
          prompt: Find the cause.
          to: end
      to: implement
    summarize:
      worker: foreman
      prompt: Summarize the run.
      to: end`,
  );
  writeFileSync(config, yaml);
  return { factory, config, yaml };
}
