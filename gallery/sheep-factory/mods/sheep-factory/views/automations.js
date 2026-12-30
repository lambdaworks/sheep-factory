import { inheritedAutomations } from "./imports.js";
import { startTest, testView, testFooter } from "./event-test.js";
import { theme } from "herdr";
import {
  button,
  field,
  note,
  row,
  stack,
  text,
  notice,
  icon,
  controls,
} from "./shared.js";
import { title, rule, viewSwitch } from "./workflow-ui.js";
import { selector } from "./selector.js";
import { runOverrides } from "../check.js";
import {
  definitions,
  missingTrigger,
  editDefinition,
  triggerText,
} from "./automation-model.js";
import {
  input,
  preparePanel,
  tabs,
  form,
  options,
  enabledRow,
  stagePatch,
} from "./automation-forms.js";

const open =
  (v, kind, extra = {}) =>
  (cx) => {
    v.factoryEdit.automation.panel = { kind, ...extra };
    prepareAutomation(v);
    cx.notify();
  };
const receiver = (v) =>
  (v.factoryEdit.files ?? []).some(
    (f) =>
      /^webhooks\/[^/]+\.yaml$/.test(f.path) &&
      /^signatureScheme:\s*["']?github\b/m.test(f.current ?? ""),
  );
const warning = (v, item) =>
  item.events.some(
    (t) =>
      t.provider !== "schedule" &&
      t.provider !== "custom" &&
      !(t.provider === "github" && receiver(v)),
  );
const state = (item) =>
  item.issues.length
    ? "Invalid"
    : item.meta.enabled === false
      ? "Disabled"
      : "Enabled";

function library(v, b, h, a, files, choose) {
  const create = button(
    "new-automation",
    "+ New automation",
    open(v, "New automation"),
    "primary",
  );
  h.child(title("Automations", 19).flex_1());
  const inherited = inheritedAutomations(b, v.factoryEdit.form);
  if (inherited && !files.length) {
    h.child(create);
    return;
  }
  if (!files.length) {
    b.child(
      stack()
        .pt(v.panelHeight < 550 ? 30 : 128)
        .items_center()
        .gap(15)
        .child(
          row()
            .child(icon("calendar"))
            .child(icon("right"))
            .child(icon("zap", theme().accent, 24))
            .child(icon("right"))
            .child(icon("visual")),
        )
        .child(title("No automations yet", 19))
        .child(
          text(
            "Choose a schedule or event, then tell a worker or stage what to do.",
            theme().muted,
          ),
        )
        .child(create)
        .child(note(".factory/automations/").font_family("Menlo")),
    );
    return;
  }
  h.child(create);
  b.child(
    row()
      .child(field(null, a.search, false, 38).flex_1())
      .child(
        options(
          v,
          "automation-filter",
          a.filter,
          ["All states", "Enabled", "Disabled", "Invalid"].map((k) => [k, k]),
          (key, cx) => {
            a.filter = key;
            cx.notify();
          },
          "settings",
        ),
      ),
  );
  const visible = files.filter(
    (i) =>
      (a.filter === "All states" || a.filter === state(i)) &&
      [i.label, i.name]
        .join(" ")
        .toLowerCase()
        .includes(a.search.value().toLowerCase().trim()),
  );
  b.child(
    row()
      .justify_between()
      .child(note("Automations · " + visible.length))
      .child(note(".factory/automations/").font_family("Menlo")),
  );
  const list = stack().gap(0).child(rule());
  if (!visible.length) list.child(note("No matching automations.").py(12));
  for (const item of visible) {
    const first = item.events[0],
      label = state(item);
    const caption =
      (first ? triggerText(first) : "No triggers") +
      (item.events.length > 1
        ? " + " + (item.events.length - 1) + " more"
        : "");
    const detail = item.meta.stage
      ? "Stage · " + item.meta.stage
      : (item.meta.worker ?? "Foreman");
    const line = row()
      .flex_nowrap()
      .gap(12)
      .flex_1()
      .child(icon(first?.schedule ? "calendar" : "zap", theme().accent, 17))
      .child(
        stack()
          .flex_1()
          .gap(4)
          .child(
            text(item.label, theme().foreground, 14).font_medium().truncate(),
          )
          .child(note(caption + "  ·  " + detail).truncate()),
      )
      .child(
        text(
          label,
          label === "Invalid"
            ? theme().blocked
            : label === "Enabled"
              ? theme().ansi2
              : theme().muted,
          12,
        ),
      );
    if (warning(v, item))
      line.child(
        icon("warning", theme().ansi3, 15).tooltip("Unsupported provider"),
      );
    list
      .child(
        button(
          "automation-" + item.name,
          line.child(icon("right")),
          (cx) => choose(item, cx),
          "link",
        )
          .h(72)
          .px(5)
          .w_full()
          .accessibility_label(item.label),
      )
      .child(rule());
  }
  b.child(list).child(
    note(
      "Enabled reflects the repository setting. Each machine needs separate permission to run automations.",
    ),
  );
}

function target(v, b, item) {
  const d = v.factoryEdit,
    m = item.meta;
  const stages = (d.form?.stages ?? v.state.data.graph?.stages ?? []).map(
    (s) => s.name,
  );
  const workers = d.files
    .filter(
      (f) => f.current !== null && /^workers\/[^/]+\/worker\.md$/.test(f.path),
    )
    .map((f) => f.path.split("/")[1]);
  const kind = m.stage ? "Stage" : "Worker";
  const update = (patch, cx) => {
    editDefinition(d, item, patch);
    cx.notify();
  };
  const selectStage = (stage, cx) => {
    if (["worker", ...runOverrides].some((k) => k in m))
      return open(v, "Switch to stage", { stage })(cx);
    update(stagePatch(stage), cx);
  };
  const group = row()
    .gap(10)
    .child(
      tabs("target", ["Worker", "Stage"], kind, (k, cx) => {
        if (k === kind) return;
        if (k === "Stage" && stages.length) selectStage(stages[0], cx);
        else if (k === "Worker") update({ stage: undefined }, cx);
      }),
    );
  const choices = m.stage
    ? stages.map((x) => [x, x])
    : [["", "Foreman · Default"], ...workers.map((x) => [x, x])];
  group.child(
    stack()
      .flex_1()
      .min_w(120)
      .child(
        options(
          v,
          "automation-target",
          m.stage ?? m.worker ?? "Foreman · Default",
          choices,
          (key, cx) =>
            m.stage
              ? selectStage(key, cx)
              : update({ worker: key || undefined }, cx),
          m.stage ? "visual" : "worker",
        ),
      ),
  );
  if (!m.stage)
    group.child(
      button("automation-overrides", "Overrides", open(v, "Worker overrides")),
    );
  const section = stack().child(title("Run target", 15)).child(group);
  const entries = d.form?.entryOptions ?? v.state.data.graph?.entryOptions;
  const selected = m.stage
    ? entries?.stages.find((s) => s.name === m.stage)
    : entries?.workers.find((w) => w.name === m.worker);
  if (selected)
    section.child(
      note(
        selected.issue ??
          (m.stage
            ? "Read only · Select an accepted source run during authorization."
            : "Read-only report · This worker cannot edit files."),
      ),
    );
  if (!m.stage && !m.worker)
    section.child(
      note("With no worker specified, the foreman receives the prompt."),
    );
  b.child(section);
}

function visual(v, b, item) {
  const d = v.factoryEdit,
    a = d.automation;
  b.child(
    row()
      .gap(7)
      .flex_nowrap()
      .child(icon("file", theme().muted, 14))
      .child(
        note(item.file.path)
          .font_family("Menlo")
          .truncate()
          .tooltip(item.file.path),
      ),
  )
    .child(
      enabledRow(item.meta.enabled !== false, (enabled, cx) => {
        editDefinition(d, item, { enabled });
        cx.notify();
      }),
    )
    .child(rule());
  const group = stack().child(
    row()
      .justify_between()
      .child(title("Triggers", 15))
      .child(
        button(
          "add-trigger",
          "+ Add trigger",
          open(v, "Add trigger", { index: item.events.length }),
        ),
      ),
  );
  if (!item.events.length)
    group.child(notice("Choose a schedule or event to start this automation."));
  for (const [i, t] of item.events.entries()) {
    const count = Object.keys(t.filter ?? {}).length;
    const desc = t.schedule
      ? [t.schedule.name, t.schedule.cron].filter(Boolean).join(" · ")
      : count
        ? count + " filter" + (count === 1 ? "" : "s")
        : "All matching events";
    group.child(
      row()
        .border_1()
        .border_color(theme().border)
        .rounded(8)
        .p(11)
        .child(icon(t.schedule ? "calendar" : "zap", theme().accent, 17))
        .child(
          stack()
            .flex_1()
            .gap(3)
            .child(text(triggerText(t)).font_medium())
            .child(note(desc)),
        )
        .child(
          button(
            "edit-trigger-" + i,
            "Edit",
            open(v, "Edit trigger", { index: i }),
          ),
        )
        .child(
          button(
            "delete-trigger-" + i,
            "Remove",
            (cx) => {
              editDefinition(d, item, {
                triggers: item.events.filter((_, j) => i !== j),
              });
              cx.notify();
            },
            "link",
          ),
        ),
    );
  }
  b.child(group).child(rule());
  target(v, b, item);
  b.child(field("Run prompt", a.prompt, true, 80, {}));
}

export function automationView(v, b, toolbar, select) {
  const d = v.factoryEdit,
    a = (d.automation ??= {}),
    files = definitions(d);
  const item = files.find((i) => i.file.path === a.path);
  const h = toolbar ?? row();
  if (!toolbar) b.child(h);
  const choose = (it, cx, source = false) => {
    a.path = it?.file.path;
    a.panel = null;
    a.prompt = null;
    a.source = !!it && (source || !it.editable);
    prepareAutomation(v);
    if (a.source) select(v, cx, it.file);
    cx.notify();
  };
  if (!item && a.path) {
    a.path = null;
    a.source = false;
    a.panel = null;
  }
  if (a.panel) {
    const p = a.panel;
    if (p.test) return testView(v, b, h, item, p);
    h.child(
      button(
        "automation-back",
        "←",
        (cx) => {
          a.panel = null;
          cx.notify();
        },
        "link",
      ),
    ).child(title(p.kind, 19));
    p.action = form(v, b, a, item);
    if (p.error) b.child(notice(p.error, "error"));
    return;
  }
  if (
    d.diagnostic &&
    (!item || !a.source) &&
    !(
      missingTrigger(item) &&
      d.diagnostic.file === item.file.path &&
      d.diagnostic.field === "/triggers"
    )
  )
    b.child(
      notice(
        [d.diagnostic.file, d.diagnostic.message].filter(Boolean).join(" · "),
        "error",
      ),
    );
  if (!item) return library(v, b, h, a, files, choose);
  h.child(
    button(
      "automation-library",
      "Automations",
      (cx) => choose(null, cx),
      "link",
    )
      .px(0)
      .text_size(18)
      .text_color(theme().foreground),
  );
  const picker = selector(
    v,
    "automation-picker",
    item.label,
    "zap",
    files.map((i) => ({
      id: "pick-automation-" + i.name,
      label: i.label,
      meta: i.name,
      selected: i === item,
      pick: (cx) => choose(i, cx, a.source),
    })),
    { max: 116 },
  );
  if (v.workspaceWidth < 595) b.child(row().child(picker));
  else h.child(note("/")).child(picker);
  h.child(
    row()
      .flex_1()
      .justify_end()
      .child(
        viewSwitch(
          v,
          a.source,
          (cx) => choose(item, cx),
          (cx) => choose(item, cx, true),
          !item.editable,
          false,
        ),
      ),
  );
  h.child(
    selector(v, "factory-actions", "More actions", "more", [
      {
        id: "menu-review",
        label: "Review changes",
        icon: "file",
        disabled: !!d.diagnostic || !!item.issues.length,
        pick: (cx) => v.factoryAction(cx, "review"),
      },
      {
        id: "rename-automation",
        label: "Rename automation…",
        icon: "edit",
        disabled: !item.editable,
        pick: open(v, "Rename automation"),
      },
      {
        id: "delete-automation",
        label: "Delete automation…",
        pinned: true,
        danger: true,
        icon: "trash",
        pick: open(v, "Delete automation"),
      },
    ]),
  );
  if (warning(v, item))
    b.child(
      notice(
        "Some providers cannot run on this Mac. You can still edit and save their provider, event and filters.",
        "warning",
      ),
    );
  if (a.source) return true;
  visual(v, b, item);
}

export function automationFooter(v) {
  const a = v.factoryEdit.automation,
    p = a.panel,
    action = p.action;
  if (p.test) return testFooter(v, p);
  const bar = row().px(16).py(12).min_h(58).bg(theme().chrome).justify_end();
  if (action.test && !v.narrow) bar.child(note("Private draft").flex_1());
  bar.child(
    button(
      "automation-cancel",
      "Cancel",
      (cx) => {
        a.panel = null;
        cx.notify();
      },
      "link",
    ),
  );
  if (action.test)
    bar.child(
      button("event-test", "Test trigger", (cx) =>
        startTest(p, action.test, cx),
      ),
    );
  return bar.child(
    button(
      "automation-apply",
      action.label,
      (cx) => {
        try {
          action.apply();
          a.panel = null;
          a.prompt = null;
          prepareAutomation(v);
          v.factoryAction(cx, "save");
        } catch (error) {
          p.error = error.message;
        }
        cx.notify();
      },
      action.danger ? "danger" : "primary",
      !!action.disabled || !controls(v),
    ),
  );
}

export function prepareAutomation(v) {
  const d = v.factoryEdit,
    a = (d.automation ??= {});
  if (v.state.eventPath) {
    a.path = v.state.eventPath;
    v.state.eventPath = null;
    const item = definitions(d).find((i) => i.file.path === a.path);
    if (!item?.editable) a.path = null;
  }
  a.search ??= input("", "Search automations");
  a.filter ??= "All states";
  const item = definitions(d).find((i) => i.file.path === a.path);
  if (a.panel) return preparePanel(a.panel, item);
  if (!item || a.source) return;
  if (
    !a.prompt ||
    (a.prompt.value() !== item.prompt &&
      a.prompt.value().trim() !== item.prompt)
  ) {
    a.prompt = input(
      item.prompt,
      "Describe what the worker should do when a trigger matches…",
      true,
      (value) => {
        if (
          v.factoryEdit !== d ||
          d.automation !== a ||
          a.source ||
          a.path !== item.file.path
        )
          return;
        const current = definitions(d).find((i) => i.file === item.file);
        if (current?.editable) editDefinition(d, current, {}, value);
      },
    );
  }
}
