import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { hash } from "../digest.ts";

const spaces = "sheep-factory-spaces";
const tabs = "sheep-factory-tabs";
export const companions = ["mods/" + spaces, "mods/" + tabs];
export const legacyLayout = "layouts/sheep-factory.json";
const binding = "mods/sheep-factory/.layout.json";

export const signature = "sheep-factory v1\n";

const pairs = [
  { custom: true, sidebar: "machine-spaces", bar: "account-tabs" },
  { custom: false, sidebar: "sheet-side", bar: "sheet-tabs" },
];

function pairFor(target: Target) {
  const pair = pairs.find((p) => p.custom === target.custom);
  if (!pair) throw Error("Invalid Spaces integration settings.");
  return pair;
}

type Target = { name: string; custom: boolean };
type Node = {
  id: string;
  content?: { mod: string };
  children?: Node[];
};

function slots(layout: Node) {
  const found = new Map<string, { mod: string }>();
  function visit(node: Node) {
    if (node.content && (node.id === "spaces" || node.id === "tabs")) {
      if (found.has(node.id)) throw Error("Ambiguous Herdr layout slots.");
      found.set(node.id, node.content);
    }
    node.children?.forEach(visit);
  }
  visit(layout);
  return [found.get("spaces"), found.get("tabs")] as const;
}

function readLayout(home: string, name: string) {
  if (!/^[^/\\\0]+$/.test(name)) throw Error("Invalid Herdr layout name.");
  const file = "layouts/" + name + ".json";
  const path = join(home, file);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || !lstatSync(join(home, "layouts")).isDirectory())
    throw Error("Expected a local Herdr layout file.");
  const source = readFileSync(path, "utf8");
  const layout: Node = JSON.parse(source);
  const [side, tab] = slots(layout);
  return { file, source, layout, side, tab };
}

function json(home: string, path: string) {
  const file = join(home, path);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

function shipped(home: string, name: string) {
  return (
    ["main", "terminals", "win98"].includes(name) ||
    Object.hasOwn(json(home, "installed.json"), "layout:" + name)
  );
}

function detect(home: string, name: string): Target | undefined {
  if (shipped(home, name)) return;
  const current = readLayout(home, name);
  const side = current?.side?.mod,
    tab = current?.tab?.mod;
  const pair = pairs.find((p) => p.sidebar === side && p.bar === tab);
  if (pair) return { name, custom: pair.custom };
}

function change(home: string, target: Target, restore: boolean) {
  if (shipped(home, target.name))
    throw Error("Cannot modify a shipped Herdr layout.");
  const current = readLayout(home, target.name);
  if (!current) return;
  const { file, source, layout, side, tab } = current;
  const { sidebar: originalSide, bar: originalTab } = pairFor(target);
  if (
    !restore &&
    (!side ||
      !tab ||
      ![spaces, originalSide].includes(side.mod) ||
      ![tabs, originalTab].includes(tab.mod))
  )
    throw Error("Spaces or Tabs changed in " + file + ". Keeping your layout.");
  if (side?.mod === (restore ? spaces : originalSide))
    side.mod = restore ? originalSide : spaces;
  if (tab?.mod === (restore ? tabs : originalTab))
    tab.mod = restore ? originalTab : tabs;
  const expected = JSON.stringify(layout);
  if (expected === JSON.stringify(JSON.parse(source))) return;
  const positions: string[] = [];
  function collect(value: unknown) {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (key === "mod" && typeof child === "string") positions.push(child);
      else collect(child);
    }
  }
  collect(layout);
  let i = 0;
  const result = source.replace(
    /("mod"\s*:\s*)("(?:[^"\\]|\\.)*")/g,
    (match, key, value) => {
      const mod = positions[i++];
      return JSON.parse(value) === mod ? match : key + JSON.stringify(mod);
    },
  );
  if (JSON.stringify(JSON.parse(result)) !== expected)
    throw Error(
      "Could not update only the Spaces and Tabs references in " + file,
    );
  return { file, source, result };
}

