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
  stack,
  path,
  controls,
} from "./shared.js";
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
    body.child(
      row().child(
        button("back-change", "← " + from, (cx) => v.back(cx), "", s.pending),
      ),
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
    const trials = all.filter((c) => c.comparison || c.running);
    if (!trials.length)
      body
        .child(heading("No experiments yet"))
        .child(
          note(
            "Compare a threshold on later tasks or run an offline builder benchmark. Results will appear here.",
          ),
        );
    group(
      v,
      body,
      "Running",
      trials.filter((c) => c.running),
    );
    group(
      v,
      body,
      "Completed",
      trials.filter((c) => !c.running && c.item.report?.state !== "canceled"),
    );
    group(
      v,
      body,
      "Canceled",
      trials.filter((c) => c.item.report?.state === "canceled"),
    );
    return;
  }
  if (!s.data.activeRevision) {
    factorySetup(v, body, data, locked);
    if (!s.setup && data.benchmarks?.length)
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

  if (data.issue) body.child(text(data.issue, theme().blocked));
  group(
    v,
    body,
    "Ready for review",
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
  const monitor = data.monitor;
  if (monitor) {
    const card = section("MONITORING   /   PRODUCTION")
      .child(
        row()
          .justify_between()
          .child(heading("Shadow threshold · " + monitor.threshold))
          .child(qualityLink(v, "monitor", monitor)),
      )
      .child(
        note(
          monitor.reviewed
            ? "Known outcome and usable score · " +
                monitor.labeled +
                " of " +
                monitor.reviewed +
                " reviewed"
            : "Waiting for the first production review on this revision.",
        ),
      );
    body.child(card);
  }
  discovery(v, body, data, locked, all);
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

function group(v, body, title, entries) {
  if (!entries.length) return;
  body.child(heading(title + "  ·  " + entries.length));
  for (const c of entries) {
    const card = section(c.type.toUpperCase() + "   /   " + c.status).child(
      row()
        .justify_between()
        .child(
          stack()
            .gap(4)
            .flex_1()
            .child(text(c.title).font_semibold())
            .child(note(c.summary)),
        )
        .child(
          button(
            "change-" + c.kind + "-" + c.id,
            c.ready
              ? "Review change"
              : c.running
                ? "View progress"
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

function discovery(v, body, data, locked, all) {
  const s = v.state;
  body.child(heading("Discovery"));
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
  const suggestions = data.patterns.filter((p) => !p.suppressed && !p.open);
  if (!suggestions.length && !data.instructions?.length && !data.issue)
    body.child(
      section("DISCOVERY")
        .child(text("No new suggestions"))
        .child(
          note(
            "One false positive opens a manual investigation. Ten distinct failures with the same reason in the last 100 eligible tasks flag a pattern.",
          ),
        ),
    );
  for (const p of suggestions) {
    const card = section(
      (p.automatic ? "REPEATED FAILURE" : "MANUAL INVESTIGATION") +
        "   /   " +
        p.taskType,
    );
    card
      .child(heading(p.reason))
      .child(
        text(
          `${p.support.length} of ${p.population} tasks · ${Math.round(p.affectedFraction * 100)}% affected`,
        ),
      )
      .child(
        note(
          `${p.falsePositives.length} false positives · ${p.counterexamples.length} counterexamples · ${p.missing.length} unknown labels · ${p.unscored.length} unavailable scores`,
        ),
      );
    if (p.priorReason)
      card.child(text("Previously rejected · " + p.priorReason));
    discoveryLinks(v, card, p, p.patternId);
    card.child(qualityLink(v, p.patternId, p));
    const submit = (cx, protocol) =>
      v.submit(cx, { command: "draft", pattern: p.patternId, protocol });
    card
      .child(
        note(
          "Draft a threshold increase of up to 0.3. The example protocol requires 20 pairs, two fewer false positives, zero extra good holds and zero check regressions. One replay, $0, five seconds.",
        ),
      )
      .child(
        row()
          .child(
            button(
              "explore-" + p.patternId,
              "Draft exploratory",
              (cx) => submit(cx, null),
              "",
              locked,
            ),
          )
          .child(
            button(
              "protocol-" + p.patternId,
              "Use example protocol",
              (cx) => submit(cx, data.illustration),
              "",
              locked,
            ),
          ),
      );
    body.child(card);
  }
  body.child(
    button(
      "examples",
      s.examples ? "Hide examples" : "Show two synthetic replays",
      (cx) => {
        s.examples = !s.examples;
        cx.notify();
      },
    ),
  );
  if (s.examples)
    for (const example of data.examples) replayView(v, body, example, true);
}
