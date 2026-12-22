import { matchesGlob } from "node:path";
import {
  invalid,
  unsupported,
  validateSchema,
  mapping,
  markdown,
  type Source,
} from "./source.ts";
import {
  imports,
  kinds,
  openSource,
  unresolved,
  type Access,
  type Kind,
} from "./shared-source.ts";

const manifest = "warp-factory-component-exports.yaml";
type Bundles = { bundles?: Record<string, Partial<Record<Kind, string[]>>> };

function checkPattern(file: string, kind: Kind, value: string) {
  if (
    value.startsWith("/") ||
    /[\\:\x00-\x1f]/.test(value) ||
    value.split("/").some((p) => !p || p === "." || p === "..") ||
    /[{}]|[!+?*@]\(/.test(value)
  )
    invalid(
      file,
      "/" + kind,
      "Use a name or a relative glob inside the shared source.",
    );
}

export function plain(file: string, name: string) {
  if (
    !name ||
    name !== name.trim() ||
    name === "." ||
    name === ".." ||
    name.toLowerCase() === ".git" ||
    /[/\\:*?\[\]@\x00-\x1f\x7f-\x9f]/.test(name) ||
    ["__proto__", "constructor", "prototype"].includes(name)
  )
    invalid(file, "/", "Choose a safe component name without separators.");
  return name;
}
export function componentFile(kind: Kind, name: string) {
  if (kind === "workers" || kind === "automations" || kind === "scorers")
    return kind + "/" + name + "/" + kind.slice(0, -1) + ".md";
  return kind + "/" + name + ".yaml";
}
export function selectSources(
  source: Source,
  forges: string[],
  access: Access,
) {
  const requests = imports(source, forges);
  const commits = new Map<string, string>();
  const result = requests.map(({ info, spec }) => {
    const input = openSource(info, access, source.objects);
    const { file } = info;
    const key = info.identity + "@" + info.ref;
    if (commits.has(key) && commits.get(key) !== input.commit)
      unresolved(
        file,
        "/source",
        "The shared ref moved while importing. Review the latest commit again.",
      );
    commits.set(key, input.commit);
    const bundles = input.paths.includes(manifest)
      ? validateSchema<Bundles>(
          file,
          "component-exports",
          mapping(file, input.read(manifest)),
        ).bundles
      : undefined;
    const groups = (spec.bundles ?? []).map((name) => {
      if (!bundles || !Object.hasOwn(bundles, name))
        unresolved(file, "/bundles", "No exported bundle named " + name + ".");
      return bundles[name]!;
    });
    const selected = new Map<Kind, Map<string, string>>();
    for (const kind of kinds) {
      const selectors = spec[kind];
      const include = [
        ...groups.flatMap((group) => group[kind] ?? []),
        ...(selectors?.include ?? []),
      ];
      const exclude = selectors?.exclude ?? [];
      for (const selector of [...include, ...exclude])
        checkPattern(file, kind, selector);
      if (!include.length) continue;
      const choices = new Map<string, string>();
      const seen = new Set<string>();
      const matches = new Set<string>();
      for (const path of input.paths) {
        if (!path.startsWith(kind + "/")) continue;
        let name = path.split("/")[1]!;
        if (path.split("/").length === 2) name = name.replace(/\.yaml$/, "");
        const skill = kind === "skills";
        if (skill) {
          if (!path.endsWith("/SKILL.md")) continue;
          const meta = markdown(path, input.read(path, false)).meta;
          if (typeof meta.name !== "string")
            invalid(file, "/skills", "Give the shared skill a name.");
          name = meta.name;
        } else if (path !== componentFile(kind, name)) continue;
        const match = (pattern: string) =>
          matchesGlob(name, pattern) ||
          (skill &&
            [path, path.slice(0, -9), path.slice(7), path.slice(7, -9)].some(
              (p) => matchesGlob(p, pattern),
            ));
        const found = include.filter(match);
        if (!found.length) continue;
        found.forEach((p) => matches.add(p));
        if (exclude.some(match)) continue;
        plain(file, name);
        if (kind === "settings" && /\s/.test(name))
          invalid(file, "/settings", "Use a space-free settings name.");
        const key = name.normalize("NFC").toLowerCase();
        if (seen.has(key))
          invalid(
            file,
            "/" + kind,
            "Conflicting shared names for " + name + ".",
          );
        seen.add(key);
        choices.set(name, path);
        input.read(path);
      }
      for (const pattern of include)
        if (!input.frozen && !matches.has(pattern))
          unresolved(
            file,
            "/" + kind,
            "No exported " +
              kind +
              " matched " +
              pattern +
              " in " +
              info.identity +
              ".",
          );
      if (!choices.size)
        unresolved(
          file,
          "/" + kind,
          "The selection excludes every " + kind + " export.",
        );
      if (kind === "routers")
        unsupported(
          file,
          "/routers",
          "Shared model routers require a routing adapter.",
        );
      selected.set(kind, choices);
    }
    if (!selected.size)
      unresolved(
        file,
        "/",
        "Select a named bundle or include at least one component.",
      );
    return { ...input, selected };
  });
  return result;
}
export type Library = ReturnType<typeof selectSources>[number];
