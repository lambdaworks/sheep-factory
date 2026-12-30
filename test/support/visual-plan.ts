export const sections = [
  ["Navigation", "N", 11],
  ["Machines", "B", 3],
  ["Work", "W", 21],
  ["Launch", "U", 4],
  ["Improve", "I", 9],
  ["Factory", "F", 44],
  ["Automations", "T", 11],
  ["Events", "E", 5],
  ["Blueprints", "P", 12],
  ["Gates", "G", 24],
  ["Runners", "R", 13],
  ["Imports", "C", 6],
  ["Evaluation", "V", 5],
] as const;

export const journey = [
  "D04",
  "A01",
  "C01",
  "C03",
  "C02",
  "C02a",
  "C02b",
  "A02f",
  "C02c",
  "A02g",
  "D01a",
  "D02",
  "A02",
  "A02a",
  "A02b",
  "A02e",
  "A02c",
  "A03",
  "A02d",
  "L04a",
  "L04b",
  "L04c",
  "L04d",
  "L04e",
  "L04f",
  "L04g",
  "L04h",
  "L04i",
  "L04j",
  "A03-edited",
  "A04",
  "F19",
  "F19-edited",
  "F20",
  "F21",
  "F20-errors",
  "F20-stage-errors",
];

export type Screen = { section: string; id: string };
export const frames = sections.flatMap(([name, prefix, count]) =>
  Array.from({ length: count }, (_, index) => ({
    section: name.toLowerCase(),
    id: prefix + String(index + 1).padStart(2, "0"),
  })),
);
for (const id of ["F58", "F59", "F60", "F61"])
  frames.push({ section: "factory", id });
export const screens = [
  ...frames,
  ...journey.map((id) => ({ section: "workflow", id })),
];
export function key(screen: Screen) {
  return screen.section + "/" + screen.id;
}

export function resolveScreen(name: string) {
  const screen = screens.find((s) => key(s) === name || s.id === name);
  if (!screen)
    throw Error("Unknown screen " + name + ". Use --list for valid IDs.");
  return screen;
}

export function selectedScreens() {
  const ids: string[] | undefined = process.env.FACTORY_VISUAL_IDS
    ? JSON.parse(process.env.FACTORY_VISUAL_IDS)
    : undefined;
  return ids?.map(resolveScreen);
}

export function fixture({ id }: Screen) {
  switch (id[0]) {
    case "P":
    case "G":
      return "blueprint";
    case "R":
      return "runner";
    case "C":
      return "import";
    case "I":
    case "V":
      return "quality";
    default:
      return "standard";
  }
}

export function batches(selected: Screen[], isolated: boolean) {
  const groups = new Map<string, Screen[]>();
  for (const screen of selected) {
    const group = isolated
      ? key(screen)
      : screen.section === "workflow"
        ? "workflow"
        : fixture(screen);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)?.push(screen);
  }
  return [...groups.values()];
}

const prepare: Record<string, number[]> = {
  F23: [22],
  F24: [22, 23],
  F25: [22, 23, 24],
  F27: [26],
  F28: [26, 27],
  F30: [29],
  F31: [29, 30],
  F44: [43],
  F34: [4],
  F58: [4],
};
export function steps(id: string) {
  return [...(prepare[id] ?? []), Number(id.slice(1))];
}

