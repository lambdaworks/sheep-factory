import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { hash } from "../digest.ts";

export type OAuthToken = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  tokenEndpoint: string;
  clientId: string;
  clientSecret?: string;
  resource: string;
  scope?: string;
};

export type Credential = {
  secrets: Record<string, string>;
  oauth?: OAuthToken;
};

export function credentialDir(storeRoot: string) {
  const dir = join(storeRoot, "mcp-credentials");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const info = lstatSync(dir);
  if (!info.isDirectory() || info.uid !== process.getuid!())
    throw Error("MCP credentials need a private directory.");
  if ((info.mode & 0o077) !== 0) chmodSync(dir, 0o700);
  return dir;
}

function file(storeRoot: string, scope: string, server: string) {
  return join(
    credentialDir(storeRoot),
    hash(scope + "\0" + server).slice(0, 32) + ".json",
  );
}

export function readCredential(
  storeRoot: string,
  scope: string,
  server: string,
): Credential {
  const path = file(storeRoot, scope, server);
  if (!existsSync(path)) return { secrets: {} };
  const info = lstatSync(path);
  if (!info.isFile() || info.uid !== process.getuid!() || info.nlink !== 1)
    throw Error("Unexpected MCP credential file.");
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as Credential;
    return { secrets: value.secrets ?? {}, oauth: value.oauth };
  } catch {
    return { secrets: {} };
  }
}

export function writeCredential(
  storeRoot: string,
  scope: string,
  server: string,
  credential: Credential,
) {
  const path = file(storeRoot, scope, server);
  const temp = path + "." + process.pid + ".tmp";
  writeFileSync(temp, JSON.stringify(credential), { mode: 0o600, flag: "wx" });
  renameSync(temp, path);
}

export function updateCredential(
  storeRoot: string,
  scope: string,
  server: string,
  change: (c: Credential) => Credential,
) {
  const next = change(readCredential(storeRoot, scope, server));
  writeCredential(storeRoot, scope, server, next);
  return next;
}

export function removeCredential(
  storeRoot: string,
  scope: string,
  server: string,
) {
  rmSync(file(storeRoot, scope, server), { force: true });
}

export function credentialState(
  credential: Credential,
  needs: { secrets: readonly string[]; oauth: boolean },
) {
  const missing = needs.secrets.filter((s) => !credential.secrets[s]);
  if (missing.length) return { state: "token" as const, missing };
  if (needs.oauth && !credential.oauth)
    return { state: "signin" as const, missing: [] };
  return { state: "ok" as const, missing: [] };
}
