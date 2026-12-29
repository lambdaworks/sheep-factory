import { taskScorerFile } from "./scorers.ts";
import { entryOptions } from "../delivery/entry.ts";
import { formatEdit } from "./format-edit.ts";
import { buildIndex } from "./profile.ts";
import {
  YAMLMap,
  isMap,
  isScalar,
  LineCounter,
  parseDocument,
  stringify,
} from "yaml";
import { requireState } from "../delivery/git.ts";
import type { Store } from "../storage/store.ts";
import { applyDraft, prepareDraft, type Edit } from "./editor.ts";
import { rootFile } from "./source.ts";

type Prepared = NonNullable<ReturnType<typeof prepareDraft>["resolved"]>;
type Values = Record<string, string>;
type SkillChange = {
  name: string;
  worker: string;
  body: string | null;
  fresh?: boolean;
};

function documentFor(path: string, text: string) {
  const front =
    path === rootFile
      ? null
      : /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?\n/m.exec(text);
  const doc = parseDocument(front?.[1] ?? text, { stringKeys: true });
  const body = text.slice(front?.[0].length ?? 0);
  return {
    doc,
    body,
    write() {
      const yaml = formatEdit(
        front?.[1] ?? text,
        doc.toString({ lineWidth: 0 }),
      );
      return front ? front[0].replace(front[1]!, () => yaml) + body : yaml;
    },
  };
}

function modelFields(doc: ReturnType<typeof parseDocument>, defaults: boolean) {
  const prefix = defaults
    ? [doc.has("agentDefaults") ? "agentDefaults" : "workerDefaults"]
    : [];
  const h = [...prefix, "harness"];
  const model = doc.getIn([...prefix, "model"]);
  const reasoning = doc.getIn([...h, "reasoningLevel"]);
  return {
    harness: String(
      model != null
        ? "codex"
        : (doc.getIn([...h, "type"]) ?? (defaults ? "codex" : "")),
    ),
    model: String(model ?? doc.getIn([...h, "model"]) ?? ""),
    reasoning:
      reasoning === undefined && model == null && !defaults
        ? "inherit"
        : String(reasoning || "off"),
  };
}

