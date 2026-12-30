import { cli } from "../config.js";
import { theme } from "herdr";
import { changes, selectedChange } from "./change-model.js";
import {
  row,
  text,
  note,
  heading,
  section,
  button,
  path,
  controls,
  notice,
} from "./shared.js";
import {
  groupTitle,
  metrics,
  panel,
  patchCard,
  quantity,
  configurationPair,
} from "./improve-ui.js";
import { fact, record, status, workFooter, workList } from "./work-ui.js";
import { rule } from "./workflow-ui.js";
import { replayView, discoveryLinks } from "./replay.js";
import { changeDetail, qualityLink } from "./change-detail.js";
import { factorySetup } from "./setup.js";

export function improveView(v, body) {
  const s = v.state,
    data = s.data.improve;
  if (s.proposal || s.benchmark || s.review) {
    const from =
      s.page === "Work"
        ? "Work"
        : s.page === "Experiments"
          ? "Experiments"
          : "Suggestions";
    if (!s.data.activeRevision)
      body.child(
        button("back-change", "← " + from, (cx) => v.back(cx), "", s.pending),
      );
    if (!data) return body.child(note("Loading comparison…"));
    const entry = selectedChange(s);
    if (!entry)
      return body.child(
        text(
          "The comparison changed or is no longer available. Return to " +
            from +
            " to see current evidence.",
          theme().blocked,
        ),
      );
    return changeDetail(v, body, entry);
  }
  if (!data) return body.child(note("Loading improvement evidence…"));
  const locked = !controls(v) || s.loading;
  const all = changes(s.data);
  if (s.page === "Experiments") {
    return experiments(v, body, all, locked);
  }
  if (s.page === "Setup") {
    factorySetup(v, body, locked);
    if (!s.setup && (data.benchmarks?.length || data.live?.length))
      body.child(
        button(
          "saved-experiments",
          "Saved benchmarks",
          (cx) => v.navigate(cx, "Experiments"),
          "",
          s.pending,
        ),
      );
    return;
  }

  if (s.investigation) return investigate(v, body);
  if (data.issue) body.child(text(data.issue, theme().blocked));
  group(
    v,
    body,
    "Needs your decision",
    all.filter((c) => c.ready),
  );
  const open = all.filter((c) => !c.ready && !c.decision);
  group(
    v,
    body,
    "In progress",
    open.filter(
      (c) => c.running || (c.item.draft && !c.item.stale && c.item.available),
    ),
  );
  discovery(v, body, data, all);
  if (data.monitor) {
    const m = data.monitor;
    body.child(
      row()
        .justify_between()
        .child(
          note(
            "Production · Threshold " +
              m.threshold +
              " · " +
              m.labeled +
              " of " +
              m.reviewed +
              " scored reviews",
          ),
        )
        .child(qualityLink(v, "monitor", m)),
    );
  }
  group(
    v,
    body,
    "Decided",
    all.filter((c) => c.decision),
  );
  group(
    v,
    body,
    "Other results",
    open.filter(
      (c) => !c.running && (!c.item.draft || c.item.stale || !c.item.available),
    ),
  );
}

function regressions(report) {
  const checks = report.checkRegressions?.length;
  return (
    quantity(report.losses, "regression") +
    (checks ? "  ·  " + quantity(checks, "check regression") : "")
  );
}

function group(v, body, title, entries) {
  if (!entries.length) return;
  const ready = entries.every((c) => c.ready);
  body.child(
    groupTitle(
      title,
      ready
        ? quantity(entries.length, "eligible change")
        : quantity(entries.length, "change"),
    ),
  );
  for (const c of entries) {
    const report = c.item.report;
    const meta =
      report && c.ready
        ? quantity(report.wins, "held-out win") + "  ·  " + regressions(report)
        : c.summary;
    const card = panel(
      c.type.toUpperCase() + (c.ready ? "" : "  /  " + c.status),
    ).child(
      record(
        v,
        c.title,
        meta,
        button(
          "change-" + c.kind + "-" + c.id,
          c.ready
            ? "Review change"
            : c.running
              ? "View progress"
              : c.decision?.followup
                ? "View follow-up"
                : c.comparison
                  ? "View evidence"
                  : "Open draft",
          (cx) => v.openEvidence(cx, c),
          c.ready ? "primary" : "",
          v.state.pending,
        ),
      ),
    );
    const f = c.decision?.followup;
    if (f)
      card.child(
        note(
          "Production · " +
            f.after.count +
            " of " +
            f.minimum +
            " required tasks · " +
            f.status,
        ),
      );
    body.child(card);
  }
}

