import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { desktopHome, install, requireNode } from "./install.ts";

export const runtimeFiles = [
  "src",
  "mod",
  "schemas",
  "examples",
  "vendor",
  "package.json",
  "package-lock.json",
  "HERDR.md",
  "THIRD-PARTY-NOTICES",
];
const metadataFile = "release.json";
const versionPattern = /^\d+\.\d+\.\d+(?:-[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)?$/;
export const releaseVersion = (value: string) =>
  value.length <= 64 && versionPattern.test(value);

function metadata(root: string) {
  const value = JSON.parse(readFileSync(join(root, metadataFile), "utf8"));
  if (
    typeof value?.version !== "string" ||
    !releaseVersion(value.version) ||
    typeof value.build !== "string" ||
    !/^[0-9a-f-]{36}$/.test(value.build)
  )
    throw Error("Invalid Sheep Factory release metadata.");
  return { version: value.version as string, build: value.build as string };
}

export function stageRuntime(source: string, versions: string) {
  const { version, build } = metadata(source);
  const runtime = join(versions, version);
  mkdirSync(versions, { recursive: true, mode: 0o700 });
  const stage = mkdtempSync(join(versions, ".install-"));
  try {
    if (!lstatSync(runtime, { throwIfNoEntry: false })) {
      for (const entry of [
        ...runtimeFiles,
        metadataFile,
        "node_modules",
        "LICENSE",
      ]) {
        const from = join(source, entry);
        if (entry === "LICENSE" && !lstatSync(from, { throwIfNoEntry: false }))
          continue;
        cpSync(from, join(stage, entry), {
          recursive: true,
          verbatimSymlinks: true,
        });
      }
      try {
        renameSync(stage, runtime);
      } catch (error) {
        if (!lstatSync(runtime, { throwIfNoEntry: false })?.isDirectory())
          throw error;
      }
    }
    if (!lstatSync(runtime).isDirectory() || metadata(runtime).build !== build)
      throw Error(
        "This version is already installed from a different artifact. Use a new release version.",
      );
    return runtime;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const action = process.argv[2];
  if (
    process.argv.length !== 3 ||
    !["install", "install-runner", "uninstall"].includes(action ?? "")
  )
    throw Error("Use install, install-runner or uninstall.");
  if (action === "uninstall") {
    console.log(JSON.stringify(install(desktopHome(), true)));
  } else {
    requireNode();
    if (action !== "install-runner" && process.platform !== "darwin")
      throw Error(
        "Use macOS for the Desktop mod, or install-runner on a Linux runner.",
      );
    if (!["darwin", "linux"].includes(process.platform))
      throw Error("Sheep Factory runners require macOS or Linux.");
    const dataHome =
      process.env.XDG_DATA_HOME || join(homedir(), ".local/share");
    if (!isAbsolute(dataHome)) throw Error("Use an absolute XDG_DATA_HOME.");
    const runtime = stageRuntime(
      fileURLToPath(new URL("../../", import.meta.url)),
      join(dataHome, "sheep-factory", "versions"),
    );
    const cli = join(runtime, "src/cli.ts");
    console.log(
      JSON.stringify(
        action !== "install-runner"
          ? {
              ...install(desktopHome(), false, runtime),
              cli,
            }
          : { cli },
      ),
    );
  }
}
