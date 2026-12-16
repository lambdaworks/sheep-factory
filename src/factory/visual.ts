import { isMap, parseDocument, stringify } from "yaml";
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
      const yaml = doc.toString({ lineWidth: 0 });
      return front ? "---\n" + yaml + "---\n" + body : yaml;
    },
  };
}

function modelFields(doc: ReturnType<typeof parseDocument>, defaults: boolean) {
  const prefix = defaults ? ["workerDefaults"] : [];
  const h = [...prefix, "harness"];
  const model = doc.getIn([...prefix, "model"]);
  const reasoning = doc.getIn([...h, "reasoningLevel"]);
  return {
    model: String(model ?? doc.getIn([...h, "model"]) ?? ""),
    reasoning:
      reasoning === undefined && model == null && !defaults
        ? "inherit"
        : String(reasoning || "off"),
  };
}

function project(resolved: Prepared) {
  const { manifest, source } = resolved;
  const { settings, blueprint } = manifest;
  const root = documentFor(rootFile, source.read(rootFile)).doc;
  const values: Values = {
    ...modelFields(root, true),
    name: manifest.name,
    attempts: String(settings.maxAttempts),
    threshold: String(settings.shadowThreshold ?? ""),
    sampling: String(settings.shadowSamplingRate ?? 100),
    gate: blueprint.stages[2]!.gates!.disposition!.prompt,
  };
  const stages = blueprint.stages.map((stage, index) => {
    const worker = manifest.workers[stage.worker]!;
    const { doc } = documentFor(worker.file, source.read(worker.file));
    const config = modelFields(doc, false);
    const file = root.getIn([
      "blueprint",
      "stages",
      stage.name,
      "prompt",
      "file",
    ]);
    values[index + ".model"] = config.model;
    values[index + ".fallback"] =
      doc.getIn(["harness", "model"]) === "" ? "codex" : "inherit";
    values[index + ".reasoning"] = config.reasoning;
    values[index + ".instructions"] = worker.body;
    values[index + ".prompt"] = stage.prompt;
    return {
      name: stage.name,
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
  const scorer = manifest.files.find((f) =>
    /^scorers\/[^/]+\/scorer\.md$/.test(f.path),
  )?.path;
  if (scorer && manifest.scorer) {
    values.rubric = manifest.scorer.rubric;
    values.passing = String(manifest.scorer.passingScore);
    values.scorerModel = manifest.scorer.model;
  }
  return {
    values,
    stages,
    skills,
    scorer,
    checks: settings.checks,
    routes: blueprint.stages[2]!.to,
    gateOutput: blueprint.stages[2]!.gates!.disposition!.outputs,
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
      ...(defaults ? [] : ["inherit"]),
    ].includes(reasoning),
    "Choose a supported reasoning level.",
  );
  const h = [...prefix, "harness"];
  doc.deleteIn([...prefix, "model"]);
  if (defaults) doc.setIn([...h, "type"], "codex");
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

function changeFiles(
  resolved: Prepared,
  form: ReturnType<typeof project>,
  changes: Values,
  skills: SkillChange[],
) {
  const out = new Map<string, string | null>();
  const put = (path: string, value: string | null) => {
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
  const read = (path: string) =>
    resolved.source.files.get(path)!.toString("utf8");
  const root = documentFor(rootFile, read(rootFile));
  const { doc } = root;
  let dirty = false;
  if (changed("name")) {
    requireState(val("name").trim(), "Enter a factory name.");
    doc.set("name", val("name").trim());
    dirty = true;
  }
  if (changed("model") || changed("reasoning")) {
    updateModel(doc, ["workerDefaults"], val("model"), val("reasoning"));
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
  for (const [index, stage] of form.stages.entries()) {
    const prefix = index + ".";
    const fields = ["model", "reasoning", "fallback"].some((k) =>
      changed(prefix + k),
    );
    const instructions = changed(prefix + "instructions");
    if (fields || instructions) {
      const original = read(stage.file);
      let content = original;
      if (fields) {
        const worker = documentFor(stage.file, original);
        updateModel(
          worker.doc,
          [],
          val(prefix + "model"),
          val(prefix + "reasoning"),
          val(prefix + "fallback"),
        );
        content = worker.write();
      }
      put(
        stage.file,
        instructions
          ? bodyText(content, val(prefix + "instructions"))
          : content,
      );
    }
    if (changed(prefix + "prompt")) {
      const prompt = val(prefix + "prompt");
      requireState(prompt.trim(), "Enter a stage prompt.");
      if (stage.promptFile) {
        requireState(
          /\.(md|markdown)$/i.test(stage.promptFile),
          "Edit this prompt in its original source directory.",
        );
        put(stage.promptFile, prompt);
      } else {
        doc.setIn(["blueprint", "stages", stage.name, "prompt"], prompt);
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
        form.stages[2]!.name,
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
  if (dirty) put(rootFile, root.write());
  for (const skill of skills) {
    requireState(
      skill &&
        typeof skill.name === "string" &&
        typeof skill.worker === "string" &&
        (skill.worker === "" ||
          form.stages.some((s) => s.worker === skill.worker)),
      "Select a worker or a shared skill.",
    );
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
  if (!Object.keys(changes).length && !skills.length) return { form };
  const output = changeFiles(before.resolved, form, changes as Values, skills);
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
