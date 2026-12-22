import { theme } from "herdr";
import { groupTitle, metrics, panel, quantity } from "./improve-ui.js";
import { workList, record, fact, tab } from "./work-ui.js";
import { rule } from "./workflow-ui.js";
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
  stack,
} from "./shared.js";

const names = {
  firstPass: "First-pass acceptance",
  coverage: "Shadow coverage",
  precision: "Precision",
  falsePositives: "False positives",
  goodHeld: "Good changes held",
  agreement: "Agreement",
};

export function qualitySelection(q, key) {
  if (!key || !q) return null;
  const name = key.replace(/-all$/, ""),
    all = key.endsWith("-all");
  const ids =
    q.metrics[name]?.[all ? "denominator" : "numerator"] ??
    {
      cost: q.cost.contributors,
      accepted: q.cost.accepted,
      reviews: q.reviews.map((r) => r.runId),
    }[key] ??
    q.gaps[key.slice(4)];
  const selected = new Set(ids);
  const cases = q.cases.filter((c) => selected.has(c.runId));
  const title =
    (names[name] || label(name.replace(/^gap-/, ""))) +
    (all ? " · Denominator" : "");
  return { title, cases };
}

export function qualityControls(v, header) {
  const s = v.state,
    q = s.data.quality;
  if (!q) return;
  const cohorts = header.gap(8);
  for (const [id, title] of [
    ["production", "Production"],
    ["demo", "Demo"],
  ])
    cohorts.child(
      tab(
        "cohort-" + id,
        title,
        (cx) => v.filterQuality(cx, id),
        q.filters.cohort === id,
        s.loading,
      ),
    );
  cohorts.child(row().flex_1());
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
}

function meter(n, total, color) {
  const t = theme();
  const track = row()
    .gap(0)
    .flex_nowrap()
    .h(10)
    .rounded(3)
    .bg(t.raised)
    .flex_1();
  if (n) track.child(stack().h(10).rounded(3).bg(color).w(0).flex_grow(n));
  if (n < total)
    track.child(
      stack()
        .w(0)
        .flex_grow(total - n),
    );
  return track;
}

function scorerResults(v, body, scorers) {
  if (!scorers.length) return;
  const t = theme(),
    narrow = v.workspaceWidth < 500;
  const card = panel().child(
    row()
      .justify_between()
      .child(text("SCORERS", t.muted, 11).font_family("Menlo"))
      .child(note("Latest result per task")),
  );
  scorers.forEach((s, i) => {
    if (i) card.child(rule());
    const names = [...new Set(s.results.map((r) => r[s.kind]).filter(Boolean))];
    const target = [label(s.kind), names.join(", ")]
      .filter(Boolean)
      .join("  ·  ");
    const missing = s.results.length - s.scored;
    const copy = stack().gap(2).child(text(s.name)).child(note(target));
    const result = stack()
      .w(130)
      .gap(2)
      .child(
        text(
          s.scored ? s.passed + " of " + s.scored + " passed" : "No scores",
          t.foreground,
          12,
        ).font_family("Menlo"),
      );
    if (missing) result.child(text(missing + " without a score", t.ansi3, 12));
    const line = row().flex_nowrap().gap(12);
    if (narrow) card.child(copy);
    else line.child(copy.w(200));
    card.child(line.child(meter(s.passed, s.scored, t.ansi2)).child(result));
  });
  body
    .child(card)
    .child(
      note(
        "A retried task counts once. Results without a score stay out of the pass count.",
      ),
    );
}

