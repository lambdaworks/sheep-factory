import { hash } from "../digest.ts";
import { readObject } from "../storage/artifacts.ts";
import type { Store } from "../storage/store.ts";
import { requireState } from "./git.ts";
import type { Artifact, Results } from "./protocol.ts";
import type { Run } from "./records.ts";

export type RunArtifact = {
  id: string;
  key: string;
  name: string;
  type: Artifact["type"];
  description: string;
  stage: string;
  attempt: number;
  parent?: string;
  path?: string;
};

const contextLimit = 96 * 1024;

export function recordArtifacts(
  r: Run,
  key: string,
  stage: string,
  output: Partial<Results["build"]>,
  parent?: string,
) {
  const base = { key, stage, attempt: r.attempt, parent };
  const added: RunArtifact[] = (output.artifacts ?? []).map(
    ({ name, type, description }, i) => ({
      ...base,
      id: key + ":" + i,
      name,
      type,
      description,
    }),
  );
  for (const edit of output.edits ?? [])
    if (/\.svg$/i.test(edit.path) && edit.content)
      added.push({
        ...base,
        id: key + ":" + edit.path,
        name: edit.path.split("/").at(-1)!,
        type: "svg",
        description: edit.path,
        path: edit.path,
      });
  if (added.length) r.artifacts = [...(r.artifacts ?? []), ...added];
}

export function currentArtifacts(r: Run) {
  return (r.artifacts ?? []).filter(({ key }) => r.evidence[key]);
}

export function artifactSource(store: Store, r: Run, item: RunArtifact) {
  const payload = JSON.parse(
    readObject(store.root, r.evidence[item.key]!).toString(),
  ).payload as Partial<Results["build"]>;
  const source = item.path
    ? payload.edits?.find((edit) => edit.path === item.path)?.content
    : payload.artifacts?.[Number(item.id.slice(item.key.length + 1))]?.source;
  requireState(source, "This artifact is unavailable.");
  return { source, digest: hash(source) };
}

export function artifactContext(store: Store, r: Run, images?: string[]) {
  let remaining = contextLimit;
  const all = currentArtifacts(r);
  const lastReport = r.reports?.findLast((report) => !report.parent);
  const latest =
    lastReport?.evidenceKey ?? (lastReport && "analysis-" + lastReport.index);
  return (key: string) => {
    const items = all.filter((item) => item.key === key && !item.path);
    if (!items.length) return {};
    return {
      artifacts: items.map((item) => {
        const { name, type, description } = item;
        if (type === "png") {
          if (images && (key === latest || key === "build"))
            return {
              name,
              type,
              description,
              attachment: images.push(r.evidence[item.id]!),
            };
          return {
            name,
            type,
            description,
            omitted: "Screenshot available to the owner in the run.",
          };
        }
        const { source } = artifactSource(store, r, item);
        const bytes = Buffer.byteLength(JSON.stringify(source));
        if (bytes > remaining)
          return { name, type, description, omitted: "Too large to include." };
        remaining -= bytes;
        return { name, type, description, source };
      }),
    };
  };
}
