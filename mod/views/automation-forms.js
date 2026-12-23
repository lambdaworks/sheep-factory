import { example } from "./event-test.js";
import { InputState, TextareaState } from "gpui-base";
import { theme } from "herdr";
import {
  cronPreview,
  runOverrides,
  checkFile,
  updateAutomation,
} from "../check.js";
import { button, field, note, row, stack, text, notice } from "./shared.js";
import { title, rule, link } from "./workflow-ui.js";
import { selector } from "./selector.js";
import {
  editDefinition,
  saveIdentity,
  nameIssue,
  removeDefinition,
  triggerText,
  definitionPath,
} from "./automation-model.js";

export function input(value = "", placeholder = "", multi = false, change) {
  const state = (multi ? TextareaState : InputState).new({
    value,
    placeholder,
    ...(multi ? { rows: 3 } : {}),
  });
  state.on("change", (_, cx) => {
    change?.(state.value());
    cx.notify();
  });
  return state;
}

export function tabs(id, options, current, pick) {
  const group = row().gap(3).p(3).rounded(7).bg(theme().chrome);
  for (const value of options)
    group.child(
      button(
        id + "-" + value,
        value,
        (cx) => pick(value, cx),
        value === current ? "selected" : "tab",
      ).selected(value === current),
    );
  return group;
}
export function options(v, id, value, choices, pick, symbol = "down") {
  return selector(
    v,
    id,
    value,
    symbol,
    choices.map(([key, label]) => ({
      id: id + "-" + key,
      label,
      selected: label === value,
      pick: (cx) => pick(key, cx),
    })),
    { field: true, max: 220, target: id === "automation-target" },
  );
}

function identity(v, b, a, item, p) {
  const d = v.factoryEdit;
  const name = p.name.value().trim(),
    issue = nameIssue(d, item, name);
  b.child(title(item ? item.label : "Name your automation", 16))
    .child(
      note(
        item
          ? "Change just the display name to keep the same identity."
          : "Start with a private draft. Review the file before writing it to the repository.",
      ),
    )
    .child(field("Display name (optional)", p.label, false, 40))
    .child(field("Folder name", p.name, false, 40));
  if (issue && name) b.child(text(issue, theme().blocked));
  b.child(rule()).child(note(item ? "File changes" : "File to create"));
  if (item && name !== item.name)
    b.child(text("− " + item.file.path, theme().ansi1).font_family("Menlo"));
  b.child(
    text(
      ".factory/" + definitionPath(name || "…"),
      theme().muted,
      12,
    ).font_family("Menlo"),
  );
  if (item && name !== item.name)
    b.child(
      notice(
        "The new folder creates a new identity. History and permissions stay with the original automation.",
        "warning",
      ),
    );
  if (!item)
    b.child(rule()).child(
      enabledRow(p.enabled, (on, cx) => {
        p.enabled = on;
        cx.notify();
      }),
    );
  return {
    label: item ? "Rename in draft" : "Create draft",
    disabled: !!issue,
    apply() {
      const file = saveIdentity(
        d,
        item,
        name,
        p.label.value().trim(),
        p.enabled,
      );
      a.path = file.path;
      a.source = false;
    },
  };
}

export function enabledRow(on, change) {
  return row()
    .justify_between()
    .child(
      stack()
        .gap(4)
        .flex_1()
        .child(title("Enabled in repository", 15))
        .child(note("Run permission is separate on each machine.")),
    )
    .child(
      tabs(
        "automation-enabled",
        ["Off", "On"],
        on ? "On" : "Off",
        (value, cx) => change(value === "On", cx),
      ),
    );
}