function experiments(v, body, all, locked) {
  const builders = all.filter((c) => c.kind === "benchmark");
  const replays = all.filter((c) => c.kind === "threshold" && c.comparison);
  body.child(groupTitle("Builder comparisons", "Offline  ·  Pinned revisions"));
  if (!builders.length) body.child(note("No builder experiments yet."));
  else
    body.child(
      workList(
        builders.map((c) => {
          const { suite, report: r, plan } = c.item;
          const missed = r.tasks.reduce(
            (n, t) => n + (t.missing?.length ?? 0),
            0,
          );
          const total = plan?.order?.length;
          const summary =
            c.running && total
              ? total - missed + " of " + total + " trials"
              : quantity(r.wins, "win") + "  ·  " + regressions(r);
          const badge = status(
            c.ready ? "Eligible" : c.status,
            c.running
              ? "active"
              : c.ready || c.status === "Approved"
                ? "done"
                : r.verdict === "blocked"
                  ? "failed"
                  : "neutral",
          );
          const controls = [
            button(
              "experiment-" + c.id,
              c.ready ? "Review change" : c.running ? "Progress" : "Inspect",
              (cx) => v.openEvidence(cx, c),
              "",
              v.state.pending,
            ),
          ];
          if (c.running)
            controls.push(
              button(
                "cancel-benchmark-" + c.id,
                "Cancel benchmark",
                (cx) =>
                  v.submit(cx, {
                    command: "cancelBenchmark",
                    experiment: c.id,
                  }),
                "danger",
                locked,
              ),
            );
          return record(v, c.id, suite + "  ·  " + summary, badge, ...controls);
        }),
      ),
    );
  for (const plan of v.state.data.improve.configurations ?? [])
    planned(v, body, plan);
  liveComparisons(v, body);
  body.child(
    panel("HOW TO COMPARE")
      .child(
        text(
          "Import both revisions and run a local suite from this checkout. Compare the same tasks at the same commits.",
          theme().muted,
        ),
      )
      .child(text("node src/cli.ts benchmark list").font_family("Menlo")),
  );
  group(v, body, "Threshold comparisons", replays);
}

const liveStates = {
  authorized: ["Authorized", "neutral"],
  running: ["Running", "active"],
  interrupted: ["Interrupted", "neutral"],
  inspection: ["Needs inspection", "failed"],
  complete: ["Measured", "done"],
  budget: ["Stopped at limit", "neutral"],
  unmeasured: ["Usage unknown", "failed"],
  canceled: ["Canceled", "neutral"],
};
function liveComparisons(v, body) {
  const runs = v.state.data.improve.live ?? [];
  if (!runs.length) return;
  body
    .child(groupTitle("Live comparisons", "Live  ·  Real model requests"))
    .child(
      note(
        "Live results stay separate from offline comparisons and cannot be approved here.",
      ),
    );
  for (const run of runs) {
    const { tokens, report } = run;
    const used =
      tokens.used.toLocaleString("en-US") +
      " of " +
      tokens.ceiling.toLocaleString("en-US");
    const card = panel("LIVE")
      .child(
        record(
          v,
          run.id,
          run.suite +
            "  ·  " +
            quantity(report.wins, "win") +
            "  ·  " +
            quantity(report.losses, "regression"),
          status(...liveStates[run.state]),
        ),
      )
      .child(configurationPair(v, ...run.configurations))
      .child(
        fact(
          v,
          "Trials",
          run.trials +
            " of " +
            run.expectedTrials +
            "  ·  Limit " +
            run.maxTrials,
        ),
      )
      .child(
        fact(
          v,
          "Tokens",
          used + (tokens.unknown ? "  ·  Usage unknown for 1 trial" : ""),
          tokens.unknown ? theme().ansi3 : undefined,
        ),
      );
    if (run.estimatedUsd !== undefined)
      card.child(fact(v, "Estimated cost", "$" + run.estimatedUsd.toFixed(2)));
    if (run.inspect) card.child(notice(run.inspect.reason, "warning"));
    body.child(card);
  }
}

