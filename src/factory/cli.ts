import { CommandError } from "../contract.ts";
import { Store } from "../storage/store.ts";
import { FactoryError } from "./source.ts";
import { resolveFactory } from "./resolve.ts";
import { writeSchemas } from "./schemas.ts";
import {
  bindFactory,
  importFactory,
  showFactory,
  factoryStatus,
  RevisionError,
} from "./revisions.ts";

export function factoryCommand(root: string, args: string[]) {
  const [command, target, flag] = args;
  try {
    if (command === "validate" && target && args.length === 2) {
      const { revision, manifest } = resolveFactory(target);
      return { valid: true, revision, manifest };
    }
    if (command === "schemas" && target && args.length === 2)
      return writeSchemas(target);
    const input =
      command === "import" &&
      target &&
      (args.length === 2 || (args.length === 3 && flag === "--bind"))
        ? resolveFactory(target)
        : undefined;
    const store = new Store(root);
    try {
      if (input) return importFactory(store, input, flag === "--bind");
      if (command === "bind" && target && args.length === 2)
        return bindFactory(store, target);
      if (command === "status" && args.length === 1)
        return factoryStatus(store);
      if ((command === "show" || command === "graph") && args.length <= 2) {
        const result = showFactory(store, target);
        return command === "graph"
          ? { revision: result.revision, ...result.manifest.blueprint }
          : result;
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
      return { valid: false, diagnostics: [error.diagnostic] };
    }
    if (error instanceof RevisionError)
      throw new CommandError("conflict", error.message);
    throw error;
  }
}
