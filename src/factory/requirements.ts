import { rootFile, unsupported } from "./source.ts";
import type { Permissions, ResolvedFactory } from "./portable.ts";

type RunnerFile = {
  platform: {
    os?: "linux" | "macos" | "windows";
    arch?: "aarch64" | "x86_64";
    linux?: { dockerImage: string; registryCredentialSecretName?: string };
    mac?: { version: string };
  };
  setupCommands?: (string | null)[];
  instanceShape?: { vcpus: number; memoryGb: number };
  capabilities?: { computerUse?: boolean };
};

function runner(file: string, data: RunnerFile) {
  const { platform: p, instanceShape: size } = data;
  return {
    file,
    name: file
      .slice("runners/".length)
      .replace(/\.ya?ml$/, "")
      .replace(/^@/, ""),
    os: p.os ?? "linux",
    arch: p.arch,
    version: p.mac?.version,
    image: p.linux?.dockerImage,
    registry: !!p.linux?.registryCredentialSecretName,
    computerUse: data.capabilities?.computerUse ?? false,
    vcpus: size?.vcpus,
    memoryGb: size?.memoryGb,
    setupCount: data.setupCommands?.filter((c) => c != null).length ?? 0,
  };
}

function hooks(
  file: string,
  field: string,
  list: Permissions["hooks"],
  origin: "worker" | "defaults" | "factory",
) {
  return (list ?? []).map((hook, index) => {
    if (hook.format !== "cursor" || !hook.repository)
      unsupported(
        file,
        field + "/" + index,
        "Sheep Factory runs hooks in the cursor format from the attached repository. Set format: cursor and repository, or remove this hook.",
      );
    const path = hook.path.replace(/^(?:\.\/)+/, "").replace(/\/+$/, "");
    if (
      !path ||
      path
        .split("/")
        .some(
          (part) =>
            !part ||
            part === "." ||
            part === ".." ||
            !/^[-.\w @()]+$/.test(part),
        )
    )
      unsupported(
        file,
        field + "/" + index + "/path",
        "Use a simple project-relative hook directory.",
      );
    return {
      origin,
      format: hook.format,
      path,
      strict: hook.strict ?? false,
      onAsk: hook.onAsk ?? "deny",
      allowDeferred: hook.allowDeferred ?? false,
    };
  });
}

export function executionRequirements(tree: ResolvedFactory) {
  const runners = [...tree.documents.values()]
    .filter((d) => d.kind === "runner")
    .map((d) => runner(d.file, d.data as RunnerFile));
  const f = tree.factory,
    defaults = f.workerDefaults;
  const mandatory = hooks(rootFile, "/hooks", f.hooks, "factory");
  const workers = Object.fromEntries(
    [...tree.workers].map(([name, { data: w, file }]) => {
      const selected =
        w.hooks === undefined
          ? hooks(
              rootFile,
              f.agentDefaults
                ? "/agentDefaults/hooks"
                : "/workerDefaults/hooks",
              defaults.hooks,
              "defaults",
            )
          : hooks(file, "/hooks", w.hooks, "worker");
      return [
        name,
        {
          runner: w.runner ?? defaults.runner ?? undefined,
          inherited: w.runner == null,
          clearsHooks: w.hooks?.length === 0,
          hooks: [...selected, ...mandatory],
        },
      ] as const;
    }),
  );
  if (!runners.length && !Object.values(workers).some((w) => w.hooks.length))
    return;
  return {
    runners,
    workers,
    defaultRunner: defaults.runner ?? undefined,
    mandatory,
  };
}

export type Runner = ReturnType<typeof runner>;
export type Hook = ReturnType<typeof hooks>[number];