function project(resolved: Prepared) {
  const { manifest, effective: source } = resolved;
  const { settings, blueprint } = manifest;
  const lineCounter = new LineCounter();
  const root = parseDocument(source.read(rootFile), {
    stringKeys: true,
    lineCounter,
  });
  function workerFields(file: string, body: string) {
    const bytes = resolved.source.files.get(file);
    const part = documentFor(
      file,
      bytes?.toString("utf8") ?? source.read(file),
    );
    const inherited = manifest.components?.origins.some((o) => o.file === file);
    return { doc: part.doc, instructions: inherited ? part.body.trim() : body };
  }
  const paths = new Map<string, string[]>();
  const stageLines = new Map<string, number>();
  function visit(path: string[]) {
    const map = root.getIn(path, true);
    if (!isMap(map)) return;
    for (const { key } of map.items) {
      if (!isScalar(key)) continue;
      const name = String(key.value);
      paths.set(name, [...path, name]);
      if (key.range)
        stageLines.set(name, lineCounter.linePos(key.range[0]).line);
      visit([...path, name, "stages"]);
    }
  }
  visit(["blueprint", "stages"]);
  const values: Values = {
    ...modelFields(root, true),
    name: manifest.name,
    attempts: String(settings.maxAttempts),
    threshold: String(settings.shadowThreshold ?? ""),
    sampling: String(settings.shadowSamplingRate ?? 100),
    gate: blueprint.stages.at(-1)!.gates!.disposition!.prompt,
  };
  const build = buildIndex(blueprint.stages);
  const stages = blueprint.stages.map((stage, index) => {
    const worker = manifest.workers[stage.worker]!;
    const { doc, instructions } = workerFields(worker.file, worker.body);
    const config = modelFields(doc, false);
    const path = paths.get(stage.name)!;
    const file = root.getIn([...path, "prompt", "file"]);
    values[index + ".inputs"] = stage.inputs ?? "";
    values[index + ".harness"] = config.harness;
    values[index + ".model"] = config.model;
    values[index + ".fallback"] =
      doc.getIn(["harness", "model"]) === "" ? "codex" : "inherit";
    values[index + ".reasoning"] = config.reasoning;
    values[index + ".instructions"] = instructions;
    values[index + ".prompt"] = stage.prompt;
    values[index + ".outputs"] = stage.outputs ?? "";
    return {
      name: stage.name,
      path,
      parent: stage.parent,
      start: stage.start?.to,
      to: stage.to,
      offPath: stage.offPath,
      gateOrder: stage.gateOrder,
      gates: stage.gates,
      yamlLine: stageLines.get(stage.name),
      kind: (
        Array.isArray(blueprint.start)
          ? blueprint.start.some((e) => e.stage === stage.name)
          : stage.name === blueprint.start
      )
        ? "scope"
        : index === build
          ? "build"
          : index === blueprint.stages.length - 1
            ? "review"
            : "analysis",
      inputs: stage.inputs,
      outputs: stage.outputs,
      mode: stage.mode,
      role: worker.role,
      worker: stage.worker,
      file: worker.file,
      promptFile: typeof file === "string" ? file : null,
    };
  });
  const skills = [];
  for (const file of manifest.files) {
    const match = /^(?:workers\/([^/]+)\/)?skills\/([^/]+)\/SKILL\.md$/.exec(
      file.path,
    );
    if (match)
      skills.push({
        name: match[2]!,
        worker: match[1] ?? "",
        body: documentFor(file.path, source.read(file.path)).body.trim(),
      });
  }
  const scorer = taskScorerFile(manifest);
  if (scorer && manifest.scorer) {
    values.rubric = manifest.scorer.rubric;
    values.passing = String(manifest.scorer.passingScore);
    values.scorerModel = manifest.scorer.model;
  }
  return {
    values,
    execution: manifest.execution,
    components: manifest.components,
    stages,
    start: blueprint.start,
    branched:
      Array.isArray(blueprint.start) ||
      stages.some(
        (s) =>
          s.start || s.offPath || (s.kind !== "review" && Array.isArray(s.to)),
      ),
    entryOptions: entryOptions(manifest),
    automations: manifest.automations ?? [],
    repositories: [manifest.repository],
    workerRepositories: Object.fromEntries(
      Object.entries(manifest.workers).map(([name, w]) => [
        name,
        documentFor(w.file, source.read(w.file)).doc.toJS().requiredRepos ?? [],
      ]),
    ),
    workers: Object.entries(manifest.workers).map(([name, w]) => {
      const assigned = stages.findIndex((stage) => stage.worker === name);
      const prefix = assigned < 0 ? "worker." + name + "." : assigned + ".";
      if (assigned < 0) {
        const { doc, instructions } = workerFields(w.file, w.body);
        const settings = modelFields(doc, false);
        values[prefix + "harness"] = settings.harness;
        values[prefix + "model"] = settings.model;
        values[prefix + "reasoning"] = settings.reasoning;
        values[prefix + "fallback"] =
          doc.getIn(["harness", "model"]) === "" ? "codex" : "inherit";
        values[prefix + "instructions"] = instructions;
      }
      const policy = manifest.execution?.workers[name];
      if (policy)
        values[prefix + "runner"] = policy.inherited
          ? ""
          : (policy.runner ?? "");
      const origin = manifest.components?.origins.find(
        (o) => o.file === w.file,
      );
      const servers = "mcp" in w ? w.mcp : undefined;
      return {
        name,
        role: w.role,
        file: w.file,
        prefix,
        ...(servers
          ? {
              mcp: servers.map((m) => ({
                name: m.name,
                transport: m.transport,
                command: m.command ?? null,
                args: m.args,
                url: m.url ?? null,
                tools: m.tools,
                secrets: m.secrets,
                digest: m.digest,
                inherited: !/^---[\s\S]*?^mcpServers:/m.test(
                  resolved.effective.read(w.file),
                ),
              })),
            }
          : {}),
        ...(origin
          ? {
              shared: {
                ...origin,
                body: w.body,
                harness: w.harness,
                local: resolved.source.files.has(w.file),
              },
            }
          : {}),
      };
    }),
    skills,
    scorer,
    checks: settings.checks,
    routes: blueprint.stages.at(-1)!.to,
    gateOutput: blueprint.stages.at(-1)!.gates!.disposition!.outputs,
    scorerName: manifest.scorer?.name,
    scorerRate: manifest.scorer?.samplingRate,
  };
}

