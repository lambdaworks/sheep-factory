import { reviewFactory } from "../activation/manual.ts";
import { CommandError } from "../contract.ts";
import { recoverSave } from "./save.ts";
import { recoverPublication } from "./publication.ts";
import { checkout, repositoryStatus } from "./repository.ts";
import { draftSummary } from "./editor.ts";
import { Store } from "../storage/store.ts";
import { FactoryError } from "./source.ts";
import { inspectFactory, compatibility } from "./resolve.ts";
import { skippedIssues } from "./portable.ts";
import { writeSchemas } from "./schemas.ts";
import {
  bindFactory,
  importFactory,
  showFactory,
  showSnapshot,
  factoryStatus,
  RevisionError,
} from "./revisions.ts";

export function factoryCommand(root: string, args: string[]) {
  const [command, target] = args;
  const repositories: Record<string, string> = Object.create(null);
  let flag;
  if (command === "validate" || command === "import" || command === "refresh") {
    for (let i = command === "refresh" ? 1 : 2; i < args.length; i++) {
      if (command === "import" && !flag && args[i] === "--bind") {
        flag = "--bind";
        continue;
      }
      const pair = args[i + 1] ?? "",
        at = pair.indexOf("=");
      if (
        args[i++] !== "--source" ||
        at <= 0 ||
        pair[at + 1] !== "/" ||
        Object.hasOwn(repositories, pair.slice(0, at))
      )
        throw new CommandError(
          "invalid",
          "Use --source [forge:]owner/repo=/absolute/git/directory once per Git source.",
        );
      repositories[pair.slice(0, at)] = pair.slice(at + 1);
    }
  }
  try {
    if (command === "validate" && target) {
      const { revision, manifest, source } = inspectFactory(target, {
        repositories,
      });
      const status = compatibility(manifest, source);
      if (!status.valid) process.exitCode = 1;
      return { ...status, revision, manifest };
    }
    if (command === "schemas" && target && args.length === 2)
      return writeSchemas(target);
    const store = new Store(root);
    try {
      if (command === "import" || command === "bind" || command === "refresh") {
        recoverPublication(store);
        recoverSave(store);
      }
      if (command === "refresh") {
        const bound = checkout(store);
        if (!bound || !Object.keys(repositories).length)
          throw new CommandError(
            "invalid",
            "Choose an active checkout and specify --source for each repository.",
          );
        const next = inspectFactory(bound.directory, { repositories });
        if (!("components" in next.manifest) || !next.manifest.components) {
          process.exitCode = 1;
          return {
            ...compatibility(next.manifest),
            issue: "No shared components resolved.",
          };
        }
        const {
          activeRevision: base,
          generation,
          revision,
        } = importFactory(store, next);
        return reviewFactory(store, {
          base,
          generation,
          mode: "revision",
          source: revision,
          token: null,
          edits: [],
        });
      }
      const input =
        command === "import" && target
          ? inspectFactory(target, { repositories })
          : undefined;
      if (input) {
        const status = compatibility(input.manifest, input.source);
        if (!status.valid || (flag === "--bind" && !status.executable)) {
          process.exitCode = 1;
          return status;
        }
        const result = importFactory(store, input, flag === "--bind");
        const warnings = skippedIssues(input.source);
        return warnings.length ? { ...result, warnings } : result;
      }
      if (command === "bind" && target && args.length === 2)
        return bindFactory(store, target);
      if (command === "status" && args.length === 1) {
        recoverSave(store);
        const status = factoryStatus(store);
        return {
          ...status,
          draft: draftSummary(store),
          repository: repositoryStatus(store, status.activeRevision),
        };
      }
      if ((command === "show" || command === "graph") && args.length <= 2) {
        if (command === "graph") {
          const result = showFactory(store, target);
          return { revision: result.revision, ...result.manifest.blueprint };
        }
        const result = showSnapshot(store, target);
        return { ...result, ...compatibility(result.manifest) };
      }
      throw new CommandError(
        "invalid",
        "Use factory validate DIR, schemas DIR, import DIR [--bind] [--source ID=PATH], refresh --source ID=PATH, bind DIGEST, status, show [DIGEST], graph [DIGEST] or mcp.",
      );
    } finally {
      store.close();
    }
  } catch (error) {
    if (error instanceof FactoryError) {
      process.exitCode = 1;
      return {
        valid:
          error.diagnostic.code === "unsupported" &&
          error.diagnostic.field !== "/schemaVersion" &&
          (command === "bind" || command === "graph"),
        executable: false,
        diagnostics: [error.diagnostic],
      };
    }
    if (error instanceof RevisionError)
      throw new CommandError("conflict", error.message);
    throw error;
  }
}
