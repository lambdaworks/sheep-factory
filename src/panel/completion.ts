import {
  types,
  suggestions,
  names,
  supported,
  levels as harnessLevels,
} from "../factory/harness.ts";
import { githubEventNames } from "../factory/github-events.ts";
import {
  isMap,
  isPair,
  isScalar,
  parseDocument,
  visit,
  type YAMLMap,
} from "yaml";

export type CompletionSources = {
  section?: string;
  stages?: string[];
  files: string[];
  workers: { name: string; role: string }[];
  models: { id: string; levels?: string[] | null }[];
};

type Item = {
  label: string;
  detail: string;
  hint: string;
  icon: string;
  insert: string;
};
const item = (
  label: string,
  detail: string,
  hint: string,
  icon: string,
  insert = label,
): Item => ({ label, detail, hint, icon, insert });

const keys = {
  enabled: [
    "Enable this definition independently of machine permission.",
    "switch",
  ],
  triggers: ["Choose events or schedules.", "calendar"],
  provider: ["Event source, including custom and schedule.", "switch"],
  event: ["Name the event to match.", "bell"],
  filter: ["Match every key in this mapping.", "settings"],
  schedule: ["Define an inline UTC schedule.", "calendar"],
  cron: ["Five UTC fields or a descriptor.", "clock"],
  requiredRepos: ["Add to the worker’s repositories.", "folder"],
  runner: ["Override the worker runner.", "monitor"],
  secrets: ["Replace inherited secret names.", "lock"],
  mcpServers: ["Replace inherited MCP servers.", "settings"],
  schemaVersion: ["Use Open Factory version 0.2.0.", "yaml"],
  name: ["Name this factory.", "edit"],
  repositories: ["Declare the project repository.", "folder"],
  workerDefaults: ["Set the default worker model and reasoning.", "settings"],
  "x-herdr": ["Configure local delivery checks and limits.", "settings"],
  blueprint: ["Choose the worker and stages for this workflow.", "visual"],
  worker: ["Assign a worker from this draft.", "worker"],
  start: ["Choose where this workflow starts.", "visual"],
  stages: ["Define the stages in this workflow.", "visual"],
  prompt: ["Give the worker instructions or a prompt file.", "edit"],
  to: ["Choose the next stage or a conditional route.", "switch"],
  outputs: ["Describe the expected result.", "runs"],
  gates: ["Pause for a decision before advancing.", "lock"],
  inputs: ["Describe what this stage needs.", "file"],
  displayName: ["Set a label for this stage.", "edit"],
  description: ["Summarize this stage.", "edit"],
  file: ["Reference a prompt relative to the factory root.", "file"],
  stage: ["Choose the target of this route.", "visual"],
  when: ["Describe when this applies.", "clock"],
  harness: ["Configure worker harness defaults.", "settings"],
  type: ["Choose a worker adapter.", "settings"],
  model: ["Choose a model from the local Codex catalog.", "code"],
  reasoningLevel: ["Set the thinking level for this model.", "settings"],
} as const;
type Key = keyof typeof keys;

