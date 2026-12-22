import { execFileSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { hash } from "../digest.ts";
import {
  FactoryError,
  invalid,
  mapping,
  unsupported,
  validateSchema,
  type Source,
} from "./source.ts";

export type Remote =
  string | { owner: string; repo: string; codeForge?: string; ref?: string };
export type Selection = { include: string[]; exclude?: string[] };
export const kinds = [
  "settings",
  "workers",
  "runners",
  "automations",
  "scorers",
  "blueprints",
  "skills",
  "routers",
] as const;
export type Kind = (typeof kinds)[number];
export type Descriptor = {
  source: Remote;
  path?: string;
  bundles?: string[];
} & Partial<Record<Kind, Selection>>;
export type BlobRef = { path: string; digest: string };
export type Pin = {
  file: string;
  alias: string;
  identity: string;
  ref: string;
  path: string;
  commit: string;
  declaration: string;
  files: BlobRef[];
};
export type Components = {
  pins: Pin[];
  effective: BlobRef[];
  origins: { file: string; parents: string[]; overrides: string[] }[];
};
export type Access = {
  repositories?: Record<string, string>;
  frozen?: { pins: Pin[]; read: (digest: string) => Buffer };
};

export function unresolved(
  file: string,
  field: string,
  message: string,
): never {
  throw new FactoryError(file, field, message, "unresolved");
}

export function sourceId(file: string, source: Remote, forges: string[]) {
  let host, owner, repo, ref;
  if (typeof source === "string") {
    let name = source.trim();
    const at = name.lastIndexOf("@");
    if (at !== -1) {
      ref = name.slice(at + 1).trim();
      name = name.slice(0, at).trim();
    }
    const colon = name.indexOf(":");
    if (colon !== -1) {
      host = name.slice(0, colon).trim();
      name = name.slice(colon + 1).trim();
    }
    const end = name.lastIndexOf("/");
    if (end <= 0 || colon === 0 || (at !== -1 && !ref))
      invalid(
        file,
        "/source",
        "Specify owner/repo with an optional forge and ref.",
      );
    owner = name.slice(0, end);
    repo = name.slice(end + 1);
  } else ({ owner, repo, codeForge: host, ref } = source);
  if (
    (host != null && (typeof host !== "string" || /[/:@]/.test(host))) ||
    (ref != null && typeof ref !== "string") ||
    /[:@]/.test(owner) ||
    /[:@/]/.test(repo)
  )
    invalid(file, "/source", "Check the forge, owner, repository and Git ref.");
  if (!host && forges.length > 1)
    invalid(file, "/source", "Specify the source forge.");
  host = host ?? forges[0];
  const identity = (host ? host + ":" : "") + owner + "/" + repo;
  if (
    !owner ||
    !repo ||
    /[\s\\=\x00-\x1f]/.test(identity) ||
    (owner + "/" + repo).split("/").some((p) => !p || p === "." || p === "..")
  )
    invalid(file, "/source", "Use a forge and a repository name.");
  ref = ref?.trim() ?? "";
  if (
    ref &&
    (/^[0-9a-f]{64}$/.test(ref) ||
      !/^[-a-zA-Z0-9_./+]+$/.test(ref) ||
      ref.startsWith("-") ||
      ref.includes("..") ||
      ref.includes("//"))
  )
    invalid(file, "/source", "Choose a branch, tag or full commit SHA.");
  return { identity, ref };
}

export function imports(source: Source, forges: string[]) {
  const aliases = new Set<string>();
  const result = [];
  for (const file of [...source.files.keys()].sort()) {
    const match = /^imports\/([^/]+)\.ya?ml$/.exec(file);
    if (!match) continue;
    const alias = match[1]!;
    if (
      !/^[^\s@:*?\[\]\\]+$/.test(alias) ||
      ["warp", "team", ".", ".."].includes(alias) ||
      aliases.has(alias.normalize("NFC").toLowerCase())
    )
      invalid(
        file,
        "/",
        "Choose a unique import alias other than warp or team.",
      );
    aliases.add(alias.normalize("NFC").toLowerCase());
    const spec = validateSchema<Descriptor>(
      file,
      "import",
      mapping(file, source.read(file)),
    );
    const path = spec.path === "." ? "" : (spec.path ?? "");
    if (
      path &&
      path
        .split("/")
        .some(
          (p) =>
            !p ||
            p === "." ||
            p === ".." ||
            p.toLowerCase() === ".git" ||
            /[\\:]/.test(p) ||
            /[\x00-\x1f]/.test(p),
        )
    )
      invalid(
        file,
        "/path",
        "Select a directory inside the shared repository.",
      );
    const info = {
      file,
      alias,
      ...sourceId(file, spec.source, forges),
      path,
      declaration: hash(source.capture(file)),
    };
    result.push({ spec, info });
  }
  return result;
}

type Info = Omit<Pin, "commit" | "files">;

function openGit(info: Info, folder: string) {
  const { file, ref, path } = info;
  const deadline = performance.now() + 10000;
  if (
    typeof folder !== "string" ||
    !isAbsolute(folder) ||
    folder.includes("\0")
  )
    invalid(file, "/source", "Choose an absolute Git directory.");
  try {
    const root = realpathSync(folder);
    const dot = join(root, ".git");
    const dir = lstatSync(dot, { throwIfNoEntry: false }) ? dot : root;
    if (!lstatSync(dir).isDirectory()) throw Error();
    function git(...args: string[]) {
      const timeout = Math.floor(deadline - performance.now());
      if (timeout <= 0) throw Error();
      return execFileSync(
        "/usr/bin/git",
        ["--no-replace-objects", "--git-dir=" + dir, ...args],
        {
          env: {
            PATH: "/usr/bin:/bin",
            LC_ALL: "C",
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_NO_LAZY_FETCH: "1",
            GIT_ALLOW_PROTOCOL: "",
            GIT_TERMINAL_PROMPT: "0",
          },
          timeout,
          maxBuffer: 2 * 1024 * 1024,
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
    }
    const refs = !ref
      ? ["HEAD"]
      : /^[a-f0-9]{40}$/.test(ref)
        ? [ref]
        : ["refs/heads/" + ref, "refs/tags/" + ref];
    let commit = "";
    for (const r of refs) {
      try {
        commit = git(
          "rev-parse",
          "--verify",
          "--end-of-options",
          r + "^{commit}",
        )
          .toString()
          .trim();
        break;
      } catch {}
    }
    if (
      !/^[0-9a-f]{40}$/.test(commit) ||
      (/^[0-9a-f]{40}$/.test(ref) && ref !== commit)
    )
      unresolved(
        file,
        "/source",
        "No matching commit in the approved Git source for " +
          info.identity +
          ".",
      );
    const tree = path ? commit + ":" + path : commit;
    const listing = new TextDecoder("utf-8", { fatal: true }).decode(
      git("ls-tree", "-r", "-z", "-l", tree),
    );
    const index = new Map<
      string,
      { mode: string; oid: string; size: number }
    >();
    for (const row of listing.split("\0")) {
      if (!row) continue;
      const m = /^(\d+) \w+ ([a-f0-9]+) +([\d-]+)\t([\s\S]+)$/.exec(row);
      if (!m) throw Error();
      index.set(m[4]!, { mode: m[1]!, oid: m[2]!, size: Number(m[3]) });
    }
    return {
      commit,
      paths: [...index.keys()],
      read(name: string) {
        const entry = index.get(name);
        if (
          !entry ||
          !["100644", "100755"].includes(entry.mode) ||
          entry.size > 1024 * 1024
        )
          unresolved(
            file,
            "/source",
            "Choose a regular shared file up to 1 MiB. Check " + name + ".",
          );
        try {
          return git("cat-file", "blob", entry.oid);
        } catch {
          unresolved(
            file,
            "/source",
            "Cannot read the selected Git object for " + name + ".",
          );
        }
      },
    };
  } catch (e) {
    if (e instanceof FactoryError) throw e;
    unresolved(
      file,
      "/source",
      "Cannot open the approved Git repository or shared directory for " +
        info.identity +
        ".",
    );
  }
}

export function openSource(
  info: Info,
  access: Access,
  objects: Map<string, Buffer>,
) {
  const { file, identity } = info;
  const pin = access.frozen?.pins.find(
    (p) =>
      p.file === file &&
      p.declaration === info.declaration &&
      p.identity === identity,
  );
  const folder =
    access.repositories && Object.hasOwn(access.repositories, identity)
      ? access.repositories[identity]
      : undefined;
  const input = pin
    ? {
        commit: pin.commit,
        paths: pin.files.map((f) => f.path),
        read: (name: string) =>
          access.frozen!.read(pin.files.find((f) => f.path === name)!.digest),
      }
    : folder
      ? openGit(info, folder)
      : unresolved(
          file,
          "/source",
          "Shared components require approval. Choose a local Git checkout or mirror for " +
            identity +
            ".",
        );
  const files = new Map<string, string>();
  const paths = input.paths.sort();
  function read(path: string, retain = true) {
    if (!paths.includes(path))
      unresolved(file, "/source", "Missing shared file " + path + ".");
    const prior = files.get(path);
    const bytes = prior ? objects.get(prior)! : input.read(path);
    if (retain && !prior) {
      const digest = hash(bytes);
      objects.set(digest, bytes);
      files.set(path, digest);
    }
    if (
      files.size > 1024 ||
      objects.size > 1024 ||
      [...objects.values()].reduce((n, b) => n + b.length, 0) > 8388608
    )
      unsupported(
        file,
        "/source",
        "Select at most 1024 shared files and 8 MiB.",
      );
    try {
      return new TextDecoder("utf-8", { fatal: true })
        .decode(bytes)
        .replace(/\r\n?/g, "\n");
    } catch {
      invalid(file, "/source", "Shared documents must use UTF-8.");
    }
  }
  return {
    info,
    paths,
    commit: input.commit,
    frozen: !!pin,
    read,
    pin(): Pin {
      return {
        ...info,
        commit: input.commit,
        files: [...files.keys()]
          .sort()
          .map((path) => ({ path, digest: files.get(path)! })),
      };
    },
  };
}
