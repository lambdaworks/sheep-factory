import { cpSync, constants, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isolated, scratch } from "./isolation.ts";
import type { Artifact } from "./protocol.ts";

export type Preview =
  { svg: string; width: number; height: number } | { reason: string };

const packages = ["beautiful-mermaid", "elkjs", "entities"];

function library(name: string) {
  const entry = fileURLToPath(import.meta.resolve(name));
  const folder = join("node_modules", name) + sep;
  return entry.slice(0, entry.lastIndexOf(folder) + folder.length - 1);
}

export function drawPreview(
  type: Artifact["type"],
  source: string,
  dark = true,
): Preview {
  const dir = scratch();
  try {
    writeFileSync(join(dir, "source"), source, { mode: 0o600 });
    writeFileSync(join(dir, "package.json"), '{"type":"module"}');
    cpSync(
      fileURLToPath(new URL("./render.ts", import.meta.url)),
      join(dir, "render.ts"),
    );
    if (type === "mermaid")
      for (const name of packages) {
        const target = join(dir, "node_modules", name);
        mkdirSync(dirname(target), { recursive: true });
        cpSync(library(name), target, {
          recursive: true,
          mode: constants.COPYFILE_FICLONE,
          filter: (path) => !path.endsWith(".map") && !path.endsWith(".d.ts"),
        });
      }
    const result = isolated(
      dir,
      ["render.ts", type, dark ? "dark" : "light"],
      "",
      undefined,
      10000,
    );
    if (result.status === 0) return JSON.parse(result.stdout) as Preview;
    return {
      reason:
        (result.error as NodeJS.ErrnoException | undefined)?.code ===
        "ETIMEDOUT"
          ? "Drawing this preview took too long."
          : "The preview could not be drawn.",
    };
  } catch {
    return { reason: "Previews are unavailable on this machine." };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
