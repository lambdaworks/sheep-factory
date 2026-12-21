import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import { stringify } from "yaml";
import { transaction } from "../storage/database.ts";
import { CommandError } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { active, importFactory } from "./revisions.ts";
import { destination } from "./destination.ts";
import { resolveFactory } from "./resolve.ts";

const files = {
  "workers/foreman/worker.md": `---
workerRole: foreman
---
Scope the requested change. Select the relevant files and verification steps and route the result to independent review. Wait for the owner's decision.
`,
  "workers/builder/worker.md": `---
workerRole: implement
---
Keep the patch small and preserve unrelated behavior. Add tests where they help verify the requested change.
`,
  "stages/implement.md": `Implement the requested change and explain how to verify the result.
`,
  "workers/reviewer/worker.md": `---
workerRole: review
---
Check the change against the acceptance criteria and independent check results. Cite concrete evidence for each finding.
`,
  "scorers/delivery/scorer.md": `---
name: Delivery efficiency
scopeMode: task
model: herdr-checks-v1
samplingRate: 100
passingScore: 0.8
labels:
  - {value: clean, score: 1}
  - {value: needs-work, score: 0}
---
Mark clean only when the first attempt passes the available checks and has no blocking findings.
`,
};

export function createStarter(store: Store, input: Record<string, unknown>) {
  const {
    name,
    model,
    reasoning = "medium",
    maxAttempts,
    shadowThreshold,
  } = input;
  if (
    typeof reasoning !== "string" ||
    !["off", "minimal", "low", "medium", "high", "xhigh"].includes(reasoning)
  )
    throw new CommandError("invalid", "Choose a supported thinking level.");
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 120 ||
    /[\x00-\x1f]/.test(name)
  )
    throw new CommandError(
      "invalid",
      "Enter a factory name of up to 120 characters.",
    );
  if (
    typeof model !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(model)
  )
    throw new CommandError("invalid", "Enter a Codex model ID, such as gpt-5.");
  if (
    typeof maxAttempts !== "number" ||
    !Number.isSafeInteger(maxAttempts) ||
    maxAttempts < 1
  )
    throw new CommandError(
      "invalid",
      "Use a positive whole number of attempts.",
    );
  if (
    typeof shadowThreshold !== "number" ||
    !Number.isFinite(shadowThreshold) ||
    shadowThreshold < 0 ||
    shadowThreshold > 10
  )
    throw new CommandError("invalid", "Use a shadow threshold from 0 to 10.");
  const root = store.projectRoot;
  if (store.root === root || store.root.startsWith(root + sep))
    throw new CommandError(
      "conflict",
      "Keep factory storage outside the checkout.",
    );
  const config = {
    schemaVersion: "0.2.0",
    name: name.trim(),
    repositories: [{ owner: "local", name: basename(root) }],
    workerDefaults: {
      harness: {
        type: "codex",
        model,
        reasoningLevel: reasoning === "off" ? null : reasoning,
      },
    },
    "x-herdr": {
      version: 1,
      maxAttempts,
      checks: ["node-test"],
      shadowThreshold,
    },
    blueprint: {
      worker: "foreman",
      start: { to: "scope" },
      stages: {
        scope: {
          worker: "foreman",
          prompt:
            "Identify the affected paths and how to verify the expected result.",
          to: "implement",
        },
        implement: {
          worker: "builder",
          prompt: { file: "stages/implement.md" },
          outputs: "Patch and verification steps.",
          to: "review",
        },
        review: {
          worker: "reviewer",
          prompt:
            "Review the patch against the acceptance case and independent checks.",
          outputs: "Findings and supporting evidence.",
          gates: {
            disposition: {
              prompt: "Inspect the patch, checks and findings.",
              outputs: "Accept, request rework or discard.",
            },
          },
          to: [
            { stage: "implement", when: "The owner requests rework." },
            { stage: "end", when: "The owner accepts or discards the patch." },
          ],
        },
      },
    },
  };
  return transaction(store.db, () => {
    if (active(store).activeRevision)
      throw new CommandError(
        "stale",
        "This project already has an active factory. Refresh the panel.",
      );
    const target = Object.hasOwn(input, "destination")
      ? destination(store, input.destination).directory
      : null;
    const directory = mkdtempSync(join(store.root, "starter-"));
    try {
      for (const [file, body] of Object.entries({
        "factory.yaml": stringify(config),
        ...files,
      })) {
        const path = join(directory, file);
        mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
        writeFileSync(path, body, { flag: "wx", mode: 0o600 });
      }
      const { revision } = importFactory(
        store,
        resolveFactory(directory),
        false,
        target,
      );
      return { revision, directory };
    } catch (error) {
      rmSync(directory, { recursive: true, force: true });
      throw error;
    }
  });
}