export function planLayout(home: string, existing: boolean, remove: boolean) {
  const active = json(home, "shared.json").layout ?? "main";
  const previous: Target | undefined =
    existing && existsSync(join(home, binding))
      ? json(home, binding)
      : undefined;
  const marker = join(home, "mods/sheep-factory/.spaces");
  const legacy = existing && lstatSync(marker, { throwIfNoEntry: false });
  if (
    legacy &&
    (!legacy.isFile() || readFileSync(marker, "utf8") !== signature)
  )
    throw Error("Refusing to replace an invalid Sheep Factory layout marker.");
  const old = legacy ? readLayout(home, "sheep-factory") : undefined;
  let switchTo: string | undefined;
  if (old) {
    const digest = join(home, "mods", spaces, ".layout-digest");
    if (
      !lstatSync(digest, { throwIfNoEntry: false })?.isFile() ||
      readFileSync(digest, "utf8") !== hash(old.source)
    )
      throw Error("Refusing to remove an edited Sheep Factory layout.");
    if (active === "sheep-factory")
      switchTo = existsSync(join(home, "layouts/machine-monitor.json"))
        ? "machine-monitor"
        : "main";
  }
  const name = switchTo ?? active;
  const target = remove
    ? undefined
    : previous?.name === name
      ? previous
      : (detect(home, name) ?? previous);
  const edits = [];
  if (previous && previous.name !== target?.name) {
    const edit = change(home, previous, true);
    if (edit) edits.push(edit);
  }
  if (target) {
    const edit = change(home, target, false);
    if (edit) edits.push(edit);
  }
  return {
    target,
    edits,
    legacy: Boolean(legacy),
    retire: old?.source,
    switchTo,
    previous,
  };
}

export function rollbackLayout(
  path: string,
  backup: string,
  installed: string,
) {
  if (
    !lstatSync(path, { throwIfNoEntry: false })?.isFile() ||
    readFileSync(path, "utf8") !== installed
  )
    return false;
  renameSync(backup, path);
  return true;
}

function inject(source: string, anchor: string, replacement: string) {
  if (source.split(anchor).length !== 2)
    throw Error("Unsupported Herdr sidebar or tab bar. Original layout kept.");
  return source.replace(anchor, () => replacement);
}

function copyMod(home: string, source: string, to: string) {
  const from = join(home, "mods", source);
  mkdirSync(to, { recursive: true });
  for (const file of readdirSync(from, { withFileTypes: true })) {
    if (file.isFile() && file.name.endsWith(".js"))
      copyFileSync(join(from, file.name), join(to, file.name));
  }
  writeFileSync(join(to, "mod.json"), JSON.stringify({ place: "none" }));
}

function spaceMenu(
  home: string,
  side: string,
  source: string,
  custom: boolean,
) {
  const path = join(side, custom ? "factory-menu.js" : "menus.js");
  const original = custom ? join(home, "mods/menu/main.js") : path;
  let menu = readFileSync(original, "utf8");
  if (custom) {
    menu = inject(menu, "class Menu extends View {", "class Menu {");
    menu = inject(
      menu,
      '["Rename", "space.rename", { id: tg.id }],',
      `["Rename", "space.rename", { id: tg.id }],
        ...(p.factoryAction ? [[p.factoryAction.label, p.factoryAction.projectId ? "factory.remove" : "factory.new", p.factoryAction]] : []),`,
    );
    menu = inject(
      menu,
      'if (it[1] === "worktree")',
      'if (it[1] === "factory.new" || it[1] === "factory.remove") return openFactoryAction(it[2]);\n    if (it[1] === "worktree")',
    );
    menu = inject(
      menu,
      'const name = command.endsWith(".close")',
      'const name = command === "factory.remove" || command.endsWith(".close")',
    );
    source = inject(
      source,
      "init(_props, cx) {",
      `init(_props, cx) {
    if (factoryProps()?.tab === "space") {
      this.factoryMenu = new FactoryMenu();
      return this.factoryMenu.init(_props, cx);
    }`,
    );
    source = inject(
      source,
      "render() {",
      "render(cx) {\n    if (this.factoryMenu) return this.factoryMenu.render(cx);",
    );
    source =
      'import FactoryMenu from "./factory-menu.js";\nimport { props as factoryProps } from "herdr";\n' +
      source;
  } else {
    const rename = 'command("Rename", "square-pen", "space.rename"),';
    menu = inject(
      menu,
      rename,
      rename +
        `
      ...(this.options.factoryAction ? [{ label: this.options.factoryAction.label, icon: this.options.factoryAction.projectId ? "x" : "plus", action: () => {
        closeOverlay(props().overlay);
        openFactoryAction(this.options.factoryAction);
      } }] : []),`,
    );
  }
  writeFileSync(
    path,
    'import { openFactoryAction } from "./factory-indicators.js";\n' + menu,
  );
  const popup = custom
    ? 'mod: "menu", kind: "popup"'
    : 'mod: "sheet-side", kind: "popup"';
  const options = custom
    ? 'tab: "space", target: { id: w.id }'
    : 'menu: "space", space: w.id';
  return inject(
    inject(source, popup, `mod: "${spaces}", kind: "popup"`),
    options,
    options + ", factoryAction: this.factorySpaces.menuAction(w)",
  );
}

