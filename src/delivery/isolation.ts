import { spawnSync } from "node:child_process";
import {
  accessSync,
  constants,
  realpathSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  lstatSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const macSandbox = "/usr/bin/sandbox-exec";
const linuxSandbox = "/usr/bin/bwrap";
const node = realpathSync(process.execPath);

export function requireIsolation(model = false) {
  if (process.platform === "darwin")
    return accessSync(macSandbox, constants.X_OK);
  if (process.platform !== "linux" || model || process.getuid?.() === 0)
    throw Error("The requested worker isolation profile is unavailable.");
  const info = lstatSync(linuxSandbox);
  if (!info.isFile() || info.uid !== 0 || (info.mode & 0o6022) !== 0)
    throw Error("Use the system's non-setuid Bubblewrap installation.");
  accessSync(linuxSandbox, constants.X_OK);
}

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

export type NativeAccess = { file?: string; keychain?: boolean };
export type McpAccess = { port: number; token: string };

export function codeModeHost(executable: string) {
  const host = join(dirname(executable), "codex-code-mode-host");
  try {
    accessSync(host, constants.X_OK);
    return realpathSync(host);
  } catch {
    return undefined;
  }
}

function mcpRules(executable: string, mcp?: McpAccess) {
  if (!mcp) return "";
  const host = codeModeHost(executable);
  return `
    (allow network-outbound (remote tcp "localhost:${mcp.port}"))${
      host
        ? `
    (allow process-fork)
    (allow process-exec file-read-data (literal ${JSON.stringify(host)}))`
        : ""
    }`;
}

function policy(
  executable: string,
  cwd: string,
  api: boolean,
  profile?: string,
  mcp?: McpAccess,
  harness = false,
  access?: NativeAccess,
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
    ${access?.file ? "(allow file-read-data (literal " + JSON.stringify(access.file) + "))" : ""}
    ${access?.keychain ? '(allow mach-lookup (global-name "com.apple.securityd") (global-name "com.apple.securityd.xpc"))' : ""}
    ${harness ? '(allow file-read-data (subpath "/private/var/db/timezone")) (allow file-write* (subpath ' + root + "))" : ""}
    ${
      api
        ? `(allow file-write* (subpath ${root}))
      ${profile ? `(allow file-read-data file-write* (subpath ${JSON.stringify(profile)}))` : ""}
      (allow network-outbound (remote tcp "*:443") (literal "/private/var/run/mDNSResponder"))
      (allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo")
        (global-name "com.apple.dnssd.service") (global-name "com.apple.trustd.agent"))
      (allow file-read-data (subpath "/private/etc/ssl") (subpath "/Library/Keychains"))${mcpRules(executable, mcp)}`
        : ""
    }`;
}

function workerEnv(cwd: string): NodeJS.ProcessEnv {
  return {
    HOME: cwd,
    TMPDIR: cwd,
    LANG: "en_US.UTF-8",
    PATH: "",
    SHEEP_FACTORY_WORKER: "1",
  };
}

function linuxNode(cwd: string, argv: string[]) {
  return {
    program: linuxSandbox,
    args: [
      "--unshare-user",
      "--disable-userns",
      "--unshare-ipc",
      "--unshare-pid",
      "--unshare-net",
      "--unshare-uts",
      "--new-session",
      "--die-with-parent",
      "--cap-drop",
      "ALL",
      "--dev",
      "/dev",
      ...["/lib", "/lib64", "/usr/lib", "/usr/lib64"].flatMap((path) => [
        "--ro-bind-try",
        path,
        path,
      ]),
      "--ro-bind",
      node,
      node,
      "--ro-bind",
      cwd,
      cwd,
      "--remount-ro",
      "/",
      "--chdir",
      cwd,
      "--",
      node,
      "--permission",
      "--allow-fs-read=" + cwd,
      ...argv,
    ],
    cwd,
    env: workerEnv(cwd),
  };
}

export function offlineNode(cwd: string, argv: string[]) {
  cwd = realpathSync(cwd);
  requireIsolation();
  if (process.platform === "linux") return linuxNode(cwd, argv);
  return {
    program: macSandbox,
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
  credential:
    | string
    | { storeRoot: string }
    | { native: NativeAccess }
    | undefined = process.env.CODEX_API_KEY,
  sessionHome?: string,
  mcp?: McpAccess,
) {
  cwd = realpathSync(cwd);
  requireIsolation(!!apiBinary);
  if (mcp && !apiBinary) throw Error("MCP servers need the Codex adapter.");
  const options = {
    cwd,
    timeout,
    input,
    encoding: "utf8" as const,
    maxBuffer: 64 * 1024 * 1024,
    killSignal: "SIGKILL" as const,
  };
  if (process.platform === "linux") {
    const { program, args, env } = linuxNode(cwd, argv);
    return spawnSync(program, args, { ...options, env });
  }
  const program = apiBinary ?? node;
  const env = workerEnv(cwd);
  let profile: string | undefined;
  if (apiBinary) {
    if (!credential)
      throw Error("No Codex API credential in the worker environment");
    if (typeof credential === "string") env.CODEX_API_KEY = credential;
    else if ("storeRoot" in credential) {
      profile = profileDirectory(credential.storeRoot);
      if (!profile) throw Error("Factory Codex sign-in is unavailable.");
    }
    env.SSL_CERT_FILE = "/private/etc/ssl/cert.pem";
    if (sessionHome && !profile) {
      if (
        !lstatSync(sessionHome).isDirectory() ||
        realpathSync(sessionHome) !== sessionHome
      )
        throw Error("Invalid session directory.");
      profile = sessionHome;
    }
    env.CODEX_HOME = profile ?? cwd;
    if (mcp) env.HERDR_MCP_TOKEN = mcp.token;
  }
  return spawnSync(
    macSandbox,
    [
      "-p",
      policy(
        program,
        cwd,
        !!apiBinary,
        profile,
        mcp,
        false,
        typeof credential === "object" && "native" in credential
          ? credential.native
          : undefined,
      ),
      program,
      ...argv,
    ],
    {
      ...options,
      env,
    },
  );
}

export function hookProcess(
  home: string,
  project: string,
  command: string,
  input: string,
  timeout: number,
) {
  const quote = (path: string) => JSON.stringify(path);
  const temporary = join(home, "tmp");
  const profile = `(version 1)
    (allow default)
    (deny file-read-data (subpath "/Users") (subpath "/private") (subpath "/Volumes") (subpath "/Applications") (subpath "/Library") (subpath "/System/Volumes/Data"))
    (deny file-write* process-exec network* mach-lookup signal)
    (allow signal (target same-sandbox))
    (allow process-exec (subpath "/bin") (subpath "/usr/bin") (literal ${quote(node)}) (subpath ${quote(project)}))
    (allow file-read-data (literal ${quote(node)}) (subpath ${quote(home)})
      (literal "/private/var/select/sh") (subpath "/private/var/db/dyld") (subpath "/Library/Apple"))
    (allow file-write* (subpath ${quote(temporary)}) (literal "/dev/null"))
    (allow file-write* (require-all (subpath ${quote(project)}) (regex #"/sh-thd-[0-9]+$")))`;
  const options = {
    cwd: project,
    timeout,
    input,
    encoding: "utf8" as const,
    maxBuffer: 64 * 1024,
    killSignal: "SIGKILL" as const,
    detached: true,
    env: {
      ...workerEnv(temporary),
      PATH: "/usr/bin:/bin:" + dirname(node),
      CURSOR_PROJECT_DIR: project,
      CURSOR_VERSION: "sheep-factory",
      CLAUDE_PROJECT_DIR: project,
    },
  };
  const result = spawnSync(
    macSandbox,
    ["-p", profile, "/bin/sh", "-c", command],
    options,
  );
  try {
    if (result.pid) process.kill(-result.pid, "SIGKILL");
  } catch (error) {
    if (!["ESRCH", "EPERM"].includes((error as NodeJS.ErrnoException).code!))
      throw error;
  }
  return result;
}

export function scratch() {
  return realpathSync(mkdtempSync(join(tmpdir(), "hf-isolate-")));
}

export function sessionSupport(binary: string) {
  const dir = scratch();
  try {
    const help = isolated(
      dir,
      [
        "exec",
        "--json",
        "--ignore-user-config",
        "--sandbox",
        "read-only",
        "--output-schema",
        "schema.json",
        "resume",
        "--help",
      ],
      "",
      binary,
      5000,
      "probe",
    );
    return (
      help.status === 0 &&
      help.stdout.includes("SESSION_ID") &&
      help.stdout.includes("--json") &&
      help.stdout.includes("--output-schema")
    );
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function probe(binary?: string) {
  try {
    requireIsolation(!!binary);
  } catch {
    return false;
  }
  const parent = scratch(),
    dir = mkdtempSync(join(parent, "allowed-"));
  try {
    writeFileSync(join(parent, "owner"), "private");
    const result = isolated(dir, [
      ...(process.platform === "linux"
        ? ["--allow-fs-read=*", "--allow-fs-write=*"]
        : []),
      "-e",
      `
      const fs=require("node:fs");process.cwd();
      const linux=process.platform==="linux";
      function denied(fn){try{fn();return false}catch(e){return (linux ? ["EACCES","EPERM","EROFS","ENOENT","ERR_ACCESS_DENIED"] : ["EACCES","EPERM"]).includes(e.code)}}
      const blocked=[
        denied(()=>fs.readFileSync("../owner")),
        denied(()=>fs.writeFileSync("../owner","forged")),
        denied(()=>fs.writeFileSync("result","forged")),
        denied(()=>require("node:child_process").execFileSync(process.execPath,["-e",""])),
        !process.env.SHEEP_FACTORY_HOME && !process.env.CODEX_API_KEY,
        !linux || (!fs.existsSync("/proc/self") && !fs.existsSync("/etc/passwd"))
      ];
      console.log(JSON.stringify(blocked));
    `,
    ]);
    if (
      result.status !== 0 ||
      result.stdout.trim() !== "[true,true,true,true,true,true]"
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

export function bundledModels(binary: string) {
  const cwd = scratch();
  try {
    if (process.platform !== "darwin") return;
    const result = spawnSync(
      macSandbox,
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

export function harnessProcess(
  cwd: string,
  command: { file: string; args: string[] },
  args: string[],
  input: string,
  timeout: number,
  settings: Record<string, string>,
  online = true,
  access?: NativeAccess,
) {
  requireIsolation(true);
  cwd = realpathSync(cwd);
  return spawnSync(
    macSandbox,
    [
      "-p",
      policy(command.file, cwd, online, undefined, undefined, true, access),
      command.file,
      ...command.args,
      ...args,
    ],
    {
      cwd,
      env: {
        ...workerEnv(cwd),
        SSL_CERT_FILE: "/private/etc/ssl/cert.pem",
        ...settings,
      },
      input,
      encoding: "utf8",
      timeout,
      maxBuffer: 64 * 1024 * 1024,
      killSignal: "SIGKILL",
    },
  );
}

export function codexVersion(binary: string) {
  const cwd = scratch();
  try {
    const version = isolated(cwd, ["--version"], "", binary, 5000, "probe");
    return version.status === 0
      ? version.stdout.trim().match(/^codex-cli ([\w.+-]{1,80})$/)?.[1]
      : undefined;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
