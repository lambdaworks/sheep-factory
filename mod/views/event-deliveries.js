import { sourcePicker } from "./entry.js";
import { theme } from "herdr";
import {
  button,
  controls,
  icon,
  note,
  notice,
  row,
  short,
  stack,
  text,
} from "./shared.js";
import { fact, record, status, workFooter, workList } from "./work-ui.js";
import { rule, title } from "./workflow-ui.js";
import { selector } from "./selector.js";

const outcomes = {
  dispatched: ["Dispatched", "done"],
  pending: ["Pending", "waiting"],
  rejected: ["Rejected", "failed"],
  duplicate: ["Duplicate", "neutral"],
};
const filters = (t) =>
  Object.entries(t.filter ?? {})
    .map(([k, v]) => k + " = " + JSON.stringify(v))
    .join("\n") || "Any payload";
const permission = (r) =>
  r.enabled
    ? status("Authorized", "done")
    : status(r.issue ? "Unavailable" : "Needs authorization", "waiting");

function show(v, r, review = false) {
  return (cx) => {
    v.state.eventPage = { id: r.id, review: review ? r.review : null };
    cx.notify();
  };
}
function access(v, r, operation) {
  return (cx) =>
    v.submit(cx, {
      command: "eventAccess",
      key: r.id,
      review:
        operation === "authorize" && r.spec.target?.stage
          ? { review: r.review, sourceRun: v.state.eventPage.sourceRun }
          : r.review,
      operation,
    });
}
export function eventList(v, b) {
  const rows = v.state.data.eventRows;
  if (!rows?.length) return;
  b.child(title("Event deliveries", 16))
    .child(
      workList(
        rows.map((r) => {
          const { label, trigger } = r.spec;
          const actions = [permission(r)];
          if (!r.enabled && !r.issue)
            actions.push(
              button("access-" + r.id, "Review access", show(v, r, true)),
            );
          actions.push(button("history-" + r.id, "History", show(v, r)));
          return record(
            v,
            label,
            trigger.event + " · " + filters(trigger).replaceAll("\n", " · "),
            ...actions,
          );
        }),
      ),
    )
    .child(title("Runs", 16));
}