function updateModel(
  doc: ReturnType<typeof parseDocument>,
  prefix: string[],
  model: string,
  reasoning: string,
  fallback = "inherit",
  harness = "",
) {
  const defaults = !!prefix.length;
  requireState(
    fallback === "inherit" || fallback === "codex",
    "Choose the factory model or Codex default.",
  );
  requireState(
    [
      "off",
      "minimal",
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      ...(defaults ? [] : ["inherit"]),
    ].includes(reasoning),
    "Choose a supported reasoning level.",
  );
  const h = [...prefix, "harness"];
  doc.deleteIn([...prefix, "model"]);
  if (harness) doc.setIn([...h, "type"], harness);
  else if (doc.hasIn([...h, "type"])) doc.deleteIn([...h, "type"]);
  if (model.trim() || defaults || fallback === "codex")
    doc.setIn([...h, "model"], model.trim());
  else if (doc.hasIn([...h, "model"])) doc.deleteIn([...h, "model"]);
  if (reasoning === "inherit") {
    if (doc.hasIn([...h, "reasoningLevel"]))
      doc.deleteIn([...h, "reasoningLevel"]);
  } else
    doc.setIn([...h, "reasoningLevel"], reasoning === "off" ? null : reasoning);
  const override = doc.getIn(h, true);
  if (!defaults && isMap(override) && !override.items.length) doc.deleteIn(h);
}

function bodyText(text: string, value: string) {
  requireState(value.trim(), "Instructions and prompts cannot be empty.");
  return text.replace(
    /^(---[ \t]*\r?\n[\s\S]*?^---[ \t]*\r?\n)[\s\S]*$/m,
    (_all, header) => header + value.trim() + "\n",
  );
}