function choices(
  path: string[],
  parent: YAMLMap,
  stages: unknown,
  sources: CompletionSources,
  isKey: boolean,
  colon: boolean,
) {
  const at = path.join("/");
  const fields = (required: Key[], optional: Key[] = []) => ({
    kind: "keys",
    items: [...required, ...optional]
      .filter((k) => !parent.has(k))
      .map((k) =>
        item(
          k + ":",
          required.includes(k) ? "Required" : "Optional",
          keys[k][0],
          keys[k][1],
          colon ? k : k + ": ",
        ),
      ),
  });
  const automation = sources.section === "Automations";
  if (automation) {
    const list = (kind: string, values: string[], icon: string) => ({
      kind,
      items: values.map((v) => item(v, kind, "Insert " + v, icon)),
    });
    if (isKey) {
      if (!at) {
        const optional: Key[] = ["displayName", "enabled"];
        if (!parent.has("stage")) {
          optional.push(
            "worker",
            "runner",
            "secrets",
            "mcpServers",
            "requiredRepos",
          );
          if (!parent.has("model")) optional.push("harness");
          if (!parent.has("harness")) optional.push("model");
          if (
            ![
              "worker",
              "model",
              "harness",
              "runner",
              "secrets",
              "mcpServers",
              "requiredRepos",
            ].some((k) => parent.has(k))
          )
            optional.push("stage");
        }
        return fields(["triggers"], optional);
      }
      if (at === "triggers")
        return fields(
          ["provider", "event"],
          parent.get("provider") === "schedule"
            ? ["schedule", "filter"]
            : ["filter"],
        );
      if (at === "triggers/schedule") return fields(["cron"], ["name"]);
      if (at === "harness")
        return fields([], ["type", "model", "reasoningLevel"]);
      return;
    }
    if (at === "stage") return list("stages", sources.stages ?? [], "visual");
    if (at === "triggers/provider")
      return list(
        "providers",
        [
          "schedule",
          "custom",
          "github",
          "gitlab",
          "linear",
          "jira",
          "slack",
          "webhook",
        ],
        "calendar",
      );
    if (at === "triggers/event") {
      const provider = parent.get("provider");
      if (provider === "custom") return;
      return list(
        "events",
        provider === "schedule"
          ? ["cron_fired"]
          : provider === "webhook"
            ? ["received"]
            : provider === "github"
              ? githubEventNames
              : ["pull_request_opened", "issue_created"],
        "bell",
      );
    }
  }
  const stage = /^blueprint\/stages\/[^/]+$/;
  const route = /^blueprint\/(start|stages\/[^/]+)\/to$/;
  if (isKey) {
    if (at === "") {
      if (sources.section === "Workflow") return fields(["blueprint"]);
      const required: Key[] = [
        "schemaVersion",
        "name",
        "repositories",
        "workerDefaults",
      ];
      if (sources.section !== "Settings") required.push("blueprint");
      return fields(required, ["x-herdr"]);
    }
    if (at === "blueprint") return fields(["worker", "start", "stages"]);
    if (at === "blueprint/start") return fields(["to"]);
    if (stage.test(at))
      return fields(
        ["worker", "prompt", "to"],
        ["outputs", "gates", "inputs", "displayName", "description"],
      );
    if (/^blueprint\/stages\/[^/]+\/prompt$/.test(at)) return fields(["file"]);
    if (/^blueprint\/stages\/[^/]+\/gates\/[^/]+$/.test(at))
      return fields(["prompt", "outputs"], ["when"]);
    if (route.test(at)) return fields(["stage", "when"]);
    if (at === "workerDefaults" && !parent.has("model"))
      return fields(["harness"]);
    if (at === "workerDefaults/harness")
      return fields(["type", "model"], ["reasoningLevel"]);
    return;
  }
  const field = path.pop(),
    owner = path.join("/");
  if (
    field === "worker" &&
    (owner === "blueprint" || stage.test(owner) || (automation && !owner))
  ) {
    const items: Item[] = [];
    for (const file of sources.files) {
      const name = /^workers\/([^/]+)\/worker\.md$/.exec(file)?.[1];
      if (!name) continue;
      const role = sources.workers.find((w) => w.name === name)?.role ?? name;
      if (owner === "blueprint" && role !== "foreman") continue;
      const [detail, icon] =
        role === "implement" || role === "builder"
          ? (["Build", "build"] as const)
          : role === "review" || role === "reviewer"
            ? (["Review", "review"] as const)
            : role === "foreman"
              ? (["Scope", "scope"] as const)
              : (["Worker", "worker"] as const);
      items.push(item(name, detail, file, icon));
    }
    return {
      kind: "workers",
      items: items.sort((a, b) => a.label.localeCompare(b.label)),
    };
  }
  if (route.test(at) || (field === "stage" && route.test(owner))) {
    const items: Item[] = [];
    if (isMap(stages))
      for (const pair of stages.items) {
        if (!isScalar(pair.key) || typeof pair.key.value !== "string") continue;
        const name = pair.key.value;
        const worker = isMap(pair.value) ? pair.value.get("worker") : null;
        items.push(
          item(
            name,
            "Stage",
            typeof worker === "string"
              ? "Assigned to " + worker
              : "Continue to " + name,
            "visual",
          ),
        );
      }
    if (!at.startsWith("blueprint/start/"))
      items.push(item("end", "Finish", "End this workflow.", "stop"));
    return { kind: "stages", items };
  }
  if (/^blueprint\/stages\/[^/]+\/prompt\/file$/.test(at))
    return {
      kind: "files",
      items: sources.files
        .filter(
          (file) =>
            /\.(?:md|markdown)$/i.test(file) &&
            !/^(workers|scorers|skills)\//.test(file),
        )
        .map((file) =>
          item(file, "Markdown", "Paths start at the factory root.", "file"),
        ),
    };
  if (
    !(automation && (owner === "harness" || (!owner && field === "model"))) &&
    owner !== "workerDefaults/harness" &&
    !(owner === "workerDefaults" && field === "model")
  )
    return;
  if (field === "type")
    return {
      kind: "adapters",
      items: types.map((type) =>
        item(type, "Adapter", "Run workers with " + type + ".", "code"),
      ),
    };
  const declared = parent.get("type");
  const type = supported(declared) ? declared : "codex";
  if (field === "model" && type !== "codex")
    return {
      kind: "models",
      items: suggestions[type].map((m) =>
        item(m, names[type], "Suggested model ID.", "code"),
      ),
    };
  if (field === "model")
    return {
      kind: "models",
      items: sources.models.map((m) =>
        item(m.id, "Codex", "From the local Codex catalog.", "code"),
      ),
    };
  if (field === "reasoningLevel") {
    const model = parent.get("model");
    const levels =
      type === "codex" && sources.models.find((m) => m.id === model)?.levels;
    const items = harnessLevels[type]
      .filter((l) => !levels || levels.includes(l))
      .map((l) =>
        item(
          l,
          "Reasoning",
          "Use " + l + " reasoning for this model.",
          "settings",
        ),
      );
    items.push(
      item(
        "null",
        "Default",
        "Let " + names[type] + " choose the reasoning level.",
        "settings",
      ),
    );
    return { kind: "levels", items };
  }
}

