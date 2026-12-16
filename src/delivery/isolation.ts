import { spawnSync } from "node:child_process";
import {
  realpathSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  lstatSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sandbox = "/usr/bin/sandbox-exec";
const node = realpathSync(process.execPath);

export function profileDirectory(storeRoot: string) {
  const dir = join(storeRoot, "codex-login");
  const info = lstatSync(dir, { throwIfNoEntry: false });
  if (!info) return undefined;
  if (
    !info.isDirectory() ||
    info.uid !== process.getuid!() ||
    (info.mode & 0o077) !== 0 ||
    realpathSync(dir) !== dir
  )
    throw Error("Factory login requires a private directory.");
  const auth = lstatSync(join(dir, "auth.json"), { throwIfNoEntry: false });
  if (auth && (!auth.isFile() || auth.nlink !== 1 || auth.uid !== info.uid))
    throw Error("Unexpected Factory login file.");
  return dir;
}

function policy(
  executable: string,
  cwd: string,
  api: boolean,
  profile?: string,
) {
  const program = JSON.stringify(executable),
    root = JSON.stringify(cwd);
  return `(version 1)
    (allow default)
    (deny file-read-data (subpath "/Users") (subpath "/private") (subpath "/Volumes") (subpath "/Applications") (subpath "/Library") (subpath "/System/Volumes/Data"))
    (deny file-write* process-exec process-fork network* mach-lookup signal)
    (allow signal (target self))
    (allow process-exec (literal ${program}))
    (allow sysctl-read file-read-metadata)
    (allow file-read-data (literal ${program}) (subpath ${root})
      (subpath "/System/Library") (subpath "/usr/lib") (subpath "/usr/share")

      (subpath "/private/var/db/dyld") (subpath "/private/var/db/ignition") (subpath "/dev") (subpath "/Library/Apple"))
    (allow file-write* (literal "/dev/null"))
    ${
      api
        ? `(allow file-write* (subpath ${root}))
      ${profile ? `(allow file-read-data file-write* (subpath ${JSON.stringify(profile)}))` : ""}
      (allow network-outbound (remote tcp "*:443") (literal "/private/var/run/mDNSResponder"))
      (allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo")
        (global-name "com.apple.dnssd.service") (global-name "com.apple.trustd.agent"))
      (allow file-read-data (subpath "/private/etc/ssl") (subpath "/Library/Keychains"))`
        : ""
    }`;
}

function workerEnv(cwd: string): NodeJS.ProcessEnv {
  return {
    HOME: cwd,
    TMPDIR: cwd,
    LANG: "en_US.UTF-8",
    PATH: "",
    HERDR_FACTORY_WORKER: "1",
  };
}

export function offlineNode(cwd: string, argv: string[]) {
  cwd = realpathSync(cwd);
  return {
    program: sandbox,
    args: [
      "-p",
      policy(node, cwd, false),
      node,
      "--permission",
      "--allow-fs-read=" + cwd,
      ...argv,
    ],
    cwd,
    env: workerEnv(cwd),
  };
}

export function isolated(
  cwd: string,
  argv: string[],
  input = "",
  apiBinary?: string,
  timeout = 30000,
  credential: string | { storeRoot: string } | undefined = process.env
    .CODEX_API_KEY,
) {
  cwd = realpathSync(cwd);
  const program = apiBinary ?? node;
  const env = workerEnv(cwd);
  let profile: string | undefined;
  if (apiBinary) {
    if (!credential)
      throw Error("No Codex API credential in the worker environment");
    if (typeof credential === "string") env.CODEX_API_KEY = credential;
    else {
      profile = profileDirectory(credential.storeRoot);
      if (!profile) throw Error("Factory Codex sign-in is unavailable.");
    }
    env.SSL_CERT_FILE = "/private/etc/ssl/cert.pem";
    env.CODEX_HOME = profile ?? cwd;
  }
  return spawnSync(
    sandbox,
    ["-p", policy(program, cwd, !!apiBinary, profile), program, ...argv],
    {
      cwd,
      env,
      timeout,
      input,
      encoding: "utf8",
      maxBuffer: 1024 * 1024,
      killSignal: "SIGKILL",
    },
  );
}

export function scratch() {
  return realpathSync(mkdtempSync(join(tmpdir(), "hf-isolate-")));
}

export function probe(binary?: string) {
  const parent = scratch(),
    dir = mkdtempSync(join(parent, "allowed-"));
  try {
    writeFileSync(join(parent, "owner"), "private");
    const result = isolated(dir, [
      "-e",
      `
      const fs=require("node:fs");process.cwd();
      function denied(fn){try{fn();return false}catch(e){return ["EACCES","EPERM"].includes(e.code)}}
      const blocked=[
        denied(()=>fs.readFileSync("../owner")),
        denied(()=>fs.writeFileSync("../owner","forged")),
        denied(()=>fs.writeFileSync("result","forged")),
        denied(()=>require("node:child_process").execFileSync(process.execPath,["-e",""])),
        !process.env.HERDR_FACTORY_HOME && !process.env.CODEX_API_KEY
      ];
      console.log(JSON.stringify(blocked));
    `,
    ]);
    if (
      result.status !== 0 ||
      result.stdout.trim() !== "[true,true,true,true,true]"
    )
      return false;
    if (!binary) return true;
    const api = isolated(
      dir,
      [
        "-e",
        `
      const fs=require("node:fs");
      const assert=require("node:assert/strict");
      fs.writeFileSync("answer.json","{}");
      assert.throws(()=>fs.readFileSync("../owner"),/EPERM|EACCES/);
      assert.throws(()=>fs.writeFileSync("../owner","forged"),/EPERM|EACCES/);
      assert.throws(()=>require("node:child_process").execFileSync(process.execPath,["-v"]),/EPERM|EACCES/);
    `,
      ],
      "",
      node,
      5000,
      "probe",
    );
    if (api.status !== 0) return false;
    const version = isolated(dir, ["--version"], "", binary, 5000, "probe");
    return version.status === 0 && /^codex-cli /.test(version.stdout);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
}

// The bundled catalog is public metadata. Never give this command the login
// profile, a worker credential, a project directory or outbound network access.
export function bundledModels(binary: string) {
  const cwd = scratch();
  try {
    const result = spawnSync(
      sandbox,
      [
        "-p",
        policy(binary, cwd, false),
        binary,
        "debug",
        "models",
        "--bundled",
      ],
      {
        cwd,
        env: { ...workerEnv(cwd), CODEX_HOME: cwd },
        input: "",
        encoding: "utf8",
        timeout: 4000,
        maxBuffer: 8 * 1024 * 1024,
        killSignal: "SIGKILL",
      },
    );
    if (result.error || result.status !== 0) return;
    return JSON.parse(result.stdout);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