function updateWorkflow(
  doc: ReturnType<typeof parseDocument>,
  form: ReturnType<typeof project>,
  operation: unknown,
  put: (path: string, value: string | null) => void,
) {
  requireState(
    operation && typeof operation === "object",
    "Choose a workflow action.",
  );
  const {
    kind,
    stage,
    worker,
    name,
    prompt,
    instructions,
    model,
    reasoning,
    fallback,
  } = operation as Record<string, unknown>;
  const index = form.stages.findIndex((s) => s.name === stage);
  const current = form.stages[index];
  if (kind === "deleteWorker") {
    const target = form.workers.find((w) => w.name === name);
    requireState(
      target &&
        target.name !== form.stages[0]!.worker &&
        target.role !== "foreman",
      "Keep the factory foreman.",
    );
    const used = form.stages.filter((s) => s.worker === name);
    if (used.length) {
      const replacement = form.workers.find((w) => w.name === worker);
      requireState(
        replacement && replacement !== target,
        "Choose a replacement worker.",
      );
      for (const stage of used)
        doc.setIn([...stage.path, "worker"], replacement.name);
    }
    put(target.file, null);
    for (const skill of form.skills.filter((s) => s.worker === name))
      put(
        "workers/" + target.name + "/skills/" + skill.name + "/SKILL.md",
        null,
      );
    return;
  }
  const standalone = kind === "newWorker";
  requireState(current || standalone, "Select an existing stage.");
  if (kind === "gates" && current) {
    const gates = (operation as Record<string, unknown>).gates;
    requireState(Array.isArray(gates), "Provide an ordered list of gates.");
    const path = [...current.path, "gates"];
    const map = new YAMLMap();
    const names = new Set<string>();
    for (const g of gates) {
      requireState(
        g &&
          typeof g.name === "string" &&
          g.name.trim() &&
          g.name !== "disposition" &&
          !names.has(g.name) &&
          typeof g.prompt === "string" &&
          g.prompt.trim() &&
          typeof g.outputs === "string" &&
          g.outputs.trim() &&
          (g.when === undefined ||
            (typeof g.when === "string" && g.when.trim())),
        "Use unique names, prompts and expected outputs. Keep disposition reserved.",
      );
      names.add(g.name);
      map.set(
        g.name,
        doc.createNode({
          prompt: g.prompt,
          outputs: g.outputs,
          ...(g.when ? { when: g.when } : {}),
        }),
      );
    }
    if (current.kind === "review")
      map.set("disposition", doc.getIn([...path, "disposition"], true));
    if (map.items.length) doc.setIn(path, map);
    else doc.deleteIn(path);
    return;
  }
  if (kind === "routes" && current) {
    const to = (operation as Record<string, unknown>).to;
    requireState(
      current.kind !== "review" &&
        (typeof to === "string" ||
          (Array.isArray(to) &&
            to.length &&
            to.every(
              (e) =>
                e &&
                typeof e.stage === "string" &&
                typeof e.when === "string" &&
                e.when.trim() &&
                Object.keys(e).every((k) => k === "when" || k === "stage"),
            ))),
      "Choose a stage and provide a condition for each route.",
    );
    doc.setIn([...current.path, "to"], doc.createNode(to));
    return;
  }
  if (form.branched)
    requireState(
      !["insert", "remove", "moveAfter"].includes(String(kind)),
      "Edit the routes or use Source to restructure this graph.",
    );
  const path = ["blueprint", "stages"];
  const setTarget = (from: string, to: string) =>
    doc.setIn([...path, from, "to"], to);
  if (current && kind === "moveAfter") {
    const from = form.stages.findIndex((s) => s.name === name);
    const moved = form.stages[from];
    const next = form.stages[index + 1];
    requireState(
      moved?.kind === "analysis" && next && moved !== current && moved !== next,
      "Choose a different reporting stage and keep Review last.",
    );
    setTarget(form.stages[from - 1]!.name, form.stages[from + 1]!.name);
    setTarget(current.name, moved.name);
    setTarget(moved.name, next.name);
    const stages = doc.getIn(path, true);
    if (isMap(stages)) {
      const locate = (id: string) =>
        stages.items.findIndex((pair) => String(pair.key) === id);
      const [pair] = stages.items.splice(locate(moved.name), 1);
      stages.items.splice(locate(current.name) + 1, 0, pair!);
    }
    return;
  }
  if (current && kind === "remove") {
    requireState(
      current.kind === "analysis",
      "Scope, Build and Review are required.",
    );
    setTarget(form.stages[index - 1]!.name, form.stages[index + 1]!.name);
    doc.deleteIn([...path, current.name]);
    return;
  }
  if (current && (kind === "assign" || kind === "insert")) {
    requireState(
      typeof worker === "string" && form.workers.some((w) => w.name === worker),
      "Select an existing worker.",
    );
    if (kind === "assign") {
      doc.setIn([...current.path, "worker"], worker);
      return;
    }
    const next = form.stages[index + 1];
    requireState(next, "Insert a stage before Review.");
    requireState(
      typeof name === "string" &&
        /^[a-z][a-z0-9_-]{0,63}$/.test(name) &&
        ![
          "start",
          "end",
          "foreman",
          "build",
          "decision",
          "scope",
          "review",
        ].includes(name) &&
        !form.stages.some((s) => s.name.toLowerCase() === name),
      "Choose a unique stage name beginning with a lowercase letter.",
    );
    requireState(
      typeof prompt === "string" && prompt.trim(),
      "Write a stage prompt.",
    );
    setTarget(current.name, name);
    doc.setIn(
      [...path, name],
      doc.createNode({ worker, prompt: prompt.trim(), to: next.name }),
    );
    const stages = doc.getIn(path, true);
    if (isMap(stages)) {
      const pos = stages.items.findIndex(
        (pair) => String(pair.key) === current.name,
      );
      stages.items.splice(pos + 1, 0, stages.items.pop()!);
    }
    return;
  }
  requireState(
    standalone || (kind === "create" && current?.kind !== "scope"),
    "Keep the original foreman for Scope.",
  );
  requireState(
    typeof name === "string" &&
      /^[a-z0-9][a-z0-9_-]{0,63}$/.test(name) &&
      !form.workers.some((w) => w.name.toLowerCase() === name),
    "Choose a distinct lowercase worker name.",
  );
  requireState(
    typeof instructions === "string" && instructions.trim(),
    "Write worker instructions.",
  );
  requireState(
    typeof model === "string" &&
      typeof reasoning === "string" &&
      typeof fallback === "string",
    "Choose a worker model and thinking level.",
  );
  const role = standalone
    ? (operation as Record<string, unknown>).role
    : current?.kind === "build"
      ? "implement"
      : current?.kind === "review"
        ? "review"
        : "custom";
  requireState(
    role === "implement" || role === "review" || role === "custom",
    "Choose a worker role.",
  );
  const workerDoc = parseDocument(stringify({ workerRole: role }));
  updateModel(workerDoc, [], model, reasoning, fallback);
  put(
    "workers/" + name + "/worker.md",
    "---\n" + workerDoc.toString() + "---\n" + instructions.trim() + "\n",
  );
  if (!standalone && current) doc.setIn([...current.path, "worker"], name);
}