export function stageLayout(
  home: string,
  stage: string,
  runtime: string,
  target: Target,
  check: (path: string) => void,
) {
  const { custom, sidebar, bar } = pairFor(target);
  const side = join(stage, "mods", spaces),
    tab = join(stage, "mods", tabs);
  copyMod(home, sidebar, side);
  copyMod(home, bar, tab);
  for (const file of ["spaces.js", "space-model.js"])
    copyFileSync(
      join(runtime, "mod", file),
      join(side, file === "spaces.js" ? "factory-indicators.js" : file),
    );
  copyFileSync(
    join(stage, "mods/sheep-factory/config.js"),
    join(side, "config.js"),
  );
  const body = join(side, custom ? "main.js" : "spaces.js");
  const init = custom ? "init(_props, cx) {" : "constructor(cx, persist) {";
  let source = inject(
    readFileSync(body, "utf8"),
    init,
    init + "\n    this.factorySpaces = new FactorySpaces(cx);",
  );
  source = spaceMenu(home, side, source, custom);
  const grouping = "const mains = new Set(";
  source = inject(
    source,
    grouping,
    "groupRunSpaces(list, this.factorySpaces.rows);\n    " + grouping,
  );
  if (custom)
    source = inject(
      source,
      "this.metrics.init(cx);",
      "if (checkingFactory()) this.metrics.samples = {}; else this.metrics.init(cx);",
    ).replace(
      "this.refreshMachines(cx);",
      "if (checkingFactory()) return; this.refreshMachines(cx);",
    );
  const tail = ".child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1())";
  source = inject(
    source,
    tail,
    tail + ".child(this.factorySpaces.indicator(w,t))",
  );
  source = source.replace(
    ".flex_shrink(0).max_w(150).truncate()",
    ".flex_initial().min_w(0).max_w(150).truncate()",
  );
  writeFileSync(
    body,
    (custom ? 'import { checking as checkingFactory } from "herdr";\n' : "") +
      'import { FactorySpaces } from "./factory-indicators.js";\n' +
      'import { groupRunSpaces } from "./space-model.js";\n' +
      source,
  );
  copyFileSync(join(runtime, "mod", "space-tab.js"), join(tab, "space-tab.js"));
  const header = join(tab, "main.js");
  const icon = custom
    ? ".when(Boolean(program?.icon), el => el.child(program.tint"
    : ".when(Boolean(program?.icon), el => el.child(div().flex_none().opacity(c.active";
  writeFileSync(
    header,
    'import { factoryTab, addFactoryIcon } from "./space-tab.js";\n' +
      inject(
        readFileSync(header, "utf8"),
        icon,
        ".when(factoryTab(c.id), addFactoryIcon)\n        " + icon,
      ),
  );
  check(side);
  check(tab);
  writeFileSync(join(stage, binding), JSON.stringify(target));
}
