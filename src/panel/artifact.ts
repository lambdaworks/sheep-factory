import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";
import { hash } from "../digest.ts";
import { artifactSource, currentArtifacts } from "../delivery/artifacts.ts";
import { requireState } from "../delivery/git.ts";
import { drawPreview } from "../delivery/preview.ts";
import { load } from "../delivery/records.ts";
import type { Store } from "../storage/store.ts";
import { owned } from "./install.ts";

const folder = "data/sheep-factory-previews";
const keep = 60;

function store(home: string, svg: string) {
  const directory = join(home, folder);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  requireState(
    lstatSync(directory).isDirectory(),
    "The preview folder is unavailable.",
  );
  const name = hash(svg) + ".svg";
  if (!existsSync(join(directory, name))) {
    const files = readdirSync(directory)
      .filter((file) => /^[a-f0-9]{64}\.svg$/.test(file))
      .map((file) => ({ file, at: lstatSync(join(directory, file)).mtimeMs }))
      .sort((a, b) => b.at - a.at);
    for (const { file } of files.slice(keep - 1))
      rmSync(join(directory, file), { force: true });
  }
  writeFileSync(join(directory, name), svg, { mode: 0o600 });
  return folder + "/" + name;
}

function saveCopy(target: string, name: string, content: string, type: string) {
  requireState(
    isAbsolute(target) && lstatSync(target).isDirectory(),
    "Choose a folder.",
  );
  const base =
    name
      .replace(/\.svg$/i, "")
      .replace(/[^\p{L}\p{N} _-]+/gu, "-")
      .replace(/^[-\s]+|[-\s]+$/g, "")
      .slice(0, 80) || "artifact";
  for (let copy = 1; copy <= 100; copy++) {
    const file = base + (copy > 1 ? " " + copy : "") + "." + type;
    try {
      writeFileSync(join(target, file), content, { flag: "wx" });
      return file;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw Error("Choose another folder.");
}

export function panelArtifact(factory: Store, option?: string) {
  const { runId, id, dark, home, target } = JSON.parse(option ?? "{}");
  const run = load(factory, runId);
  const item = currentArtifacts(run).find((entry) => entry.id === id);
  requireState(item, "This artifact is no longer available.");
  const { source, digest } = artifactSource(factory, run, item);
  const preview = drawPreview(item.type, source, dark !== false);
  const drawn = "svg" in preview ? preview : undefined;
  const reply = { projectId: factory.projectId, runId, id, digest };
  if (typeof target === "string")
    return {
      ...reply,
      saved: saveCopy(
        target,
        item.name,
        drawn?.svg ?? source,
        drawn ? "svg" : item.type === "svg" ? "svg.txt" : "mmd",
      ),
    };
  requireState(
    typeof home === "string" && isAbsolute(home),
    "The Desktop folder is unavailable.",
  );
  requireState(
    owned(join(home, "mods/sheep-factory")),
    "Install the Sheep Factory panel first.",
  );
  return {
    ...reply,
    source,
    ...(drawn
      ? {
          path: store(home, drawn.svg),
          width: drawn.width,
          height: drawn.height,
        }
      : preview),
  };
}
