import { exec, writeTextFile } from "herdr";
import { node, cli } from "./config.js";
import { folderAccess } from "./model.js";

async function invoke(cwd, args, timeout = 30000) {
  if (!node || !cli)
    throw Error(
      "Install the Sheep Factory runtime using the release instructions, then reopen this panel.",
    );
  let out;
  try {
    out = await exec(node, [cli, "panel", ...args], { cwd, timeout });
  } catch (error) {
    throw folderAccess(error, [cwd, cli]) ?? error;
  }
  if (out.code !== 0)
    throw Error("The factory CLI is unavailable. Check the installation.");
  const reply = JSON.parse(out.stdout);
  if (!reply.ok)
    throw Object.assign(Error(reply.error.message), { code: reply.error.code });
  return reply;
}
export async function readProjects(cwd, spaces) {
  const args = ["projects"];
  if (spaces.length)
    args.push(JSON.stringify([...new Set(spaces.map((s) => s.folder))]));
  return (await invoke(cwd, args)).result;
}
export async function read(cwd, runId, revision, filters, page) {
  if (page === "New run" && !runId)
    return (await invoke(cwd, ["intake"])).result;
  if (page === "Runs" && !runId) return (await invoke(cwd, ["events"])).result;
  if (page === "Schedules") return (await invoke(cwd, ["schedules"])).result;
  if (page === "Revisions" && !revision)
    return (await invoke(cwd, ["revisions"])).result;
  if (page === "Setup" || page === "Improve" || page === "Experiments")
    return (await invoke(cwd, ["improve"])).result;
  if (filters)
    return (await invoke(cwd, ["quality", JSON.stringify(filters)])).result;
  const args =
    page === "Blueprint" || page === "Revisions"
      ? revision
        ? ["blueprint", revision]
        : ["blueprint"]
      : runId
        ? ["snapshot", runId]
        : ["snapshot"];
  return (await invoke(cwd, args)).result;
}
export async function pages(cwd, parts) {
  return (await invoke(cwd, ["pages", JSON.stringify(parts)])).result;
}
export async function artifact(cwd, request) {
  return (await invoke(cwd, ["artifact", JSON.stringify(request)])).result;
}
export async function source(cwd, revision, index) {
  return (await invoke(cwd, ["source", revision + "-" + index])).result;
}
export async function readHarnesses(cwd) {
  return (await invoke(cwd, ["harnesses"])).result;
}
export async function catalog(cwd, projectId) {
  try {
    const { result } = await invoke(cwd, ["models"], 7000);
    if (result.projectId === projectId && Array.isArray(result.models))
      return result;
  } catch {}
  return { source: "unavailable", models: [] };
}
const spareAge = 10 * 60 * 1000;
let spare = null;
function allocate(cwd) {
  const ticket = invoke(cwd, ["prepare"]).then(({ result }) => result);
  ticket.catch(() => {});
  return { cwd, ticket, at: Date.now() };
}
function directory(cwd) {
  const next = spare;
  spare = null;
  if (next?.cwd === cwd && Date.now() - next.at < spareAge)
    return next.ticket.catch(() => allocate(cwd).ticket);
  return allocate(cwd).ticket;
}
export async function send(cwd, request) {
  const result = await directory(cwd);
  try {
    await writeTextFile(result.path, JSON.stringify(request), null);
    const reply = await invoke(
      cwd,
      ["send", result.token],
      request.command === "mcpSignIn" ||
        (request.command === "mcpRemote" && request.op === "signin")
        ? 360000
        : request.command.startsWith("remote") ||
            request.command.startsWith("mcp") ||
            request.command === "configureRunner"
          ? 120000
          : 30000,
    );
    if (reply.requestId !== request.requestId)
      throw Error("The response did not match the request.");
    return reply.result;
  } finally {
    spare ??= allocate(cwd);
  }
}