function planned(v, body, p) {
  const id = p.suite.slice(0, 40) + "-" + p.revision.slice(0, 8);
  const low = p.expectedTrials > p.maxTrials;
  const limits = panel("BEFORE YOU START")
    .child(
      fact(
        v,
        "Expected trials",
        p.expectedTrials +
          "  ·  " +
          quantity(p.tasks, "task") +
          " × 2 configurations × " +
          quantity(p.repetitions, "repeat"),
      ),
    )
    .child(
      fact(
        v,
        "Trial limit",
        quantity(p.maxTrials, "trial") +
          "  ·  " +
          quantity(p.timeoutMs / 1000, "second") +
          " each",
        low ? theme().ansi3 : undefined,
      ),
    )
    .child(
      fact(
        v,
        "Model cost",
        "$" +
          p.expectedCostUsd.toFixed(2) +
          " expected  ·  $" +
          p.costCeilingUsd.toFixed(2) +
          " ceiling",
      ),
    );
  if (low)
    limits.child(
      notice(
        "The trial limit stops this comparison early. Its result will be inconclusive.",
        "warning",
      ),
    );
  limits.child(
    note(
      "The frozen offline builder makes no model requests. This does not measure either model.",
    ),
  );
  body
    .child(groupTitle("Compare configurations", p.suite + "  ·  Offline"))
    .child(configurationPair(v, ...p.configurations))
    .child(limits)
    .child(
      panel("START FROM TERMINAL").child(
        path(
          "node '" +
            cli.replaceAll("'", "'\\''") +
            "' benchmark compare " +
            id +
            " " +
            p.suite,
          v.narrow,
        ),
      ),
    );
}

function discovery(v, body, data, all) {
  const s = v.state;
  const suggestions = data.patterns.filter((p) => !p.suppressed && !p.open);
  if (suggestions.length || data.instructions?.length)
    body.child(heading("Investigate"));
  const policy =
    "One false positive opens a manual investigation. A recurring pattern requires 10 distinct failures with the same reason in the last 100 eligible tasks.";
  if (
    !suggestions.length &&
    !data.instructions?.length &&
    !data.issue &&
    !all.some((c) => c.ready)
  )
    body.child(
      panel("DISCOVERY")
        .child(heading("No new suggestions"))
        .child(note(policy)),
    );
  for (const p of suggestions) {
    body.child(
      panel("SHADOW THRESHOLD" + (p.automatic ? "  /  REPEATED FAILURE" : ""))
        .child(
          record(
            v,
            p.reason,
            quantity(p.support.length, "confirmed defect") +
              " in " +
              quantity(p.population, "eligible task") +
              "  ·  " +
              quantity(p.falsePositives.length, "false positive"),
            button(
              "investigate-" + p.patternId,
              "Investigate",
              (cx) => {
                s.investigation = p.patternId;
                s.discovery = null;
                cx.notify();
              },
              "",
              s.pending,
            ),
          ),
        )
        .child(text(policy, theme().muted)),
    );
  }
  for (const hint of data.instructions || []) {
    const match = all.find(
      (c) =>
        c.item.suite === hint.suite &&
        !c.item.stale &&
        c.instruction === hint.instruction,
    );
    const card = section("BUILDER EXPERIMENT   /   " + hint.suite)
      .child(text(hint.instruction))
      .child(note("Discovery cases · " + hint.support.length));
    if (match)
      card.child(
        row()
          .child(
            button(
              "match-" + hint.suite + "-" + hint.source,
              "View matching experiment",
              (cx) => v.openEvidence(cx, match),
            ),
          )
          .child(note(match.item.id + " · " + match.status)),
      );
    else
      card
        .child(
          note(
            "Run this in the project checkout to test the edit on held-out cases.",
          ),
        )
        .child(
          path(
            "node '" +
              cli.replaceAll("'", "'\\''") +
              "' improve experiment " +
              hint.suite.slice(0, 25) +
              "-" +
              hint.source.slice(0, 10) +
              " " +
              hint.suite +
              " " +
              hint.source,
            v.narrow,
          ),
        );
    body.child(card);
  }
  body.child(rule()).child(
    row()
      .child(
        button(
          "examples",
          s.examples ? "Hide examples" : "Show two synthetic replays",
          (cx) => {
            s.examples = !s.examples;
            cx.notify();
          },
        ),
      )
      .child(note("Separate from production evidence")),
  );
  if (s.examples)
    for (const example of data.examples) replayView(v, body, example, true);
}

