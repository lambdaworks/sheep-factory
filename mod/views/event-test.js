import { Editor, EditorState } from "gpui-base";
import { theme } from "herdr";
import {
  eventExample,
  eventIssue,
  matchEvent,
  payloadObject,
} from "../check.js";
import {
  button,
  controls,
  icon,
  note,
  notice,
  row,
  stack,
  text,
} from "./shared.js";
import { rule, title } from "./workflow-ui.js";
import { fact, status, workFooter } from "./work-ui.js";

export function example(v, b, trigger) {
  const issue = eventIssue(trigger);
  if (issue) {
    b.child(notice(issue, "warning"));
    return false;
  }
  const { event, filter = {} } = trigger;
  b.child(rule())
    .child(
      row()
        .justify_between()
        .child(title("Test from the checkout", 15))
        .child(
          button(
            "copy-event",
            v.factoryEdit.automation.panel.copied ===
              eventExample(event, filter)
              ? "Copied"
              : "Copy command",
            (cx) => v.submit(cx, { command: "copyEvent", event, filter }),
            "link",
            !controls(v),
          ).text_color(theme().accent),
        ),
    )
    .child(
      text(eventExample(event, filter), theme().foreground, 12)
        .font_family("Menlo")
        .bg(theme().chrome)
        .p(12)
        .rounded(7),
    )
    .child(
      note(
        "Run in this checkout with $cli set to the Factory CLI. The command previews the active revision.",
      ),
    );
  return true;
}

export function startTest(p, trigger, cx) {
  const sample = JSON.stringify(trigger.filter ?? {}, null, 2);
  const editor = EditorState.new({
    language: "json",
    value: sample,
    font_size: 13,
    font_family: "Menlo",
    soft_wrap: true,
    folding: false,
    tab_size: 2,
  });
  editor.on("change", (_, cx) => cx.notify());
  p.test = { trigger, sample, editor };
  cx.notify();
}

function parse(value) {
  try {
    const payload = JSON.parse(value);
    if (payloadObject(payload)) return { payload };
    return { issue: "Enter a JSON object." };
  } catch (error) {
    const location = error.message.match(/line \d+ column \d+/)?.[0];
    return {
      issue:
        "Invalid JSON" +
        (location ? " at " + location : "") +
        ". Check the payload.",
    };
  }
}

function sameFilter(a = {}, b = {}) {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((key) => Object.hasOwn(b, key) && a[key] === b[key])
  );
}

