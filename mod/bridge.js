import { exec, writeTextFile } from "herdr";
import { node, cli } from "./config.js";

async function invoke(cwd, args, timeout = 30000) {
  const out = await exec(node, [cli, "panel", ...args], {
    cwd,
    timeout,
  });
  if (out.code !== 0)
    throw Error("The factory CLI is unavailable. Check the installation.");
  const reply = JSON.parse(out.stdout);
  if (!reply.ok)
    throw Object.assign(Error(reply.error.message), { code: reply.error.code });
  return reply;
}
export async function read(cwd, runId, revision, filters, page) {
  if (page === "Schedules") return (await invoke(cwd, ["schedules"])).result;
  if (page === "Projects") return (await invoke(cwd, ["projects"])).result;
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
export async function source(cwd, revision, index) {
  return (await invoke(cwd, ["source", revision + "-" + index])).result;
}
export async function catalog(cwd, projectId) {
  try {
    const { result } = await invoke(cwd, ["models"], 7000);
    if (result.projectId === projectId && Array.isArray(result.models))
      return result;
  } catch {
    // Discovery is optional. Preserve manual entry when Codex is unavailable.
  }
  return { source: "unavailable", models: [] };
}
export async function send(cwd, request) {
  const { result } = await invoke(cwd, ["prepare"]);
  await writeTextFile(result.path, JSON.stringify(request), null);
  const reply = await invoke(
    cwd,
    ["send", result.token],
    request.command.startsWith("remote") ||
      request.command === "configureRunner"
      ? 120000
      : 30000,
  );
  if (reply.requestId !== request.requestId)
    throw Error("The response did not match the request.");
  return reply.result;
}