function changeFiles(
  resolved: Prepared,
  form: ReturnType<typeof project>,
  changes: Values,
  skills: SkillChange[],
  workflow: unknown,
) {
  const out = new Map<string, string | null>();
  const put = (path: string, value: string | null) => {
    requireState(
      resolved.source.files.has(path) || !resolved.effective.files.has(path),
      "Add a local override to change a shared component.",
    );
    requireState(
      !out.has(path) || out.get(path) === value,
      "Two edits target the same file. Edit the shared source in YAML.",
    );
    out.set(path, value);
  };
  const changed = (key: string) =>
    Object.hasOwn(changes, key) && changes[key] !== form.values[key];
  const val = (key: string) => changes[key] ?? form.values[key]!;
  for (const [key, value] of Object.entries(changes))
    requireState(
      Object.hasOwn(form.values, key) && typeof value === "string",
      "Choose an editable factory field.",
    );
  const read = (path: string) => {
    const source = resolved.source.files.get(path);
    requireState(
      source,
      "This shared definition is read-only. Add a local override to edit it.",
    );
    return source.toString("utf8");
  };
  if (
    form.components?.origins.some(
      (o) =>
        o.file === rootFile &&
        o.parents.some((p) => p.startsWith("blueprints/")),
    )
  ) {
    requireState(
      !workflow &&
        !Object.keys(changes).some(
          (key) =>
            changed(key) &&
            (/^[0-9]+\.(inputs|outputs|prompt)$/.test(key) || key === "gate"),
        ),
      "Edit the shared blueprint at its source. Local worker overrides remain editable.",
    );
  }
  const root = documentFor(rootFile, read(rootFile));
  const { doc } = root;
  let dirty = false;
  if (changed("name")) {
    requireState(val("name").trim(), "Enter a factory name.");
    doc.set("name", val("name").trim());
    dirty = true;
  }
  if (changed("model") || changed("reasoning") || changed("harness")) {
    updateModel(
      doc,
      [doc.has("agentDefaults") ? "agentDefaults" : "workerDefaults"],
      val("model"),
      val("reasoning"),
      "inherit",
      val("harness"),
    );
    dirty = true;
  }
  for (const [key, prop] of [
    ["attempts", "maxAttempts"],
    ["threshold", "shadowThreshold"],
    ["sampling", "shadowSamplingRate"],
  ] as const) {
    if (!changed(key)) continue;
    if (!doc.has("x-herdr")) doc.set("x-herdr", doc.createNode({ version: 1 }));
    const n = val(key).trim();
    if (key === "threshold" && !n) doc.deleteIn(["x-herdr", prop]);
    else {
      requireState(
        n && Number.isFinite(Number(n)),
        "Enter a number for " + prop + ".",
      );
      doc.setIn(["x-herdr", prop], Number(n));
    }
    dirty = true;
  }
  const removing =
    workflow &&
    typeof workflow === "object" &&
    "kind" in workflow &&
    workflow.kind === "deleteWorker" &&
    "name" in workflow
      ? form.workers.find((w) => w.name === workflow.name)
      : undefined;
  const subjects = [
    ...form.stages.map((stage, index) => ({
      file: stage.file,
      prefix: index + ".",
    })),
    ...form.workers.filter((w) => w.prefix.startsWith("worker.")),
  ];
  for (const { file, prefix } of subjects) {
    if (file === removing?.file) continue;
    const fields = ["model", "reasoning", "fallback", "harness"].some((k) =>
      changed(prefix + k),
    );
    const instructions = changed(prefix + "instructions");
    const assignment = changed(prefix + "runner");
    if (fields || instructions || assignment) {
      const original = read(file);
      let content = original;
      if (fields || assignment) {
        const worker = documentFor(file, original);
        if (assignment) {
          const runner = val(prefix + "runner");
          if (runner) worker.doc.set("runner", runner);
          else worker.doc.delete("runner");
        }
        if (fields)
          updateModel(
            worker.doc,
            [],
            val(prefix + "model"),
            val(prefix + "reasoning"),
            val(prefix + "fallback"),
            val(prefix + "harness"),
          );
        content = worker.write();
      }
      put(
        file,
        instructions
          ? bodyText(content, val(prefix + "instructions"))
          : content,
      );
    }
  }
  for (const [index, stage] of form.stages.entries()) {
    const prefix = index + ".";
    for (const field of ["inputs", "outputs"])
      if (changed(prefix + field)) {
        const path = [...stage.path, field];
        const value = val(prefix + field).trim();
        if (value) doc.setIn(path, value);
        else doc.deleteIn(path);
        dirty = true;
      }
    if (changed(prefix + "prompt")) {
      requireState(!stage.start, "Edit prompts inside the nested scope.");
      const prompt = val(prefix + "prompt");
      requireState(prompt.trim(), "Enter a stage prompt.");
      if (stage.promptFile) {
        requireState(
          /\.(md|markdown)$/i.test(stage.promptFile),
          "Edit this prompt in its original source directory.",
        );
        put(stage.promptFile, prompt);
      } else {
        doc.setIn([...stage.path, "prompt"], prompt);
        dirty = true;
      }
    }
  }
  if (changed("gate")) {
    requireState(val("gate").trim(), "Enter an owner decision prompt.");
    doc.setIn(
      [
        "blueprint",
        "stages",
        form.stages.at(-1)!.name,
        "gates",
        "disposition",
        "prompt",
      ],
      val("gate"),
    );
    dirty = true;
  }
  if (form.scorer && ["rubric", "passing", "scorerModel"].some(changed)) {
    const file = form.scorer;
    let content = read(file);
    if (changed("passing") || changed("scorerModel")) {
      const scorer = documentFor(file, content);
      if (changed("passing")) {
        requireState(
          val("passing").trim() && Number.isFinite(Number(val("passing"))),
          "Enter a numeric passing score.",
        );
        scorer.doc.set("passingScore", Number(val("passing")));
      }
      if (changed("scorerModel"))
        scorer.doc.set("model", val("scorerModel").trim());
      content = scorer.write();
    }
    put(file, changed("rubric") ? bodyText(content, val("rubric")) : content);
  }
  if (workflow !== undefined) {
    const before = root.write();
    updateWorkflow(doc, form, workflow, put);
    dirty ||= root.write() !== before;
  }
  if (dirty) put(rootFile, root.write());
  for (const skill of skills) {
    requireState(
      skill &&
        typeof skill.name === "string" &&
        typeof skill.worker === "string" &&
        (skill.worker === "" ||
          form.workers.some((w) => w.name === skill.worker)),
      "Select a worker or a shared skill.",
    );
    if (removing && skill.worker === removing.name) continue;
    const existing = form.skills.some(
      (s) => s.worker === skill.worker && s.name === skill.name,
    );
    requireState(
      !skill.fresh || !existing,
      "Choose a distinct name for each skill in this folder.",
    );
    requireState(
      existing || /^[a-z0-9][a-z0-9_-]{0,63}$/.test(skill.name),
      "Use a lowercase skill name with letters, numbers, dashes or underscores.",
    );
    const path =
      (skill.worker ? "workers/" + skill.worker + "/" : "") +
      "skills/" +
      skill.name +
      "/SKILL.md";
    requireState(
      !out.has(path),
      "Choose a distinct name for each skill in this folder.",
    );
    if (skill.body === null) {
      requireState(existing, "Select an existing skill to remove.");
      put(path, null);
    } else {
      requireState(
        typeof skill.body === "string" && skill.body.trim(),
        "Write instructions for " + skill.name + ".",
      );
      put(
        path,
        existing
          ? bodyText(read(path), skill.body)
          : "---\n" +
              stringify({ name: skill.name }) +
              "---\n" +
              skill.body.trim() +
              "\n",
      );
    }
  }
  return out;
}

