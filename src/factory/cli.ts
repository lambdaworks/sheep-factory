import { CommandError } from "../contract.ts";
import { recoverSave } from "./save.ts";
import { recoverPublication } from "./publication.ts";
import { repositoryStatus } from "./repository.ts";
import { draftSummary } from "./editor.ts";
import { Store } from "../storage/store.ts";
import { FactoryError } from "./source.ts";
import { inspectFactory, compatibility } from "./resolve.ts";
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
  const [command, target, flag] = args;
  try {
    if (command === "validate" && target && args.length === 2) {
      const { revision, manifest } = inspectFactory(target);
      const status = compatibility(manifest);
      if (!status.valid) process.exitCode = 1;
      return { ...status, revision, manifest };
    }
    if (command === "schemas" && target && args.length === 2)
      return writeSchemas(target);
    const store = new Store(root);
    try {
      // Finish an interrupted Desktop save or starter publication before
      // reading files from the checkout or changing the binding.
      if (command === "import" || command === "bind") {
        recoverPublication(store);
        recoverSave(store);
      }
      const input =
        command === "import" &&
        target &&
        (args.length === 2 || (args.length === 3 && flag === "--bind"))
          ? inspectFactory(target)
          : undefined;
      if (input) {
        const status = compatibility(input.manifest);
        if (!status.valid || (flag === "--bind" && !status.executable)) {
          process.exitCode = 1;
          return status;
        }
        return importFactory(store, input, flag === "--bind");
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
        "Use factory validate DIR, schemas DIR, import DIR [--bind], bind DIGEST, status, show [DIGEST] or graph [DIGEST].",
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