function review(v, b, r) {
  const { spec } = r;
  b.child(
    row().child(title(spec.label, 19).flex_1()).child(permission(r)),
  ).child(
    note("automations/" + spec.automation + "/automation.md").font_family(
      "Menlo",
    ),
  );
  const card = stack()
    .p(16)
    .gap(11)
    .border_1()
    .border_color(theme().border)
    .rounded(9)
    .child(
      row()
        .child(icon("zap", theme().accent))
        .child(
          title(spec.sources ? "GitHub event" : "Custom event", 15).flex_1(),
        )
        .child(text(spec.trigger.event).font_family("Menlo")),
    )
    .child(rule())
    .child(fact(v, "Checkout", v.state.data.root))
    .child(
      fact(
        v,
        "Factory",
        short(spec.revision) + "  ·  generation " + spec.generation,
      ),
    )
    .child(fact(v, "Required filters", filters(spec.trigger)));
  if (spec.sources)
    card.child(fact(v, "Webhook source", spec.sources.join(", ")));
  card
    .child(rule())
    .child(
      fact(
        v,
        spec.target?.stage ? "Stage" : "Worker",
        (spec.target?.stage ?? spec.target?.worker ?? "Foreman") +
          "  ·  Workers  ·  " +
          spec.task.seconds +
          "s per stage",
      ),
    )
    .child(fact(v, "Run prompt", spec.task.task))
    .child(fact(v, "Acceptance", spec.task.acceptance))
    .child(fact(v, "Task type", spec.taskType));
  if (spec.target)
    card.child(
      note("Read-only report. The event payload is used only for matching."),
    );
  if (spec.target?.stage) card.child(sourcePicker(v, v.state.eventPage));
  if (spec.task.bugId) card.child(fact(v, "Bug ID", spec.task.bugId));
  b.child(card)
    .child(
      stack()
        .child(title("Only this checkout on this Mac", 15))
        .child(
          note(
            "A new factory generation needs fresh approval. Pausing delivery clears pending events. Runs already in progress will continue.",
          ),
        ),
    )
    .child(
      notice(
        "Each new matching delivery can start a run and incur model charges.",
        "warning",
      ),
    );
  return workFooter(
    v,
    note("Authorizing won’t start a run"),
    row()
      .child(button("event-cancel-review", "Cancel", show(v, r), "link"))
      .child(
        button(
          "authorize-event",
          "Authorize on this Mac",
          access(v, r, "authorize"),
          "primary",
          !controls(v) ||
            v.state.loading ||
            !!(spec.target?.stage && !v.state.eventPage.sourceRun),
        ),
      ),
  );
}
function receipt(v, item, i) {
  const [caption, tone] = outcomes[item.status];
  const details = row().child(note(item.detail).flex_1());
  if (item.runId)
    details.child(
      button(
        "event-run-" + i,
        "Open run",
        (cx) => v.navigate(cx, "Runs", item.runId),
        "link",
      )
        .text_color(theme().accent)
        .tooltip(item.runId),
    );
  return stack()
    .child(
      row()
        .child(text(item.deliveryId).font_family("Menlo"))
        .child(status(caption, tone))
        .child(note("Gen " + item.generation))
        .child(note(item.utc + " UTC")),
    )
    .child(details);
}
export function eventPage(v, b) {
  const s = v.state,
    page = s.eventPage;
  const r = s.data.eventRows?.find((r) => r.id === page.id);
  if (
    !r ||
    (page.review && (page.review !== r.review || r.enabled || r.issue))
  ) {
    b.child(
      s.loading
        ? note("Reading event triggers…")
        : notice(
            "The active trigger or its permission changed. Reopen it in Runs.",
            "warning",
          ),
    );
    return;
  }
  if (page.review) return review(v, b, r);
  const { spec } = r;
  const header = row()
    .child(title(spec.label, 19).flex_1())
    .child(permission(r));
  if (!r.issue)
    header.child(
      r.enabled
        ? button(
            "pause-event",
            "Pause delivery",
            access(v, r, "pause"),
            "",
            !controls(v) || s.loading,
          )
        : button("review-event", "Review access", show(v, r, true)),
    );
  b.child(header).child(
    row()
      .child(icon("zap", theme().accent))
      .child(text(spec.trigger.event).font_family("Menlo"))
      .child(note("This Mac  ·  generation " + spec.generation)),
  );
  if (r.issue) b.child(notice(r.issue, "warning"));
  const choices = { all: ["All outcomes"], ...outcomes };
  const filter = page.filter ?? "all";
  b.child(rule()).child(
    row()
      .justify_between()
      .child(title("Delivery history", 15))
      .child(
        selector(
          v,
          "outcome-filter",
          choices[filter][0],
          "settings",
          Object.entries(choices).map(([key, [label]]) => ({
            id: "outcome-" + key,
            label,
            selected: filter === key,
            pick(cx) {
              page.filter = key;
              cx.notify();
            },
          })),
          { right: true },
        ),
      ),
  );
  const items = r.recent.filter(
    (item) => filter === "all" || item.status === filter,
  );
  if (items.length)
    b.child(workList(items.map((item, i) => receipt(v, item, i))));
  else
    b.child(
      note(
        r.recent.length
          ? "No recent deliveries match this filter."
          : "No deliveries yet. Test previews don’t appear here.",
      ),
    );
  return workFooter(
    v,
    note("Last 50 attempts  ·  Payloads are hidden"),
    button("event-definition", "View automation", (cx) => {
      if (!controls(v) || v.sync(cx)) return;
      v.navigate(cx, "Blueprint", null, null, {
        section: "Automations",
        eventPath: "automations/" + spec.automation + "/automation.md",
      });
      cx.notify();
    }),
  );
}