export function completeYaml(
  source: string,
  cursor: number,
  sources: CompletionSources,
) {
  if (sources.section === "Automations") {
    const fence = /^---[ \t]*\r?\n/.exec(source);
    if (!fence || cursor < fence[0].length) return;
    const end = source.slice(fence[0].length).search(/^---[ \t]*\r?$/m);
    if (end >= 0) {
      if (cursor >= end + fence[0].length) return;
      source = source.slice(0, end + fence[0].length);
    }
  }
  const lineStart = source.lastIndexOf("\n", cursor - 1) + 1;
  const before = source.slice(lineStart, cursor);
  const separator =
    before.endsWith(":") && /^[ \t]*(?:$|[\r\n#},])/.test(source.slice(cursor))
      ? " "
      : "";
  const match =
    /(?:^\s*(?:-\s+)?|[{,]\s*)(?:[\w-]+:\s+(['"]?))?([\w./-]*)$/.exec(
      before + separator,
    );
  if (!match) return;
  const [, quote, prefix = ""] = match;
  const isKey = quote === undefined;
  const start = cursor - prefix.length;
  const tail = /^[\w./-]*/.exec(source.slice(cursor))![0];
  const end = cursor + tail.length;
  const colon = isKey && /^[ \t]*:/.test(source.slice(end));
  const marker = "__factory_cursor__";
  const probe =
    source.slice(0, start) +
    separator +
    marker +
    (isKey && !colon ? ": " : "") +
    (quote && source[end] !== quote ? quote : "") +
    source.slice(end);
  try {
    const doc = parseDocument(probe, { logLevel: "silent", stringKeys: true });
    let result: ReturnType<typeof choices>;
    visit(doc, {
      Scalar(_, node, ancestors) {
        if (
          node.value !== marker ||
          node.range?.[0] !== start + separator.length - (quote ? 1 : 0)
        )
          return;
        const pair = ancestors.at(-1),
          parent = ancestors.at(-2);
        if (!isPair(pair) || !isMap(parent) || isKey !== (pair.key === node))
          return;
        const path = ancestors.filter(isPair).map((p) => String(p.key));
        if (isKey) path.pop();
        result = choices(
          path,
          parent,
          doc.getIn(["blueprint", "stages"]),
          sources,
          isKey,
          colon,
        );
        return visit.BREAK;
      },
    });
    if (!result) return;
    const { kind } = result;
    const items = result.items
      .filter(
        (i) =>
          !(kind === "levels" && quote && i.label === "null") &&
          i.label.toLowerCase().startsWith(prefix.toLowerCase()),
      )
      .map((i) => {
        if (isKey) return i;
        const value = i.insert;
        if (quote) {
          const escaped =
            quote === "'"
              ? value.replaceAll("'", "''")
              : JSON.stringify(value).slice(1, -1);
          return {
            ...i,
            insert: escaped + (source[end] === quote ? "" : quote),
          };
        }
        if (
          kind !== "levels" &&
          (!/^[\w./-]+$/.test(value) ||
            /^(true|false|null|[+-]?[.\d]+)$/i.test(value))
        )
          return { ...i, insert: separator + JSON.stringify(value) };
        return separator ? { ...i, insert: separator + value } : i;
      });
    return { start, end, cursor, prefix, kind: result.kind, items };
  } catch {
    return;
  }
}