export function visualFactory(store: Store, input: Record<string, unknown>) {
  const draft = { ...input, mode: "edit" };
  const before = prepareDraft(store, draft, false);
  if (!before.resolved) return { diagnostic: before.diagnostic };
  const form = project(before.resolved);
  const { changes, skills } = input;
  requireState(
    changes &&
      typeof changes === "object" &&
      !Array.isArray(changes) &&
      Array.isArray(skills),
    "Supply visual changes and skill edits.",
  );
  if (
    input.workflow === undefined &&
    !Object.keys(changes).length &&
    !skills.length
  )
    return { form };
  const output = changeFiles(
    before.resolved,
    form,
    changes as Values,
    skills,
    input.workflow,
  );
  const edits = new Map(
    (input.edits as Edit[]).map((e) => [e.path, e.content]),
  );
  const pinned = applyDraft(store, { ...input, edits: [] }).files;
  for (const [path, content] of output) {
    if ((pinned.get(path)?.toString("utf8") ?? null) === content)
      edits.delete(path);
    else edits.set(path, content);
  }
  const updated = [...edits].map(([path, content]) => ({ path, content }));
  const after = prepareDraft(store, { ...draft, edits: updated }, false);
  if (!after.resolved) return { diagnostic: after.diagnostic };
  return { form: project(after.resolved), edits: updated };
}

