import { stringify } from "yaml";
import { hash } from "../digest.ts";
import {
  mapping,
  markdown,
  invalid,
  rootFile,
  unsupported,
  validateSchema,
  type Source,
} from "./source.ts";
import { overrideParent, resourceSchema } from "./resources.ts";
import {
  componentFile,
  plain,
  selectSources,
  type Library,
} from "./selections.ts";
import {
  sourceId,
  unresolved,
  type Remote,
  type Kind,
  type Components,
  type Access,
} from "./shared-source.ts";

type Fields = Record<string, unknown>;
type Part = { meta: Fields; body: string; parents: string[]; params: Fields };
const empty = (): Part => ({ meta: {}, body: "", parents: [], params: {} });
const list = (v: unknown) =>
  v === undefined ? [] : Array.isArray(v) ? v : [v];
const isMap = (v: unknown): v is Fields =>
  !!v && typeof v === "object" && !Array.isArray(v);
function document(file: string, text: string) {
  return file.endsWith(".md")
    ? markdown(file, text, true)
    : { meta: mapping(file, text), body: "" };
}

function inherit(
  file: string,
  kind: Kind,
  base: Part,
  local: Fields,
  body: string,
): Part {
  const meta = { ...base.meta, ...local };
  delete meta.extends;
  const params = { ...base.params };
  if (kind === "settings") {
    if ("workerDefaults" in local) delete meta.agentDefaults;
    if ("agentDefaults" in local) delete meta.workerDefaults;
  }
  if ("model" in local && !("harness" in local)) delete meta.harness;
  if ("harness" in local && !("model" in local)) {
    delete meta.model;
    const before = base.meta.harness,
      next = local.harness;
    if (
      kind === "workers" &&
      isMap(before) &&
      isMap(next) &&
      (!next.type || before.type === next.type)
    )
      meta.harness = { ...before, ...next };
  }
  if (kind === "workers" && base.parents.length) {
    if (local.params !== undefined && !isMap(local.params))
      invalid(file, "/params", "Supply a mapping of text parameters.");
    Object.assign(params, local.params);
    delete meta.params;
    if (body) params.additional_instructions = body;
    body = base.body;
  }
  if (kind === "automations") {
    if ("worker" in local && !("stage" in local)) delete meta.stage;
    if ("stage" in local && !("worker" in local)) delete meta.worker;
  }
  return { meta, body: body || base.body, parents: [...base.parents], params };
}

function prompt(file: string, body: string, params: Fields) {
  const used = new Set<string>();
  let remaining = 1048576;
  function insert(text: string) {
    remaining -= Buffer.byteLength(text);
    if (remaining < 0)
      unsupported(file, "/params", "Keep the expanded prompt within 1 MiB.");
    return text;
  }
  const result = body.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, key: string) => {
    used.add(key);
    const value = Object.hasOwn(params, key) ? params[key] : undefined;
    if (value === undefined && key === "additional_instructions") return "";
    if (typeof value === "string" && value.length) return insert(value);
    if (
      isMap(value) &&
      typeof value.text === "string" &&
      Object.keys(value).length === 1
    )
      return insert(value.text);
    invalid(file, "/params/" + key, "Supply a text value for " + key + ".");
  });
  for (const key of Object.keys(params))
    if (!used.has(key))
      invalid(
        file,
        "/params/" + key,
        "The shared prompt has no " + key + " text slot.",
      );
  return result.trim();
}

