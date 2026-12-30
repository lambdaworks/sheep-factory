import { execFileSync } from "node:child_process";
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
import { pngSize, screenshot } from "../mcp/images.ts";
import { readObject } from "../storage/artifacts.ts";
import { artifactSource, currentArtifacts } from "../delivery/artifacts.ts";
import { type Candidate, git, requireState } from "../delivery/git.ts";
import { drawPreview } from "../delivery/preview.ts";
import { load } from "../delivery/records.ts";
import type { Store } from "../storage/store.ts";
import { owned } from "./install.ts";

const folder = "data/sheep-factory-previews";
const keep = 60;

function store(home: string, image: string | Buffer) {
  const directory = join(home, folder);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  requireState(
    lstatSync(directory).isDirectory(),
    "The preview folder is unavailable.",
  );
  const name = hash(image) + (typeof image === "string" ? ".svg" : ".png");
  if (!existsSync(join(directory, name))) {
    const files = readdirSync(directory)
      .filter((file) => /^[a-f0-9]{64}\.(svg|png)$/.test(file))
      .map((file) => ({ file, at: lstatSync(join(directory, file)).mtimeMs }))
      .sort((a, b) => b.at - a.at);
    for (const { file } of files.slice(keep - 1))
      rmSync(join(directory, file), { force: true });
  }
  writeFileSync(join(directory, name), image, { mode: 0o600 });
  return folder + "/" + name;
}

function saveCopy(
  target: string,
  name: string,
  content: string | Buffer,
  type: string,
) {
  requireState(
    isAbsolute(target) && lstatSync(target).isDirectory(),
    "Choose a folder.",
  );
  const base =
    name
      .replace(/\.(svg|png)$/i, "")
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

function patchPng(root: string, candidate: Candidate, path: string) {
  const unavailable = "This PNG is unavailable in the reviewed patch.";
  requireState(/\.png$/i.test(path) && !path.includes("\0"), unavailable);
  try {
    const [change, file] = git(
      root,
      "--no-replace-objects",
      "diff-tree",
      "-r",
      "--no-renames",
      "--no-abbrev",
      "--diff-filter=AM",
      "-z",
      candidate.base,
      candidate.tree,
      "--",
      ":(literal)" + path,
    ).split("\0");
    const blob = /^:\d+ 100(?:644|755) [a-f0-9]+ ([a-f0-9]{40,64}) [AM]$/.exec(
      change!,
    )?.[1];
    requireState(blob && file === path, unavailable);
    return execFileSync(
      "/usr/bin/git",
      ["--no-replace-objects", "cat-file", "blob", blob],
      {
        cwd: root,
        env: { PATH: "/usr/bin:/bin" },
        timeout: 5000,
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 8 * 1024 * 1024,
      },
    );
  } catch {
    throw Error(unavailable);
  }
}

export function panelArtifact(factory: Store, option?: string) {
  const { runId, id, dark, home, target } = JSON.parse(option ?? "{}");
  const run = load(factory, runId);
  const reply = { projectId: factory.projectId, runId, id };
  if (typeof target !== "string") {
    requireState(
      typeof home === "string" && isAbsolute(home),
      "The Desktop folder is unavailable.",
    );
    requireState(
      owned(join(home, "mods/sheep-factory")),
      "Install the Sheep Factory panel first.",
    );
  }
  const prefix = "patch:" + run.candidate?.digest + ":";
  if (run.candidate && typeof id === "string" && id.startsWith(prefix)) {
    const path = id.slice(prefix.length);
    const png = patchPng(factory.projectRoot, run.candidate, path);
    const preview = screenshot(png);
    const digest = hash(png);
    return typeof target === "string"
      ? {
          ...reply,
          digest,
          saved: saveCopy(target, path.split("/").at(-1)!, png, "png"),
        }
      : { ...reply, digest, ...pngSize(preview), path: store(home, preview) };
  }
  const item = currentArtifacts(run).find((entry) => entry.id === id);
  requireState(item, "This artifact is no longer available.");
  if (item.type === "png") {
    const digest = run.evidence[item.id]!;
    const png = readObject(factory.root, digest);
    const size = pngSize(png);
    return typeof target === "string"
      ? { ...reply, digest, saved: saveCopy(target, item.name, png, "png") }
      : { ...reply, digest, ...size, path: store(home, png) };
  }
  const { source, digest } = artifactSource(factory, run, item);
  const preview = drawPreview(item.type, source, dark !== false);
  const drawn = "svg" in preview ? preview : undefined;
  if (typeof target === "string")
    return {
      ...reply,
      digest,
      saved: saveCopy(
        target,
        item.name,
        drawn?.svg ?? source,
        drawn ? "svg" : item.type === "svg" ? "svg.txt" : "mmd",
      ),
    };
  return {
    ...reply,
    digest,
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