type Doc = ReturnType<typeof parseDocument>;

function valueAt(doc: Doc, path: string[]): unknown {
  let value: unknown = doc.toJS();
  for (const key of path)
    value =
      value && typeof value === "object"
        ? (value as Record<string, unknown>)[key]
        : undefined;
  return value;
}

function pruneSecrets(doc: Doc, at: string[]) {
  const left = Object.values(
    (valueAt(doc, [...at, "mcpServers"]) ?? {}) as Record<
      string,
      { url?: string; "x-herdr-auth"?: { secret?: string } }
    >,
  );
  if (left.some((e) => !e.url)) return;
  const keep = new Set(left.flatMap((e) => e["x-herdr-auth"]?.secret ?? []));
  const current = (valueAt(doc, [...at, "secrets"]) as string[]) ?? [];
  const next = current.filter((x) => keep.has(x));
  if (next.length === current.length) return;
  if (next.length) doc.setIn([...at, "secrets"], next);
  else doc.deleteIn([...at, "secrets"]);
}

function addSecrets(doc: Doc, at: string[], wanted: string[]) {
  if (!wanted.length) return;
  const current = (valueAt(doc, [...at, "secrets"]) as string[]) ?? [];
  doc.setIn([...at, "secrets"], [...new Set([...current, ...wanted])]);
}

