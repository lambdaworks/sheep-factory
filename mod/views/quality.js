import { label } from "../model.js";
import {
  short,
  row,
  text,
  note,
  heading,
  section,
  button,
  field,
  badge,
} from "./shared.js";

export function qualityView(v, body) {
  const s = v.state,
    q = s.data.quality;
  if (!q) return body.child(note("Loading quality…"));
  const tasks = q.taskCount ?? q.cases.length;
  const names = {
    firstPass: "First-pass acceptance",
    coverage: "Shadow coverage",
    precision: "Precision",
    falsePositives: "False positives",
    goodHeld: "Good changes held",
    agreement: "Agreement",
  };
  const card = section("OUTCOMES   /   SELECT A COUNT TO INSPECT TASKS");
  let selected = null;
  const count = (id, title, ids) => {
    if (s.metric === id) selected = new Set(ids);
    return button(
      "cases-" + id,
      title,
      (cx) => {
        s.metric = s.metric === id ? null : id;
        cx.notify();
      },
      s.metric === id ? "selected" : "",
    );
  };
  if (s.qualityOrigin)
    body.child(
      row().child(
        button(
          "back-quality",
          s.qualityOrigin.proposal || s.qualityOrigin.benchmark
            ? "← Change"
            : "← Suggestions",
          (cx) => v.back(cx),
          "",
          s.pending,
        ),
      ),
    );
  const filters = section(
    "QUALITY   /   " + (q.taskCount ?? q.cases.length) + " TASKS",
  );
  const cohorts = row();
  for (const [id, title] of [
    ["production", "Production"],
    ["demo", "Demo"],
  ])
    cohorts.child(
      button(
        "cohort-" + id,
        title,
        (cx) => v.filterQuality(cx, id),
        q.filters.cohort === id ? "selected" : "",
        s.loading,
      ),
    );
  cohorts.child(
    button(
      "toggle-filters",
      s.showFilters ? "Hide filters" : "Filters",
      (cx) => {
        s.showFilters = !s.showFilters;
        cx.notify();
      },
    ),
  );
  cohorts.child(
    button(
      "month",
      "Last 30 days",
      (cx) => {
        const today = new Date().toISOString().slice(0, 10);
        v.filters.to.set_value(today);
        v.filters.from.set_value(
          new Date(Date.parse(today) - 29 * 86400000)
            .toISOString()
            .slice(0, 10),
        );
        v.filterQuality(cx, q.filters.cohort);
      },
      "",
      s.loading,
    ),
  );
  body.child(cohorts);
  const { revision, taskType, evaluator, from, to, cohort } = q.filters;
  body.child(
    note(
      [
        label(cohort),
        taskType,
        revision && "Revision " + short(revision),
        evaluator,
        from || to
          ? (from || "Start") + " – " + (to || "Today") + " UTC"
          : "All dates",
        tasks + (tasks === 1 ? " task" : " tasks"),
      ]
        .filter(Boolean)
        .join("  ·  "),
    ),
  );
  if (s.showFilters) {
    for (const line of [
      [
        ["taskType", "Task type"],
        ["revision", "Revision prefix"],
        ["evaluator", "Evaluator"],
      ],
      [
        ["from", "From · UTC"],
        ["to", "Through · UTC"],
      ],
    ]) {
      const fields = row();
      for (const [id, title] of line)
        fields.child(field(title, v.filters[id]).w(162));
      filters.child(fields);
    }
    filters.child(
      row()
        .child(
          button(
            "filter",
            "Apply filters",
            (cx) => v.filterQuality(cx, q.filters.cohort),
            "primary",
            s.loading,
          ),
        )
        .child(
          button(
            "clear",
            "Reset",
            (cx) => {
              for (const f of Object.values(v.filters)) f.set_value("");
              v.filterQuality(cx, q.filters.cohort);
            },
            "",
            s.loading,
          ),
        )
        .child(note("Dates use YYYY-MM-DD")),
    );
    body.child(filters);
  }
  const highlights = row();
  for (const [key, title, unit] of [
    ["firstPass", "First pass", "labeled"],
    ["agreement", "Agreement", "scored"],
    ["falsePositives", "False positives", "recommended"],
  ]) {
    const m = q.metrics[key];
    highlights.child(
      section(title.toUpperCase())
        .flex_1()
        .min_w(134)
        .child(
          heading(m.value === null ? "—" : Math.round(m.value * 100) + "%"),
        )
        .child(
          row()
            .gap(4)
            .child(count(key, String(m.numerator.length), m.numerator))
            .child(
              count(key + "-all", "of " + m.denominator.length, m.denominator),
            ),
        )
        .child(
          note(
            unit + (m.denominator.length === 1 ? " delivery" : " deliveries"),
          ),
        ),
    );
  }
  body
    .child(highlights)
    .child(
      note(
        "Select a count to see the deliveries behind it. A false positive is a recommended patch with an owner-confirmed defect.",
      ),
    );
  if (!q.cases.length) {
    body
      .child(heading("No matching deliveries"))
      .child(
        note(
          revision || taskType || evaluator || from || to
            ? "Open Filters to widen the selection."
            : cohort === "production"
              ? "Choose Demo to inspect fixture results."
              : "Run the reminders demo to collect evidence.",
        ),
      );
    return;
  }
  if (q.trend?.length) {
    const trend = section("MONTHLY OUTCOMES   /   UTC");
    const rate = (m) =>
      m.value === null
        ? "—"
        : Math.round(m.value * 100) +
          "% (" +
          m.numerator.length +
          "/" +
          m.denominator.length +
          ")";
    for (const t of q.trend.slice(-6))
      trend.child(
        text(
          t.month +
            "    First pass " +
            rate(t.firstPass) +
            "    Agreement " +
            rate(t.agreement),
        ),
      );
    body.child(trend);
  }
  for (const [key, name] of Object.entries(names)) {
    if (["firstPass", "agreement", "falsePositives"].includes(key)) continue;
    const m = q.metrics[key];
    card.child(
      row()
        .child(text(name).w(175))
        .child(
          heading(m.value === null ? "—" : Math.round(m.value * 100) + "%").w(
            60,
          ),
        )
        .child(count(key, String(m.numerator.length), m.numerator))
        .child(
          count(key + "-all", "of " + m.denominator.length, m.denominator),
        ),
    );
  }
  const c = q.cost;
  card.child(
    row()
      .child(
        text(
          "Cost per acceptance · " +
            (c.perAccepted === null
              ? "Unknown"
              : "$" + c.perAccepted.toFixed(2)) +
            (c.complete ? "" : " · incomplete"),
        ),
      )
      .child(
        count("cost", c.known + "/" + c.attempts + " costs", c.contributors),
      )
      .child(count("accepted", c.accepted.length + " accepted", c.accepted)),
  );
  card.child(
    row()
      .child(
        text(
          "Median review · " +
            (q.medianReviewMs === null
              ? "—"
              : (q.medianReviewMs / 1000).toFixed(1) + " s"),
        ),
      )
      .child(
        count(
          "reviews",
          q.reviews.length + " reviews",
          q.reviews.map((r) => r.runId),
        ),
      ),
  );
  body.child(card);
  const gaps = row();
  for (const [key, ids] of Object.entries(q.gaps))
    if (ids.length)
      gaps.child(
        count(
          "gap-" + key,
          (key === "taskScoreGaps" ? "Task score gaps" : label(key)) +
            " · " +
            ids.length,
          ids,
        ),
      );
  body.child(
    section("COVERAGE GAPS AND CORRECTIONS")
      .child(gaps)
      .child(
        note(
          "Only on-time first candidates with known outcomes count toward agreement.",
        ),
      ),
  );
  const cases = q.cases.filter((item) => !selected || selected.has(item.runId));
  body.child(
    row()
      .child(heading("Evidence · " + cases.length))
      .child(
        button("all-cases", "All tasks", (cx) => {
          s.metric = null;
          cx.notify();
        }),
      ),
  );
  if (s.metric) {
    const name = s.metric.replace(/-all$/, "");
    body.child(
      note(
        (names[name] || label(name)) +
          (s.metric.endsWith("-all") ? " · Denominator" : ""),
      ),
    );
  }
  for (const item of cases) {
    const g = item.gates[0],
      score = g?.shadow;
    body.child(
      section(item.taskType + "   /   " + item.started.slice(0, 10))
        .child(
          row()
            .child(
              button("evidence-" + item.runId, item.runId, (cx) =>
                v.navigate(cx, "Quality", item.runId),
              ),
            )
            .child(badge(item.state))
            .child(note(short(item.revision) + " · " + item.evaluator)),
        )
        .child(
          text(
            [
              g?.action || (!g ? "No candidate" : "Awaiting decision"),
              g?.reasonKind,
              score?.status === "scored" ? score.label : score?.status,
              item.taskScore?.label || item.taskScore?.status,
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        ),
    );
  }
}