function predicate(key = "", val = "") {
  return {
    key: input(key, "Field"),
    value: input(typeof val === "string" ? val : JSON.stringify(val), "Value"),
    original: val,
  };
}
function trigger(v, b, item, p) {
  const old = item.events[p.index];
  const schedule = p.triggerKind === "Schedule",
    custom = p.triggerKind === "Custom event";
  b.child(note(item.file.path).font_family("Menlo")).child(
    tabs(
      "trigger",
      ["Schedule", "Event", "Custom event"],
      p.triggerKind,
      (kind, cx) => {
        p.triggerKind = kind;
        cx.notify();
      },
    ),
  );
  const next = {
    ...old,
    provider: schedule
      ? "schedule"
      : custom
        ? "custom"
        : p.provider.value().trim(),
    event: schedule
      ? "cron_fired"
      : (custom ? p.custom : p.event).value().trim(),
  };
  let issue;
  if (schedule) {
    const cron = p.cron.value().trim(),
      name = p.name.value().trim();
    next.schedule = { ...old?.schedule, cron, name: name || undefined };
    b.child(field("Cron expression (UTC)", p.cron, false, 40)).child(
      note(
        "Minute, hour, day of month, month and day of week. Descriptors such as @daily also work.",
      ),
    );
    if (cron) {
      const times = cronPreview(cron, Date.now());
      const summary = triggerText(next);
      const preview = stack()
        .p(14)
        .gap(12)
        .border_1()
        .border_color(theme().border)
        .rounded(8)
        .child(
          row()
            .justify_between()
            .child(title(summary, 15))
            .child(note("cron_fired").font_family("Menlo")),
        );
      if (summary.includes(" at ")) {
        const days = row().flex_nowrap().gap(5),
          pick = cron.split(" ").at(-1);
        for (const [i, day] of [
          "Mon",
          "Tue",
          "Wed",
          "Thu",
          "Fri",
          "Sat",
          "Sun",
        ].entries()) {
          const matched =
            pick === "*" ||
            (pick === "1-5" ? i < 5 : Number(pick) === (i + 1) % 7);
          days.child(
            row()
              .flex_1()
              .justify_center()
              .rounded(5)
              .py(7)
              .bg(matched ? theme().accent.slice(0, 7) + "19" : theme().chrome)
              .child(text(day, matched ? theme().accent : theme().muted, 12)),
          );
        }
        preview.child(days);
      }
      if (times.issue)
        preview.child(
          text(
            times.issue + " This trigger cannot run on this Mac.",
            theme().ansi3,
          ),
        );
      else
        preview.child(
          note(
            "Next in UTC  ·  " +
              times.next
                .slice(0, 3)
                .map((t) => t.slice(5, 16).replace("T", " "))
                .join("  ·  "),
          ),
        );
      b.child(preview);
    }
    b.child(field("Schedule name (optional)", p.name, false, 40)).child(
      note("Only one schedule per automation can be unnamed."),
    );
    if (!cron) issue = "Enter a UTC cron expression.";
  } else {
    delete next.schedule;
    if (custom) b.child(field("Event name", p.custom, false, 40));
    else
      b.child(
        row()
          .child(field("Provider", p.provider, false, 40).flex_1())
          .child(field("Event", p.event, false, 40).flex_1()),
      );
    if (!custom)
      b.child(
        row()
          .child(note("Presets"))
          .child(
            button("preset-pr", "GitHub PR opened", (cx) => {
              p.provider.set_value("github");
              p.event.set_value("pull_request_opened");
              cx.notify();
            }),
          )
          .child(
            button("preset-issue", "Linear issue created", (cx) => {
              p.provider.set_value("linear");
              p.event.set_value("issue_created");
              cx.notify();
            }),
          ),
      );
    if (!next.provider || !next.event)
      issue = "Enter the provider and event name.";
    if (next.provider === "schedule")
      issue = "Use the Schedule tab for cron triggers.";
  }
  if (!schedule || p.filters.length) {
    b.child(rule())
      .child(
        row()
          .justify_between()
          .child(title("Filters", 15))
          .child(
            button("add-filter", "+ Add filter", (cx) => {
              p.filters.push(predicate());
              cx.notify();
            }),
          ),
      )
      .child(note("Every filter must match. Omitted fields match any value."));
    const entries = new Map();
    for (const [i, f] of p.filters.entries()) {
      b.child(
        row()
          .flex_nowrap()
          .child(field(null, f.key).flex_1())
          .child(note("is"))
          .child(field(null, f.value).flex_1())
          .child(
            button(
              "remove-filter-" + i,
              "×",
              (cx) => {
                p.filters.splice(i, 1);
                cx.notify();
              },
              "link",
            ),
          ),
      );
      const key = f.key.value().trim(),
        raw = f.value.value();
      if (
        !key ||
        entries.has(key) ||
        ["__proto__", "prototype", "constructor", "<<"].includes(key)
      )
        issue = "Choose a unique field name for every filter.";
      let value = raw;
      if (typeof f.original !== "string") {
        try {
          value = JSON.parse(raw);
        } catch {
          issue = "Keep the filter value valid JSON.";
        }
      }
      entries.set(key, value);
    }
    if (entries.size) next.filter = Object.fromEntries(entries);
    else delete next.filter;
  }
  const triggers = item.events.slice();
  triggers[p.index] = next;
  const local = checkFile(
    item.file.path,
    updateAutomation(item.raw, { triggers }),
  ).find((i) => i.field.startsWith("/triggers"));
  issue ??= local?.message;
  if (issue) b.child(text(issue, theme().blocked));
  const others = item.events.filter((_, i) => i !== p.index);
  if (others.length)
    b.child(rule())
      .child(note("Also triggered by"))
      .child(text(others.map(triggerText).join("  ·  ")));
  return {
    test: custom && !issue && example(v, b, next) ? next : null,
    label: old ? "Update trigger" : "Add trigger",
    disabled: !!issue,
    apply: () => editDefinition(v.factoryEdit, item, { triggers }),
  };
}

