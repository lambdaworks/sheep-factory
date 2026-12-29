import { canonical } from "../factory/profile.ts";
import { fail, inheritHarness, type Worker } from "../factory/portable.ts";
import { invalid, unsupported } from "../factory/source.ts";

export type BuilderHarness = {
  type: import("../factory/harness.ts").HarnessType;
  model: string;
  reasoningLevel: string | null;
};
export type Configuration = { name: string; harness: BuilderHarness };
export type DeclaredConfiguration = {
  name: string;
  workers?: (Pick<Worker, "model" | "harness"> & { worker: string })[];
};

export function resolveConfigurations(
  file: string,
  declared: DeclaredConfiguration[],
  builder: { worker: string; harness: BuilderHarness },
): [Configuration, Configuration] {
  if (declared.length !== 2)
    unsupported(
      file,
      "/configurations",
      "Compare exactly two named configurations. This suite declares " +
        declared.length +
        ".",
    );
  const names = new Set<string>();
  const resolved = declared.map(({ name, workers = [] }, i): Configuration => {
    const at = "/configurations/" + i;
    if (!name.trim() || names.has(name.trim()))
      invalid(file, at + "/name", "Choose a unique configuration name.");
    names.add(name.trim());
    const other = workers.findIndex((w) => w.worker !== builder.worker);
    if (other >= 0)
      unsupported(
        file,
        at + "/workers/" + other + "/worker",
        "Only the builder's model or harness can vary. Keep " +
          workers[other]!.worker +
          " fixed.",
      );
    if (workers.length > 1)
      invalid(file, at + "/workers/1/worker", "Override the builder once.");
    const override = workers[0];
    if (!override && builder.harness.type !== "codex")
      unsupported(file, at, "Only the codex adapter is available.");
    if (!override) return { name, harness: builder.harness };
    const field =
      at + "/workers/0" + (override.harness ? "/harness/model" : "/model");
    const { harness: h } = inheritHarness(
      { harness: builder.harness },
      override,
    );
    if (h.model?.startsWith("router:"))
      fail({
        file,
        field,
        code: "unresolved",
        severity: "error",
        message:
          "Shared model routers must be resolved before a comparison. This adapter cannot fetch them.",
      });
    if (h.type !== "codex")
      unsupported(
        file,
        at + "/workers/0/harness/type",
        "Only the codex adapter is available.",
      );
    if (h.auth != null)
      unsupported(
        file,
        at + "/workers/0/harness/auth",
        "Explicit credential selection is unavailable.",
      );
    if (!h.model?.trim()) return invalid(file, field, "Name a model.");
    return {
      name,
      harness: {
        type: "codex",
        model: h.model,
        reasoningLevel: h.reasoningLevel || null,
      },
    };
  });
  const [first, second] = resolved as [Configuration, Configuration];
  if (canonical(first.harness) === canonical(second.harness))
    invalid(
      file,
      "/configurations",
      "Choose two different builder models or harness settings.",
    );
  return [first, second];
}

export function expectation(suite: {
  config: {
    repetitions: number;
    maxTrials: number;
    timeoutMs: number;
    costCeilingUsd: number;
  };
  tasks: unknown[];
}) {
  const { repetitions, maxTrials, timeoutMs, costCeilingUsd } = suite.config;
  return {
    tasks: suite.tasks.length,
    repetitions,
    expectedTrials: suite.tasks.length * 2 * repetitions,
    maxTrials,
    timeoutMs,
    costCeilingUsd,
    expectedCostUsd: 0,
  };
}
