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
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { herdrBinary } from "../runtime/herdr-binary.ts";
import {
  companions,
  legacyLayout,
  planLayout,
  stageLayout,
  rollbackLayout,
  signature,
} from "./layout.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
export const marker = ".sheep-factory-owner";
export { signature };

export function desktopHome() {
  const configHome = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return resolve(process.env.HERDR_APP_HOME || join(configHome, "herdr-app"));
}

export function requireNode(
  runtimeRoot = root,
  current = process.versions.node,
) {
  const { engines } = JSON.parse(
    readFileSync(join(runtimeRoot, "package.json"), "utf8"),
  );
  const minimum = engines.node.slice(2);
  if (current.localeCompare(minimum, "en", { numeric: true }) < 0)
    throw Error(
      `Sheep Factory needs Node ${minimum} or newer. This is Node ${current}. Switch versions and run the installer again.`,
    );
}

export function owned(dest: string) {
  const existing = lstatSync(dest, { throwIfNoEntry: false });
  if (!existing) return false;
  if (
    !existing.isDirectory() ||
    !lstatSync(join(dest, marker), { throwIfNoEntry: false })?.isFile() ||
    readFileSync(join(dest, marker), "utf8") !== signature
  )
    throw Error("Refusing to replace an unmanaged mod at " + dest);
  return true;
}

export function install(home: string, remove = false, runtimeRoot = root) {
  if (!remove) requireNode(runtimeRoot);
  const panel = "mods/sheep-factory";
  const dest = join(home, panel);
  const existing = owned(dest);
  if (remove && !existing) return { removed: false, dest, previous: undefined };
  const plan = planLayout(home, existing, remove);
  const files = [panel];
  if (plan.target || plan.previous || plan.legacy) {
    for (const file of companions) {
      owned(join(home, file));
      files.push(file);
    }
  }
  const mods = join(home, "mods");
  mkdirSync(mods, { recursive: true, mode: 0o700 });
  if (!lstatSync(mods).isDirectory())
    throw Error("Expected a local mods directory.");
  const temp = mkdtempSync(join(home, ".factory-stage-"));
  const stage = join(temp, panel);
  const moved: string[] = [],
    placed: string[] = [];
  let backup: string | undefined;
  function savePath(file: string) {
    const backups = join(home, "backups");
    mkdirSync(backups, { recursive: true, mode: 0o700 });
    backup ??= mkdtempSync(join(backups, "factory-"));
    const path = join(backup, file);
    mkdirSync(dirname(path), { recursive: true });
    return path;
  }
  const changed = new Map<string, string>();
  function applyEdits() {
    for (const { file, source, result } of plan.edits) {
      const path = join(home, file);
      if (readFileSync(path, "utf8") !== source)
        throw Error(
          "Layout changed during installation. Retry with the latest changes.",
        );
      copyFileSync(path, savePath(file));
      const replacement = join(temp, "layout.json");
      writeFileSync(replacement, result, { mode: lstatSync(path).mode });
      renameSync(replacement, path);
      changed.set(file, result);
    }
  }
  try {
    if (!remove) {
      mkdirSync(stage, { recursive: true, mode: 0o700 });
      for (const file of [
        "main.js",
        "ui.js",
        "bridge.js",
        "schedule-cache.js",
        "page-cache.js",
        "model.js",
        "space-model.js",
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
          ",panes=" +
          JSON.stringify(join(runtimeRoot, "src/panel/run-panes.ts")) +
          ";\n",
      );
      function check(path: string) {
        execFileSync(herdrBinary("herdr-app"), ["check", path], {
          timeout: 60000,
          killSignal: "SIGKILL",
          env: { ...process.env, HERDR_APP_HOME: home },
        });
      }
      check(stage);
      if (plan.target) {
        stageLayout(home, temp, runtimeRoot, plan.target, check);
        for (const file of companions)
          writeFileSync(join(temp, file, marker), signature);
      }
    }
    if (remove) applyEdits();
    for (const file of files.toReversed()) {
      if (!existsSync(join(home, file))) continue;
      renameSync(join(home, file), savePath(file));
      moved.push(file);
    }
    if (!remove) {
      for (const file of files) {
        if (file !== panel && !plan.target) continue;
        renameSync(join(temp, file), join(home, file));
        placed.push(file);
      }
      applyEdits();
    }
    if (
      plan.retire &&
      readFileSync(join(home, legacyLayout), "utf8") !== plan.retire
    )
      throw Error("The old Sheep Factory layout changed during installation.");
    if (plan.switchTo) {
      execFileSync(
        herdrBinary("herdr-app"),
        ["do", "layout.switch", JSON.stringify({ name: plan.switchTo })],
        {
          env: { ...process.env, HERDR_APP_HOME: home },
          timeout: 10000,
        },
      );
    }
    if (plan.retire)
      renameSync(join(home, legacyLayout), savePath(legacyLayout));
    return {
      dest,
      previous: existing && backup ? join(backup, panel) : undefined,
      removed: remove,
      ...(!remove && {
        layout: plan.target?.name ?? null,
        ...(!plan.target && {
          notice:
            "Panel installed. This layout does not support Spaces integration.",
        }),
      }),
    };
  } catch (error) {
    for (const file of placed.reverse())
      renameSync(join(home, file), join(temp, file));
    if (backup) {
      for (const file of moved.reverse())
        renameSync(join(backup, file), join(home, file));
      const conflicts = [];
      for (const [file, result] of Array.from(changed).reverse())
        if (!rollbackLayout(join(home, file), join(backup, file), result))
          conflicts.push(file);
      if (conflicts.length)
        throw Error(
          "Kept concurrent edits to " +
            conflicts.join(", ") +
            ". Original files are in " +
            backup +
            ".",
          { cause: error },
        );
    }
    throw error;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
if (import.meta.main) {
  const action = process.argv[2];
  if (!["install", "uninstall"].includes(action ?? ""))
    throw Error("Use install or uninstall.");
  console.log(JSON.stringify(install(desktopHome(), action === "uninstall")));
}