export function stagePatch(stage) {
  return {
    stage,
    worker: undefined,
    ...Object.fromEntries(runOverrides.map((key) => [key, undefined])),
  };
}
function overrides(v, b, item, p) {
  const d = v.factoryEdit,
    m = item.meta,
    worker = m.worker ?? d.form?.stages[0]?.worker;
  b.child(title(worker ?? "Foreman", 16)).child(
    note("These overrides apply only to " + item.label + "."),
  );
  b.child(
    tabs("override", ["Inherit", "Model", "Harness"], p.mode, (mode, cx) => {
      p.mode = mode;
      cx.notify();
    }),
  );
  if (p.mode === "Model") b.child(field("Model", p.model, false, 40));
  if (p.mode === "Harness")
    b.child(field("Harness (JSON)", p.harness, true, 88));
  b.child(field("Runner", p.runner, false, 40))
    .child(rule())
    .child(title("Required repositories", 15))
    .child(note("These are added to the worker’s requirements."));
  p.repos ??= [...(m.requiredRepos ?? [])];
  for (const repo of d.form?.repositories ?? []) {
    const i = p.repos.findIndex(
      (r) => r.name === repo.name && r.owner === repo.owner,
    );
    const workerRepos = d.form.workerRepositories?.[worker] ?? [];
    const inherited = workerRepos.some(
      (r) => r.name === repo.name && r.owner === repo.owner,
    );
    b.child(
      row()
        .justify_between()
        .child(text(repo.owner + "/" + repo.name))
        .child(
          inherited && i < 0
            ? note("From worker")
            : button(
                "toggle-repo-" + repo.name,
                i < 0 ? "+ Add" : "Remove",
                (cx) => {
                  if (i < 0)
                    p.repos.push({ owner: repo.owner, name: repo.name });
                  else p.repos.splice(i, 1);
                  cx.notify();
                },
              ),
        ),
    );
  }
  b.child(
    link(
      "advanced-automation",
      "Secrets and MCP servers",
      (cx) => {
        p.more = !p.more;
        cx.notify();
      },
      p.more ? "down" : "right",
      false,
      theme().muted,
    ).justify_start(),
  );
  const patch = {
    model: undefined,
    harness: undefined,
    runner: p.runner.value().trim() || undefined,
    requiredRepos: p.repos.length ? p.repos : undefined,
  };
  if (p.mode === "Model") patch.model = p.model.value().trim();
  if (p.more)
    for (const [key, label] of [
      ["secrets", "Secret names"],
      ["mcpServers", "MCP servers"],
    ]) {
      b.child(field(label + " (JSON)", p[key], false, 40));
    }
  let issue;
  try {
    if (p.mode === "Harness") patch.harness = JSON.parse(p.harness.value());
    for (const key of ["secrets", "mcpServers"])
      if (p[key])
        patch[key] = p[key].value().trim()
          ? JSON.parse(p[key].value())
          : undefined;
    issue = checkFile(item.file.path, updateAutomation(item.raw, patch)).find(
      (i) => !i.field.startsWith("/triggers"),
    )?.message;
  } catch {
    issue = "Enter valid JSON for these overrides.";
  }
  if (issue) b.child(text(issue, theme().blocked));
  return {
    label: "Apply to draft",
    disabled: !!issue,
    apply: () => editDefinition(d, item, patch),
  };
}

