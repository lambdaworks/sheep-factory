import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { herdrBinary } from "../runtime/herdr-binary.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
export const marker = ".sheep-factory-owner";
export const signature = "sheep-factory v1\n";

export function desktopHome() {
  const configHome = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return resolve(process.env.HERDR_APP_HOME || join(configHome, "herdr-app"));
}

export function install(home: string, remove = false, runtimeRoot = root) {
  const mods = join(home, "mods"),
    dest = join(mods, "sheep-factory");
  const existing = lstatSync(dest, { throwIfNoEntry: false });
  if (
    existing &&
    (!existing.isDirectory() ||
      !lstatSync(join(dest, marker), { throwIfNoEntry: false })?.isFile() ||
      readFileSync(join(dest, marker), "utf8") !== signature)
  )
    throw Error("Refusing to replace an unmanaged mod at " + dest);
  if (remove && !existing) return { removed: false, dest };
  mkdirSync(mods, { recursive: true, mode: 0o700 });
  if (!lstatSync(mods).isDirectory())
    throw Error("Expected a local mods directory.");
  const stage = mkdtempSync(join(home, ".factory-stage-"));
  let previous: string | undefined;
  try {
    if (!remove) {
      for (const file of [
        "main.js",
        "ui.js",
        "bridge.js",
        "schedule-cache.js",
        "page-cache.js",
        "model.js",
        "check.js",
        "mod.json",
      ])
        copyFileSync(join(runtimeRoot, "mod", file), join(stage, file));
      for (const file of ["THIRD-PARTY-NOTICES", "LICENSE"]) {
        const source = join(runtimeRoot, file);
        if (existsSync(source)) copyFileSync(source, join(stage, file));
      }
      const icons = join(runtimeRoot, "mod", "icons");
      mkdirSync(join(stage, "icons"), { mode: 0o700 });
      for (const entry of readdirSync(icons, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith(".svg"))
          copyFileSync(
            join(icons, entry.name),
            join(stage, "icons", entry.name),
          );
      }
      const views = join(runtimeRoot, "mod", "views");
      mkdirSync(join(stage, "views"), { mode: 0o700 });
      for (const file of readdirSync(views, { withFileTypes: true })) {
        if (file.isFile() && file.name.endsWith(".js"))
          copyFileSync(join(views, file.name), join(stage, "views", file.name));
      }
      writeFileSync(join(stage, marker), signature);
      writeFileSync(
        join(stage, "config.js"),
        "export const node=" +
          JSON.stringify(process.execPath) +
          ",cli=" +
          JSON.stringify(join(runtimeRoot, "src/cli.ts")) +
          ";\n",
      );
      execFileSync(herdrBinary("herdr-app"), ["check", stage], {
        timeout: 60000,
        killSignal: "SIGKILL",
        env: { ...process.env, HERDR_APP_HOME: home },
      });
    }
    if (existing) {
      const backups = join(home, "backups");
      mkdirSync(backups, { recursive: true, mode: 0o700 });
      previous = join(mkdtempSync(join(backups, "factory-")), "sheep-factory");
      renameSync(dest, previous);
    }
    if (!remove) renameSync(stage, dest);
    return { dest, previous, removed: remove };
  } catch (error) {
    if (previous && existsSync(previous) && !existsSync(dest))
      renameSync(previous, dest);
    throw error;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
if (import.meta.main) {
  const action = process.argv[2];
  if (action !== "install" && action !== "uninstall")
    throw Error("Use install or uninstall.");
  console.log(JSON.stringify(install(desktopHome(), action === "uninstall")));
}
