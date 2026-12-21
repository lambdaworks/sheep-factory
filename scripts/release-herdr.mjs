import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hash } from "../src/digest.ts";
import { marker, signature } from "../src/panel/install.ts";
import { releaseVersion, runtimeFiles } from "../src/panel/release.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const [version, preview, ...extra] = process.argv.slice(2);
if (!version || !releaseVersion(version) || extra.length)
  throw Error("Use npm run release:herdr -- VERSION [PREVIEW.png]");
const output = join(root, "artifacts/releases");
mkdirSync(output, { recursive: true });
const destination = join(output, version);
if (existsSync(destination))
  throw Error("A release for this version already exists at " + destination);
const stage = mkdtempSync(join(output, ".herdr-"));
try {
  const tracked = execFileSync("git", ["ls-tree", "--name-only", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  })
    .trimEnd()
    .split("\n");
  const inputs = [...runtimeFiles, "gallery"];
  if (tracked.includes("LICENSE")) inputs.push("LICENSE");
  const sourceArchive = join(stage, "source.tar");
  const sources = join(stage, "source");
  mkdirSync(sources);
  execFileSync(
    "git",
    [
      "archive",
      "--format=tar",
      "--output",
      sourceArchive,
      "HEAD",
      "--",
      ...inputs,
    ],
    { cwd: root },
  );
  execFileSync("tar", ["-xf", sourceArchive, "-C", sources]);
  const screenshot = readFileSync(
    preview ? resolve(preview) : join(sources, "gallery/preview.png"),
  );
  if (!screenshot.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
    throw Error(
      "Use a PNG preview captured in a private Herdr Desktop fixture.",
    );

  const packageName = "sheep-factory-" + version;
  const packageRoot = join(stage, packageName);
  mkdirSync(packageRoot);
  for (const entry of [...runtimeFiles, "LICENSE"]) {
    const source = join(sources, entry);
    if (entry === "LICENSE" && !existsSync(source)) continue;
    cpSync(source, join(packageRoot, entry), {
      recursive: true,
      filter: (path) =>
        !path.endsWith(".test.ts") &&
        !basename(path).startsWith("._") &&
        basename(path) !== ".DS_Store",
    });
  }
  execFileSync("npm", ["ci", "--omit=dev", "--ignore-scripts"], {
    cwd: packageRoot,
    stdio: "inherit",
  });
  writeFileSync(
    join(packageRoot, "release.json"),
    JSON.stringify({ version, build: randomUUID() }) + "\n",
  );
  const archive = packageName + ".tar.gz";
  // Apple's tar otherwise writes extended attributes as ._ files, which
  // other extractors leave beside the actual files in the factory.
  execFileSync(
    "tar",
    ["-czf", join(stage, archive), "-C", stage, packageName],
    {
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    },
  );
  writeFileSync(
    join(stage, "SHA256SUMS"),
    hash(readFileSync(join(stage, archive))) + "  " + archive + "\n",
  );
  rmSync(packageRoot, { recursive: true });

  const gallery = join(stage, "gallery/sheep-factory");
  const mod = join(gallery, "mods/sheep-factory");
  mkdirSync(join(gallery, "mods"), { recursive: true });
  cpSync(join(sources, "mod"), mod, {
    recursive: true,
    filter: (path) => !path.endsWith(".d.ts"),
  });
  writeFileSync(join(mod, marker), signature);
  copyFileSync(
    join(sources, "THIRD-PARTY-NOTICES"),
    join(mod, "THIRD-PARTY-NOTICES"),
  );
  if (existsSync(join(sources, "LICENSE")))
    copyFileSync(join(sources, "LICENSE"), join(mod, "LICENSE"));
  copyFileSync(join(sources, "gallery/RECIPE.md"), join(gallery, "RECIPE.md"));
  copyFileSync(join(sources, "HERDR.md"), join(gallery, "HERDR.md"));
  writeFileSync(join(gallery, "preview.png"), screenshot);
  rmSync(sources, { recursive: true });
  rmSync(sourceArchive);
  renameSync(stage, destination);
  console.log(destination);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