export function form(v, b, a, item) {
  const p = a.panel,
    d = v.factoryEdit;
  if (p.kind === "New automation" || p.kind === "Rename automation")
    return identity(v, b, a, item, p);
  if (p.kind === "Worker overrides") return overrides(v, b, item, p);
  if (p.kind === "Switch to stage") {
    const stages = (d.form?.stages ?? v.state.data.graph?.stages ?? []).map(
      (s) => [s.name, s.name],
    );
    b.child(
      options(
        v,
        "replacement-stage",
        p.stage,
        stages,
        (stage, cx) => {
          p.stage = stage;
          cx.notify();
        },
        "visual",
      ),
    ).child(
      note(
        "This stage uses its own worker settings. Switching removes the following settings from this automation.",
      ),
    );
    for (const key of ["worker", ...runOverrides])
      if (key in item.meta)
        b.child(
          row()
            .child(text("− " + key, theme().ansi1))
            .child(note(JSON.stringify(item.meta[key])).truncate()),
        );
    b.child(
      notice(
        "The trigger and prompt stay the same. The stage supplies its own worker.",
      ),
    );
    return {
      label: "Switch to stage",
      apply: () => editDefinition(d, item, stagePatch(p.stage)),
    };
  }
  if (p.kind === "Delete automation") {
    b.child(title("Delete " + item.label + "?", 17))
      .child(note("You can discard this change before saving."))
      .child(text("− " + item.file.path, theme().ansi1).font_family("Menlo"))
      .child(rule())
      .child(title("What happens next", 15))
      .child(
        text(
          "Saving removes the file. Activating the revision removes this automation from the active factory.",
        ),
      )
      .child(
        note(
          "Past runs stay in history. Queued and running deliveries keep their revision.",
        ),
      );
    return {
      label: "Delete from draft",
      danger: true,
      apply() {
        removeDefinition(d, item);
        a.path = null;
        a.source = false;
      },
    };
  }
  return trigger(v, b, item, p);
}

export function preparePanel(p, item) {
  if (p.kind === "New automation" || p.kind === "Rename automation") {
    p.label ??= input(
      item?.meta.displayName ?? "",
      "Nightly review",
      false,
      (label) => {
        if (!item && !p.manual)
          p.name.set_value(
            label
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, "")
              .slice(0, 64),
          );
      },
    );
    p.name ??= input(item?.name ?? "", "nightly-review", false, () => {
      p.manual = true;
    });
    p.enabled ??= true;
  } else if (p.kind === "Add trigger" || p.kind === "Edit trigger") {
    const old = item.events[p.index];
    p.triggerKind ??=
      old?.provider === "custom"
        ? "Custom event"
        : old && !old.schedule
          ? "Event"
          : "Schedule";
    p.cron ??= input(old?.schedule?.cron ?? "", "0 2 * * 1-5");
    p.name ??= input(old?.schedule?.name ?? "", "e.g. weekday-review");
    p.provider ??= input(old?.provider ?? "github", "github");
    p.event ??= input(old?.event ?? "", "pull_request_opened");
    p.custom ??= input(
      old?.provider === "custom" ? old.event : "",
      "deployment.failed",
    );
    p.filters ??= Object.entries(old?.filter ?? {}).map(([key, value]) =>
      predicate(key, value),
    );
  } else if (p.kind === "Worker overrides") {
    const m = item.meta;
    p.mode ??= m.model ? "Model" : m.harness ? "Harness" : "Inherit";
    p.model ??= input(m.model ?? "", "Model ID");
    p.harness ??= input(
      JSON.stringify(m.harness ?? { type: "codex" }, null, 2),
      "Harness JSON",
      true,
    );
    p.runner ??= input(m.runner ?? "", "Inherit from worker");
    for (const key of ["secrets", "mcpServers"]) {
      p[key] ??= input(
        m[key] ? JSON.stringify(m[key]) : "",
        "Blank to inherit",
      );
    }
  }
}