function pattern(s) {
  return s.data.improve?.patterns.find(
    (p) => p.patternId === s.investigation && !p.suppressed && !p.open,
  );
}
function investigate(v, body) {
  const s = v.state,
    p = pattern(s);
  if (!p)
    return body.child(
      notice(
        "This suggestion changed. Return to Suggestions to review the latest evidence.",
        "warning",
      ),
    );
  const { monitor, illustration: r } = s.data.improve;
  body
    .child(
      patchCard("factory.yaml", [
        { kind: "context", line: "  x-herdr:" },
        { kind: "removed", line: "-   shadowThreshold: " + monitor.threshold },
        { kind: "added", line: "+   shadowThreshold: " + monitor.target },
      ]),
    )
    .child(
      metrics(v, [
        [
          "Supporting defects",
          p.support.length,
          quantity(p.population, "eligible task"),
        ],
        [
          "Counterexamples",
          p.counterexamples.length,
          "Accepted recommendations",
        ],
        [
          "Missing outcomes",
          p.missing.length,
          quantity(p.unscored.length, "unavailable score"),
        ],
      ]),
    )
    .child(
      panel("EVIDENCE POLICY")
        .child(
          text(
            "Reserve these tasks for discovery. Only new, reviewed production tasks count toward the comparison.",
            theme().muted,
          ),
        )
        .child(
          text(
            "The example protocol requires " +
              r.minPairs +
              " pairs, " +
              r.minReduction +
              " fewer false positives, no extra good holds and no check regressions. Exploratory drafts cannot be approved.",
            theme().muted,
          ),
        ),
    );
  const card = panel("DISCOVERY")
    .child(text(p.reason))
    .child(
      note(
        p.taskType +
          " · " +
          quantity(p.falsePositives.length, "false positive") +
          " · " +
          Math.round(p.affectedFraction * 100) +
          "% affected",
      ),
    );
  if (p.priorReason) card.child(note("Previously rejected · " + p.priorReason));
  discoveryLinks(v, card, p, p.patternId);
  body.child(card.child(qualityLink(v, p.patternId, p)));
}

export function investigationFooter(v) {
  const s = v.state,
    p = pattern(s);
  if (!p) return null;
  const locked = !controls(v) || s.loading;
  const draft = (cx, protocol) =>
    v.submit(cx, { command: "draft", pattern: p.patternId, protocol });
  return workFooter(
    v,
    note("No change until approval"),
    row()
      .child(
        button(
          "explore-" + p.patternId,
          "Draft exploratory",
          (cx) => draft(cx, null),
          "",
          locked,
        ),
      )
      .child(
        button(
          "protocol-" + p.patternId,
          "Use example protocol",
          (cx) => draft(cx, s.data.improve.illustration),
          "primary",
          locked,
        ),
      ),
  );
}