export function mcpFactoryEdit(store: Store, input: Record<string, unknown>) {
  const draft = { ...input, mode: "edit" };
  const before = prepareDraft(store, draft, false);
  if (!before.resolved) return { diagnostic: before.diagnostic };
  const { name, remove, everywhere } = input;
  requireState(
    typeof name === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(name),
    "Name the server with letters, digits, dashes or underscores.",
  );
  const manifest = before.resolved.manifest;
  const listed = Array.isArray(input.workers)
    ? input.workers
    : typeof input.worker === "string"
      ? [input.worker]
      : [];
  const defaults = input.defaults === true;
  const workers = everywhere
    ? Object.keys(manifest.workers)
    : listed.filter((w): w is string => typeof w === "string");
  requireState(
    defaults || everywhere || workers.length,
    "Choose at least one worker.",
  );
  for (const w of workers)
    requireState(manifest.workers[w], "Choose a worker in this factory.");
  const edits = new Map(
    (input.edits as Edit[]).map((e) => [e.path, e.content]),
  );
  const read = (file: string) =>
    edits.get(file) ??
    before.resolved!.source.files.get(file)?.toString("utf8") ??
    null;
  const rootText = read(rootFile) ?? before.resolved.effective.read(rootFile);
  const root = documentFor(rootFile, rootText);
  const key = root.doc.has("agentDefaults")
    ? "agentDefaults"
    : "workerDefaults";
  const inheritedServers = root.doc.getIn([key, "mcpServers"]);
  const inheritedSecrets = root.doc.getIn([key, "secrets"]);
  let entry = input.entry;
  let secrets = ((input.secrets as string[] | undefined) ?? []).slice();
  if (!remove && entry === undefined) {
    const found = Object.values(manifest.workers)
      .flatMap((w) => w.mcp ?? [])
      .find((s) => s.name === name);
    requireState(found, "No worker uses an MCP server named " + name + ".");
    const fromDefaults = isMap(inheritedServers)
      ? inheritedServers.get(name, true)
      : undefined;
    let node: unknown = fromDefaults;
    for (const w of Object.values(manifest.workers)) {
      if (node) break;
      const text = read(w.file);
      if (text === null) continue;
      const servers = documentFor(w.file, text).doc.get("mcpServers");
      if (isMap(servers) && servers.has(name)) node = servers.get(name, true);
    }
    requireState(node, "No worker uses an MCP server named " + name + ".");
    entry = (node as { toJSON(): unknown }).toJSON();
    secrets = found.url ? [] : found.secrets;
  }
  if (!remove)
    requireState(
      entry && typeof entry === "object" && !Array.isArray(entry),
      "Supply the server entry.",
    );
  const auth = (
    entry as { "x-herdr-auth"?: { secret?: string } } | undefined
  )?.["x-herdr-auth"]?.secret;
  const wanted = [...new Set([...secrets, ...(auth ? [auth] : [])])];
  const change = (doc: Doc, at: string[]) => {
    const path = [...at, "mcpServers"];
    if (remove) {
      const servers = doc.getIn(path);
      if (!isMap(servers) || !servers.has(name)) return false;
      servers.delete(name);
      pruneSecrets(doc, at);
      return true;
    }
    if (!isMap(doc.getIn(path))) doc.setIn(path, new YAMLMap());
    (doc.getIn(path) as YAMLMap).set(name, doc.createNode(entry));
    addSecrets(doc, at, wanted);
    return true;
  };
  let rootChanged = false;
  if (defaults || (remove && everywhere)) {
    rootChanged = change(root.doc, [key]);
    const servers = root.doc.getIn([key, "mcpServers"]);
    if (isMap(servers) && !servers.items.length)
      root.doc.deleteIn([key, "mcpServers"]);
    const block = root.doc.get(key);
    if (isMap(block) && !block.items.length) root.doc.delete(key);
  }
  if (rootChanged) edits.set(rootFile, root.write());
  for (const worker of workers) {
    const file = manifest.workers[worker]!.file;
    const text = read(file);
    if (text === null) {
      if (everywhere) continue;
      requireState(
        false,
        "This shared worker is read-only. Add a local override to edit it.",
      );
    }
    const part = documentFor(file, text!);
    const doc = part.doc;
    if (!doc.has("mcpServers")) {
      if (everywhere) continue;
      doc.set(
        "mcpServers",
        isMap(inheritedServers) ? inheritedServers.clone() : new YAMLMap(),
      );
      if (!doc.has("secrets") && inheritedSecrets)
        doc.set(
          "secrets",
          (inheritedSecrets as YAMLMap).clone?.() ?? inheritedSecrets,
        );
    }
    if (!change(doc, []) && !doc.has("mcpServers")) continue;
    const servers = doc.get("mcpServers");
    if (
      isMap(servers) &&
      !servers.items.length &&
      !isMap(root.doc.getIn([key, "mcpServers"]))
    )
      doc.delete("mcpServers");
    edits.set(file, part.write());
  }
  const updated = [...edits].map(([path, content]) => ({ path, content }));
  const after = prepareDraft(store, { ...draft, edits: updated }, false);
  if (!after.resolved) return { diagnostic: after.diagnostic, edits: updated };
  return { form: project(after.resolved), edits: updated };
}