const reference = "820x700";
export const sizes = ["388x700", "522x600", "770x700", reference, "1040x740"];
const shell = "N01 N02 W01 W02 W10 F19 F20 T04 I01 B01";
const rules: [RegExp, string, string[]?][] = [
  [/^(sidebar|ui|shared|workflow-ui)$/, shell, sizes],
  [/^intake$/, "W02 W03 W13 W14 W17 U01 U02 U03 U04", ["388x700", reference]],
  [/^(inbox|work-ui)$/, "W01 W10 W16 W04"],
  [/^(delivery|patch|run-model)$/, "W04 W05 W07 W08 W11 W12 V01"],
  [/^schedules$/, "W13 W15 W19 W20 W21"],
  [
    /^(projects|project-model|machines|remote-runs|spaces)$/,
    "N02 N03 B01 B02 B03 R03",
    ["388x700", reference],
  ],
  [/^setup$/, "A01 D01a D02 C02a", ["388x700", reference]],
  [/^removal$/, "F58 F59 F60 F61", ["388x700", "522x600", reference]],
  [/^(model-picker|model-checks)$/, "F03 F41 F42 F44", ["522x600", reference]],
  [/^selector$/, "N06 N08 F03 W02 T04"],
  [/^autocomplete$/, "N07 A02e"],
  [/^source-/, "F20 F21 F29 F31 N07 T08", ["388x700", reference]],
  [
    /^(workflow|workflow-chrome|visual-editor)$/,
    "F19 F22 F02 F04",
    ["522x600", reference, "1040x740"],
  ],
  [/^worker$/, "F02 F03 F06 N08"],
  [/^routes$/, "F19 P02 G03 G24"],
  [/^gates$/, "G01 G02 G03 G04 G05 G08 G13 G16 G17 G18"],
  [/^artifacts$/, "G19 G20 G21 G22 G23", ["388x700", reference]],
  [/^blueprint$/, "P01 P02 P04 P07"],
  [/^imports$/, "imports/C01 imports/C02 imports/C06"],
  [/^automation/, "T01 T04 T05 T06 T07 T08 T10 E01"],
  [/^event-/, "E01 E02 E03 E04 E05"],
  [
    /^(diff|diff-model|factory-review|repository)$/,
    "F19 F20 F35 F36 F39 T10 W05",
  ],
  [/^revisions$/, "F11 F18 F40"],
  [/^(factory-|editor-controls|draft-save)/, "F02 F04 F06 F19 F20 F26 F35 T04"],
  [/^(improve|quality|change-|replay)/, "I01 I02 I05 I06 I08 V02 V05"],
  [/^harnesses$/, "R02 R09 R10 R11 R12 R13", ["388x700", reference]],
  [/^execution$/, "R01 R02 R04 R06"],
];

export function visualPlan(args: string[], paths: string[] = []) {
  const flags = new Set(args.filter((x) => x.startsWith("-")));
  for (const flag of flags)
    if (
      ![
        "--list",
        "--changed",
        "--isolated",
        "--compare",
        "--update-baselines",
      ].includes(flag)
    )
      throw Error("Unknown option " + flag);
  const dimensions = args.filter((x) => /^\d{3,4}x\d{3,4}$/.test(x));
  const names = args.filter((x) => !flags.has(x) && !dimensions.includes(x));
  if (
    flags.has("--update-baselines") &&
    (!names.length || flags.has("--compare") || flags.has("--changed"))
  )
    throw Error(
      "Update baselines only for explicit screen IDs without --compare or --changed",
    );
  const bySize = new Map<string, Set<Screen>>();
  function add(items: Screen[], defaults = [reference]) {
    for (const size of dimensions.length ? dimensions : defaults) {
      if (!bySize.has(size)) bySize.set(size, new Set());
      for (const item of items) bySize.get(size)?.add(item);
    }
  }
  if (names.length) add(names.map(resolveScreen));
  if (flags.has("--changed")) {
    for (const path of paths) {
      const fixture = path.match(/^test\/support\/capture-([a-z]+)\.js$/)?.[1];
      if (fixture === "frames") {
        add(["F19", "W02", "N07", "F44"].map(resolveScreen));
        continue;
      }
      if (fixture) {
        const section = fixture === "panel" ? "workflow" : fixture;
        if (section === "workflow")
          add(["A01", "A02e", "workflow/F20"].map(resolveScreen));
        else add(screens.filter((s) => s.section === section));
        continue;
      }
      if (!/^(mod|src\/panel)\//.test(path) || path.endsWith(".test.ts"))
        continue;
      const file =
        path
          .split("/")
          .at(-1)
          ?.replace(/\.[^.]+$/, "") ?? "";
      const [, ids, defaults] = rules.find(([pattern]) =>
        pattern.test(file),
      ) ?? [null, shell];
      add(ids.split(" ").map(resolveScreen), defaults);
    }
  } else if (!names.length) add(screens, sizes);
  return [...bySize]
    .map(([size, set]) => ({ size, selected: [...set] }))
    .filter((x) => x.selected.length);
}