function results(v, b, item, test) {
  const { trigger, payload } = test;
  const rows = (v.state.data.eventTriggers ?? []).filter(
    (r) => r.trigger.event === trigger.event,
  );
  const active = rows.find(
    (r) =>
      r.automation === item.name &&
      sameFilter(trigger.filter, r.trigger.filter),
  );
  const candidates = [
    {
      ...active,
      trigger,
      label: item.label,
      automation: item.name,
      draft: true,
    },
    // Sibling triggers of this automation are alternatives in real routing.
    ...rows.filter(
      (r) =>
        r.automation !== item.name ||
        (r !== active && !sameFilter(trigger.filter, r.trigger.filter)),
    ),
  ];
  const matches = candidates.map((r) => ({
    ...r,
    result: matchEvent(r.trigger, trigger.event, payload),
  }));
  const total = (list) => new Set(list.map((r) => r.automation)).size;
  const count = total(matches.filter((r) => r.result.matched));
  b.child(
    row()
      .justify_between()
      .child(
        title(count + " of " + total(matches) + " automations matched", 18),
      )
      .child(note("No runs started")),
  ).child(
    row()
      .child(icon("zap", theme().accent))
      .child(text(trigger.event).font_family("Menlo")),
  );
  for (const [index, r] of matches.entries()) {
    const { matched, fields, issue } = r.result;
    const card = stack()
      .p(14)
      .gap(10)
      .border_1()
      .border_color(theme().border)
      .rounded(8);
    const head = row().child(title(r.label, 15).flex_1());
    if (r.draft) head.child(note("Draft"));
    card.child(
      head.child(
        status(matched ? "Matched" : "No match", matched ? "done" : "neutral"),
      ),
    );
    if (issue) card.child(notice(issue, "warning"));
    for (const f of fields) {
      const expected = JSON.stringify(r.trigger.filter[f.key]);
      const actual = Object.hasOwn(payload, f.key)
        ? JSON.stringify(payload[f.key])
        : "missing";
      const color = f.matched ? theme().done : theme().blocked;
      card.child(
        row()
          .items_start()
          .child(icon(f.matched ? "check" : "error", color))
          .child(note(f.key).w(v.narrow ? 85 : 120))
          .child(
            text(
              f.matched
                ? expected
                : "Expected " + expected + ", received " + actual,
              color,
              12,
            )
              .font_family("Menlo")
              .flex_1(),
          ),
      );
    }
    if (!fields.length)
      card.child(note("No filters. Any payload matches this event."));
    if (matched) {
      const access = row().child(
        note(
          !r.id
            ? "Review and activate this trigger before granting access."
            : (r.issue ??
                (r.enabled
                  ? "Authorized on this Mac."
                  : "This Mac needs permission to start runs.")),
        ).flex_1(),
      );
      if (r.id && !r.enabled && !r.issue)
        access.child(
          button(
            "event-review-" + index,
            "Review access",
            (cx) => {
              if (!controls(v) || v.sync(cx)) return;
              v.navigate(cx, "Runs");
              v.state.eventPage = { id: r.id, review: r.review };
              cx.notify();
            },
            "",
            !controls(v),
          ),
        );
      card.child(rule()).child(access);
    }
    b.child(card);
  }
  if (active)
    b.child(
      notice(
        "The draft trigger matches generation " +
          active.generation +
          ". Access applies only to the active revision.",
      ),
    );
}

export function testView(v, b, h, item, p) {
  const t = p.test;
  const back = (cx) => {
    if (t.payload) t.payload = null;
    else p.test = null;
    cx.notify();
  };
  h.child(button("event-test-back", "←", back, "link"))
    .child(title(t.payload ? "Test results" : "Test trigger", 19).flex_1())
    .child(status("Dry run", "active"));
  if (t.payload) return results(v, b, item, t);
  const raw = t.editor.value();
  const { issue } = parse(raw);
  b.child(row().child(title(item.label, 17)).child(status("Draft", "active")))
    .child(note(item.file.path).font_family("Menlo"))
    .child(fact(v, "Provider", "custom"))
    .child(fact(v, "Event name", t.trigger.event))
    .child(
      row()
        .justify_between()
        .child(title("JSON payload", 15))
        .child(
          button(
            "event-reset",
            "Reset sample",
            (cx) => {
              t.editor.set_value(t.sample);
              cx.notify();
            },
            "link",
          ).text_color(theme().accent),
        ),
    )
    .child(
      stack()
        .p(10)
        .rounded(8)
        .border_1()
        .border_color(theme().border)
        .bg(theme().chrome)
        .child(Editor.new(t.editor).h(165).bg(theme().chrome))
        .child(rule())
        .child(
          row()
            .justify_between()
            .child(status(issue ?? "Valid JSON", issue ? "failed" : "done"))
            .child(note(raw.split("\n").length + " lines")),
        ),
    )
    .child(
      notice(
        "Checks this draft and other active automations. The sample stays local and is discarded when you close the test.",
      ),
    );
}

export function testFooter(v, p) {
  const t = p.test;
  const close = (cx) => {
    p.test = null;
    cx.notify();
  };
  const actions = row();
  if (t.payload)
    actions
      .child(
        button("event-edit-payload", "Edit payload", (cx) => {
          t.payload = null;
          cx.notify();
        }),
      )
      .child(button("event-done", "Done", close, "primary"));
  else
    actions.child(button("event-cancel", "Cancel", close, "link")).child(
      button(
        "event-preview",
        "Preview matches",
        (cx) => {
          t.payload = parse(t.editor.value()).payload;
          cx.notify();
        },
        "primary",
        !!parse(t.editor.value()).issue,
      ),
    );
  return workFooter(
    v,
    note(t.payload ? "Sample discarded when you close" : "No runs will start"),
    actions,
  );
}
