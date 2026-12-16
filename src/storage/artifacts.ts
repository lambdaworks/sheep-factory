import {
  closeSync,
  constants,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { hash } from "../digest.ts";

export const validDigest = /^[a-f0-9]{64}$/;
export type Artifact = {
  digest: string;
  size: number;
  kind: "input" | "result";
  redaction: "structured";
};

export function readObject(root: string, digest: string) {
  if (!validDigest.test(digest)) throw Error("Invalid digest");
  const fd = openSync(
    join(root, "objects", digest),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    if (!fstatSync(fd).isFile()) throw Error("Expected regular artifact");
    const bytes = readFileSync(fd);
    if (hash(bytes) !== digest) throw Error("Evidence digest mismatch");
    return bytes;
  } finally {
    closeSync(fd);
  }
}

// Call under the same writer lock as reference insertion and orphan collection.
export function putObject(
  root: string,
  bytes: Buffer,
  kind: Artifact["kind"],
  digest: string,
): Artifact {
  writeObject(root, bytes, digest);
  return { digest, size: bytes.length, kind, redaction: "structured" };
}

export function writeObject(root: string, bytes: Buffer, digest: string) {
  if (hash(bytes) !== digest) throw Error("Unexpected evidence");
  const objects = join(root, "objects");
  mkdirSync(objects, { recursive: true, mode: 0o700 });
  const temp = join(objects, ".tmp-" + randomUUID());
  try {
    writeFileSync(temp, bytes, { flag: "wx", mode: 0o600, flush: true });
    if (hash(readFileSync(temp)) !== digest)
      throw Error("Artifact write failed");
    renameSync(temp, join(objects, digest));
  } finally {
    rmSync(temp, { force: true });
  }
}

export function available(root: string, artifact: Artifact) {
  try {
    return readObject(root, artifact.digest).length === artifact.size;
  } catch {
    return false;
  }
}

export function redact(message: string) {
  return message
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(
      /\b(token|password|secret|api[_-]?key)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1=[redacted]",
    )
    .slice(0, 256);
}