export function expand(source: Source, access: Access) {
  const root = mapping(rootFile, source.read(rootFile));
  validateSchema(rootFile, "factory", root);
  const forges = (root.codeForges ?? []) as string[];
  const libs = selectSources(source, forges, access);
  if (!libs.length) return;
  const tree = source.expanded();
  const origins: Components["origins"] = [];
  const extended = new Set<string>();
  const direct = new Set<string>();
  const visiting = new Set<string>();
  const cache = new Map<string, Part>();

  function reference(file: string, kind: Kind, ref: unknown, scope?: Library) {
    let name: string, lib: Library | undefined;
    if (typeof ref === "string") {
      if (ref.startsWith("warp/") || ref.startsWith("team/"))
        unresolved(
          file,
          "/extends",
          "Hosted components are unavailable. Select a Git export.",
        );
      if (scope) {
        lib = scope;
        name = plain(file, ref);
      } else {
        const slash = ref.indexOf("/");
        if (slash <= 0)
          unresolved(
            file,
            "/extends",
            "Choose an import alias and component name.",
          );
        lib = libs.find((l) => l.info.alias === ref.slice(0, slash));
        name = plain(file, ref.slice(slash + 1));
      }
    } else if (
      isMap(ref) &&
      typeof ref.name === "string" &&
      (typeof ref.source === "string" ||
        (isMap(ref.source) &&
          typeof ref.source.owner === "string" &&
          typeof ref.source.repo === "string"))
    ) {
      const id = sourceId(file, ref.source as Remote, forges);
      const matches = libs.filter(
        (l) =>
          l.info.identity === id.identity &&
          l.info.ref === id.ref &&
          l.info.path === (ref.path ?? ""),
      );
      if (matches.length !== 1)
        unresolved(
          file,
          "/extends",
          "Select exactly one import for " +
            id.identity +
            " and its ref and path.",
        );
      lib = matches[0];
      name = plain(file, ref.name);
    } else invalid(file, "/extends", "Choose a shared component by name.");
    if (!lib)
      unresolved(
        file,
        "/extends",
        "Unknown import alias for " + String(ref) + ".",
      );
    const path =
      lib.selected.get(kind)?.get(name) ??
      (scope === lib ? componentFile(kind, name) : undefined);
    if (!path || !lib.paths.includes(path))
      unresolved(
        file,
        "/extends",
        "Select " + kind + "/" + name + " from " + lib.info.alias + ".",
      );
    const key = kind + "/" + lib.info.alias + "/" + name;
    if (visiting.has(key) || visiting.size >= 40)
      invalid(
        file,
        "/extends",
        "Cyclic or too deep inheritance at " + key + ".",
      );
    const cached = cache.get(key);
    if (cached) return structuredClone(cached);
    if (
      kind === "workers" &&
      lib.paths.some((p) => p.startsWith("workers/" + name + "/skills/"))
    )
      unsupported(
        lib.info.file,
        "/workers",
        "Select standalone shared skills separately or add skills to the local worker.",
      );
    visiting.add(key);
    const { meta, body } = document(path, lib.read(path));
    if (kind === "blueprints") expandGraph(meta, lib, path);
    else qualify(meta, lib);
    const value =
      kind === "blueprints"
        ? { meta, body, parents: [], params: {} }
        : resolvePart(path, kind, meta, body, lib);
    value.parents.push(key);
    const schema = resourceSchema(path);
    if (schema) validateSchema(path, schema, value.meta);
    visiting.delete(key);
    cache.set(key, value);
    return structuredClone(value);
  }

  function resolvePart(
    file: string,
    kind: Kind,
    meta: Fields,
    body: string,
    scope?: Library,
  ) {
    let base = empty();
    const parents = list(meta.extends);
    if (meta.extends !== undefined && !parents.length)
      invalid(file, "/extends", "Choose at least one parent.");
    if (kind !== "settings" && Array.isArray(meta.extends))
      invalid(file, "/extends", "Choose one parent component.");
    for (const parent of parents) {
      const part = reference(file, kind, parent, scope);
      if (kind === "settings") {
        const combined = inherit(file, kind, base, part.meta, "");
        combined.parents.push(...part.parents);
        base = combined;
      } else base = part;
    }
    return inherit(file, kind, base, meta, body);
  }

  function qualify(meta: Fields, lib: Library) {
    const qualifyName = (kind: Kind, v: unknown) => {
      if (typeof v !== "string") return v;
      plain(lib.info.file, v);
      if (!lib.selected.get(kind)?.has(v))
        unresolved(
          lib.info.file,
          "/" + kind,
          "Select the referenced " +
            kind +
            "/" +
            v +
            " in " +
            lib.info.alias +
            ".",
        );
      return lib.info.alias + "/" + v;
    };
    if (meta.worker) meta.worker = qualifyName("workers", meta.worker);
    if (meta.runner) meta.runner = qualifyName("runners", meta.runner);
    if (Array.isArray(meta.workers))
      meta.workers = meta.workers.map((w) => qualifyName("workers", w));
    for (const key of ["workerDefaults", "agentDefaults", "scorerDefaults"])
      if (isMap(meta[key])) qualify(meta[key], lib);
  }
  const graphParents: string[] = [];
  function expandGraph(scope: Fields, lib: Library | undefined, file: string) {
    if (scope.extends !== undefined) {
      if (
        Object.keys(scope).some(
          (k) =>
            !["extends", "to", "gates", "staffing"].includes(k) &&
            !k.startsWith("x-"),
        )
      )
        unsupported(
          file,
          "/extends",
          "Use an imported scope with optional staffing and local routing only.",
        );
      const part = reference(file, "blueprints", scope.extends, lib);
      graphParents.push(...part.parents);
      const { staffing } = scope;
      if (staffing !== undefined && !isMap(staffing))
        invalid(file, "/staffing", "Choose a worker for each stage.");
      if (lib && isMap(staffing)) {
        for (const [stage, worker] of Object.entries(staffing)) {
          const target = { worker };
          qualify(target, lib);
          staffing[stage] = target.worker;
        }
      }
      delete scope.extends;
      delete scope.staffing;
      Object.assign(scope, { ...part.meta, ...scope });
      if (isMap(staffing))
        for (const [name, worker] of Object.entries(staffing)) {
          const stage =
            name === "foreman"
              ? scope
              : isMap(scope.stages)
                ? scope.stages[name]
                : null;
          if (!isMap(stage))
            invalid(file, "/staffing", "Choose an existing imported stage.");
          stage.worker = worker;
        }
      return;
    }
    if (lib) {
      qualify(scope, lib);
      if (isMap(scope.prompt))
        unsupported(
          file,
          "/prompt",
          "Use inline prompts in shared blueprints.",
        );
    }
    if (isMap(scope.stages))
      for (const stage of Object.values(scope.stages))
        if (isMap(stage)) expandGraph(stage, lib, file);
  }

  function references(value: unknown) {
    if (Array.isArray(value)) {
      for (const v of value) references(v);
      return;
    }
    if (!isMap(value)) return;
    for (const [key, v] of Object.entries(value)) {
      if (
        (key === "worker" || key === "runner") &&
        typeof v === "string" &&
        v.includes("/")
      )
        direct.add(key + "s/" + v);
      if (key === "workers" && Array.isArray(v))
        for (const name of v) direct.add("workers/" + name);
      references(v);
    }
  }
  let expandedBytes = 0;
  function put(file: string, part: Part, fields: string[]) {
    const body = file.endsWith("/worker.md")
      ? prompt(file, part.body, part.params)
      : part.body;
    const yaml = stringify(part.meta, { lineWidth: 0 });
    const bytes = Buffer.from(
      file.endsWith(".md") ? "---\n" + yaml + "---\n" + body + "\n" : yaml,
    );
    if (bytes.length > 1048576)
      unsupported(file, "/", "Keep each expanded document within 1 MiB.");
    expandedBytes += bytes.length;
    if (expandedBytes > 8388608)
      unsupported(file, "/", "Keep expanded definitions within 8 MiB.");
    tree.files.set(file, bytes);
    origins.push({
      file,
      parents: part.parents,
      overrides: fields.filter((k) => k !== "extends"),
    });
    references(part.meta);
  }

  const config = resolvePart(rootFile, "settings", root, "");
  if (isMap(config.meta.blueprint))
    expandGraph(config.meta.blueprint, undefined, rootFile);
  config.parents.push(...graphParents);
  if (config.parents.length) put(rootFile, config, Object.keys(root));
  else references(root);
  for (const [file] of source.files) {
    const schema = resourceSchema(file);
    if (
      !schema ||
      !["worker", "automation", "scorer", "runner"].includes(schema)
    ) {
      if (schema === "benchmark-suite")
        references(mapping(file, source.read(file)));
      continue;
    }
    const kind = (schema + "s") as Kind;
    const { meta, body } = document(file, source.read(file));
    const name = overrideParent(file);
    if (name) {
      if (meta.extends !== undefined && meta.extends !== name)
        invalid(
          file,
          "/extends",
          "The override must match its imported identity.",
        );
      meta.extends = name;
      direct.add(kind + "/" + name);
    }
    if (meta.extends === undefined) {
      references(meta);
      continue;
    }
    validateSchema(file, schema, meta);
    const part = resolvePart(file, kind, meta, body);
    part.parents.forEach((p) => extended.add(p));
    put(file, part, [...Object.keys(meta), ...(body ? ["body"] : [])]);
  }

  const pending = new Map<string, () => void>();
  for (const lib of libs)
    for (const [kind, choices] of lib.selected)
      for (const [name, path] of choices) {
        const ref = lib.info.alias + "/" + name;
        if (kind === "skills") {
          const target = "skills/" + name + "/SKILL.md";
          if (
            [...tree.files.keys()].some(
              (p) =>
                p.normalize("NFC").toLowerCase() ===
                target.normalize("NFC").toLowerCase(),
            )
          )
            invalid(lib.info.file, "/skills", "Duplicate skill " + name + ".");
          const dir = path.slice(0, -8);
          if (lib.paths.some((p) => p.startsWith(dir) && p !== path))
            unsupported(
              lib.info.file,
              "/skills",
              "Select standalone skills without auxiliary files.",
            );
          tree.files.set(target, Buffer.from(lib.read(path)));
          origins.push({
            file: target,
            parents: ["skills/" + ref],
            overrides: [],
          });
          continue;
        }
        const part = reference(lib.info.file, kind, ref);
        if (kind === "settings" || kind === "blueprints") continue;
        const target = componentFile(kind, "@" + ref);
        if (tree.files.has(target)) continue;
        pending.set(kind + "/" + ref, () => put(target, part, []));
      }
  for (const [key, add] of pending)
    if (!extended.has(key)) {
      add();
      pending.delete(key);
    }
  for (const key of direct) pending.get(key)?.();
  const effective = origins.map(({ file: path }) => {
    const bytes = tree.files.get(path)!;
    const digest = hash(bytes);
    source.objects.set(digest, bytes);
    return { path, digest };
  });
  const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  origins.sort((a, b) => byPath(a.file, b.file));
  effective.sort((a, b) => byPath(a.path, b.path));
  const components: Components = {
    origins,
    effective,
    pins: libs.map((l) => l.pin()),
  };
  return { tree, components };
}
