import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const hash = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");

export function projectRoot() {
  const cwd = realpathSync(process.cwd());
  for (let path = cwd; dirname(path) !== path; path = dirname(path)) {
    if (existsSync(join(path, ".git"))) return path;
  }
  return cwd;
}

const fixtureCommand = [
  process.execPath,
  fileURLToPath(new URL("./fixture.ts", import.meta.url)),
];

export function dispatchable(root: string, job: Job) {
  return (
    dirname(job.directory) === root &&
    realpathSync(job.directory) === job.directory &&
    JSON.stringify(job.argv) === JSON.stringify(fixtureCommand) &&
    hash(readFileSync(join(job.directory, "input.json"))) === job.inputDigest
  );
}

export interface Job {
  requestId: string;
  executionId: string;
  project: string;
  machine: string;
  directory: string;
  inputDigest: string;
  argv: string[];
  stage?: string;
  attempt?: number;
  address?: string;
  cancelSent?: boolean;
  resultDigest?: string;
}

export function labels(job: Job) {
  return {
    "factory.execution": job.executionId,
    "factory.run": job.requestId,
    "factory.stage": job.stage ?? "fixture",
    "factory.attempt": String(job.attempt ?? 1),
    "factory.input": job.inputDigest,
  };
}

function readRecord<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

// Only called inside the store's dispatch transaction. Old file claims are
// imported as dispatched even when the previous CLI lost its launch reply.
export function prepareJob(base: string, requestId: string, create: boolean) {
  const delayMs = 3000;
  const path = join(base, hash(requestId) + ".json");
  const project = projectRoot();
  const machine = hostname();
  const existing = readRecord<Job>(path);
  if (existing) {
    if (
      existing.requestId !== requestId ||
      (existing.project !== project &&
        existing.project !== realpathSync(process.cwd())) ||
      existing.machine !== machine
    )
      throw Error("Request belongs to another project or machine");
    existing.address = readRecord<string>(
      join(existing.directory, "binding.json"),
    );
    existing.cancelSent =
      !!existing.address &&
      readRecord<string>(join(existing.directory, "cancel.json")) ===
        existing.address;
    existing.resultDigest = readRecord<string>(
      join(existing.directory, "result.sha256.json"),
    );
    return { job: existing, dispatch: false };
  }
  if (!create) throw Error("Unknown request");
  const executionId = randomUUID();
  const directory = realpathSync(mkdtempSync(join(base, "fixture-")));
  const input = JSON.stringify({ executionId, delayMs });
  writeFileSync(join(directory, "input.json"), input, {
    flag: "wx",
    mode: 0o600,
    flush: true,
  });
  const argv = [...fixtureCommand];
  const job: Job = {
    requestId,
    executionId,
    project,
    machine,
    directory,
    inputDigest: hash(input),
    argv,
  };
  return { job, dispatch: true };
}

export type Checkpoint = () => void;

export function bind(job: Job, address: string, checkpoint: Checkpoint) {
  if (job.address && job.address !== address) return false;
  job.address = address;
  checkpoint();
  return true;
}

export function validateResult(job: Job) {
  if (realpathSync(job.directory) !== job.directory)
    throw Error("Replaced job directory");
  const fd = openSync(
    join(job.directory, "result.json"),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 4096 || stat.nlink !== 1)
      throw Error("Unsafe result file");
    const bytes = readFileSync(fd);
    const result = JSON.parse(bytes.toString("utf8"));
    if (
      result?.type !== "fixture" ||
      result.executionId !== job.executionId ||
      result.inputDigest !== job.inputDigest ||
      result.payload !== "ready" ||
      Object.keys(result).length !== 4
    )
      throw Error("Invalid fixture result");
    const digest = hash(bytes);
    if (job.resultDigest && job.resultDigest !== digest)
      throw Error("Result changed after capture");
    job.resultDigest = digest;
    return digest;
  } finally {
    closeSync(fd);
  }
}