export function qualityView(v, body) {
  const s = v.state,
    q = s.data.quality,
    t = theme();
  if (!q) return body.child(note("Loading quality…"));
  const { revision, taskType, evaluator, from, to, cohort } = q.filters;
  const selected = qualitySelection(q, s.metric);
  if (selected) return evidence(v, body, q, selected);
  if (v.workspaceWidth < 555) {
    const line = row();
    qualityControls(v, line);
    body.child(line);
  }
  const card = section("OUTCOMES   /   SELECT A COUNT TO INSPECT TASKS");
  const count = (key, caption, prefix = "cases-") =>
    button(prefix + key, caption, (cx) => {
      s.metric = key;
      cx.notify();
    });
  const filters = panel("FILTERS");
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
  const { firstPass: first, agreement, falsePositives: fp } = q.metrics;
  const reviewed = first.denominator.length;
  const rate = (m) =>
    m.value === null ? "—" : Math.round(m.value * 100) + "%";
  const fraction = (m) => m.numerator.length + " of " + m.denominator.length;
  body.child(
    groupTitle(
      "Delivery quality",
      [quantity(reviewed, "reviewed task"), taskType]
        .filter(Boolean)
        .join("  ·  "),
    ),
  );
  if (revision || evaluator || from || to)
    body.child(
      note(
        [
          revision && "Revision " + short(revision),
          evaluator,
          (from || to) && (from || "Start") + " – " + (to || "Today") + " UTC",
        ]
          .filter(Boolean)
          .join("  ·  "),
      ),
    );
  body.child(
    metrics(v, [
      ["First pass", rate(first), fraction(first) + " tasks"],
      ["Agreement", rate(agreement), fraction(agreement) + " decisions"],
      [
        "False positives",
        fp.numerator.length,
        quantity(fp.denominator.length, "recommendation"),
        fp.numerator.length ? t.ansi1 : t.foreground,
      ],
    ]),
  );
  scorerResults(v, body, q.scorers ?? []);
  if (reviewed) {
    const labeled = new Set(first.denominator);
    const defects = q.cases.filter(
      (c) =>
        c.gates[0]?.reasonKind === "defect" &&
        c.gates[0]?.action !== "accept" &&
        labeled.has(c.runId),
    ).length;
    const outcomes = panel("REVIEWED OUTCOMES");
    for (const [caption, n, color] of [
      ["Accepted on first try", first.numerator.length, t.ansi2],
      ["Confirmed defects", defects, t.ansi1],
    ]) {
      const track = meter(n, reviewed, color);
      const line = row().flex_nowrap().gap(12);
      if (v.workspaceWidth < 500) outcomes.child(text(caption));
      else line.child(text(caption).w(160));
      outcomes.child(
        line
          .child(track)
          .child(text(n + " of " + reviewed, color, 12).font_family("Menlo")),
      );
    }
    outcomes
      .child(
        note(
          "A false positive is a recommended patch with an owner-confirmed defect. Inspect the original patches and checks.",
        ),
      )
      .child(
        row()
          .child(count("falsePositives", "False positives"))
          .child(count("agreement", "Agreement")),
      );
    body
      .child(outcomes)
      .child(
        note(
          "First reviewed candidates only. Later attempts keep their own evidence.",
        ),
      );
  }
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
  body.child(
    row().child(
      button(
        "quality-details",
        s.qualityDetails
          ? "Hide detailed metrics"
          : "All metrics and deliveries",
        (cx) => {
          s.qualityDetails = !s.qualityDetails;
          cx.notify();
        },
      ),
    ),
  );
  if (!s.qualityDetails) return;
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
    const m = q.metrics[key];
    card.child(
      row()
        .child(text(name).w(175))
        .child(
          heading(m.value === null ? "—" : Math.round(m.value * 100) + "%").w(
            60,
          ),
        )
        .child(count(key, String(m.numerator.length), "outcome-"))
        .child(count(key + "-all", "of " + m.denominator.length)),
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
      .child(count("cost", c.known + "/" + c.attempts + " costs"))
      .child(count("accepted", c.accepted.length + " accepted")),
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
      .child(count("reviews", q.reviews.length + " reviews")),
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
  body.child(
    groupTitle(
      "Evidence",
      q.cases.length + (q.cases.length === 1 ? " delivery" : " deliveries"),
    ),
  );
  caseList(v, body, q.cases);
}

function caseList(v, body, cases) {
  const titles = new Map(v.state.data.runs.map((r) => [r.runId, r.title]));
  if (!cases.length)
    return body.child(note("No deliveries match this metric."));
  body.child(
    workList(
      cases.map((item) => {
        const g = item.gates[0],
          score = g?.shadow;
        const meta = [
          score?.status === "scored"
            ? "Score " + (score.value?.toFixed(1) ?? "—")
            : score?.status,
          g?.reason || g?.action || label(item.state),
          item.taskScore?.label || item.taskScore?.status,
        ]
          .filter(Boolean)
          .join("  ·  ");
        return record(
          v,
          titles.get(item.runId) || item.runId,
          meta,
          button(
            "evidence-" + item.runId,
            g ? "Inspect patch" : "Inspect run",
            (cx) => v.navigate(cx, "Quality", item.runId),
          ).tooltip(
            item.runId +
              " · " +
              short(item.revision) +
              " · " +
              item.started.slice(0, 10),
          ),
        );
      }),
    ),
  );
}

function evidence(v, body, q, selected) {
  const { cohort, revision, from, to, evaluator } = q.filters;
  const common = (values) => {
    const set = new Set(values);
    return set.size === 1 ? values[0] : null;
  };
  const threshold = common(
    selected.cases.map((c) => c.gates[0]?.shadow?.threshold),
  );
  if (v.state.metric === "falsePositives")
    body.child(
      note(
        (threshold != null
          ? "Recommended at " + threshold + " or higher."
          : "Recommended by the shadow evaluator.") +
          " The owner reported a confirmed defect.",
      ),
    );
  caseList(v, body, selected.cases);
  const dates =
    from || to
      ? (from || "Start") + " – " + (to || "Today") + " UTC"
      : "All dates";
  const covered = q.metrics.coverage;
  body.child(
    panel("SCOPE")
      .child(
        fact(
          v,
          "Revision",
          short(
            common(q.cases.map((c) => c.revision)) ||
              revision ||
              "All revisions",
          ),
        ),
      )
      .child(
        fact(
          v,
          "Evaluator",
          (evaluator ||
            common(q.cases.map((c) => c.evaluator)) ||
            "All evaluators") +
            (threshold != null ? "  ·  threshold " + threshold : ""),
        ),
      )
      .child(fact(v, "Cohort", label(cohort) + "  ·  " + dates))
      .child(
        fact(
          v,
          "Missing scores",
          q.gaps.missing.length +
            " of " +
            covered.denominator.length +
            " presented tasks",
        ),
      ),
  );
}
