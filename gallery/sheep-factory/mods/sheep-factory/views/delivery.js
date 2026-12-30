import { answers, gateActions, gateDetails, gateView } from "./gates.js";
import * as host from "herdr";
import { theme, run, terminals } from "herdr";
import {
  label,
  terminalFor,
  elapsed,
  viewerTab,
  parallelNote,
} from "../model.js";
import {
  short,
  row,
  text,
  literalText,
  markdown,
  note,
  heading,
  section,
  button,
  field,
  badge,
  notice,
  path,
  controls,
  stack,
  armed,
} from "./shared.js";

import { workList, record, status, tab, fact, workFooter } from "./work-ui.js";
import { groupTitle } from "./improve-ui.js";
import { diffText } from "./diff.js";
import {
  artifactActions,
  artifactList,
  artifactPage,
  openArtifact,
} from "./artifacts.js";
import { patch } from "./patch.js";
import {
  acceptanceBlocker,
  canDecide,
  checkSummary,
  reviewKey,
} from "./run-model.js";

function spaceName(r) {
  const title = (r.task?.task ?? r.runId).split("\n")[0].trim();
  return title.length > 40 ? title.slice(0, 39).trimEnd() + "…" : title;
}

function runTab(r) {
  return viewerTab(r.runId, terminals(), host.panes?.() ?? []);
}

function worktreeButton(r) {
  return button(
    "open-worktree",
    runTab(r) ? "Show run in Herdr" : "Open worktree in Herdr",
    () => {
      const tab = runTab(r);
      const space = tab
        ? host.spaces?.().find((s) => s.tabs.some((t) => t.id === tab))
        : null;
      if (!space)
        return run("space.new", {
          name: spaceName(r),
          folder: r.worktree,
          focus: true,
        });
      run("space.select", { id: space.id });
      run("tab.select", { id: tab });
    },
  ).tooltip(
    r.worktree +
      " · Look, don’t edit: changes here make the run fail its checks.",
  );
}

function terminalButton(id, event) {
  if (!event || !terminalFor(event, terminals())) return null;
  return button(id, "Open terminal", () => {
    if (terminalFor(event, terminals()))
      run("terminal.peek", { terminal: event.terminal });
  }).tooltip(event.terminal);
}

function pathEvidence(v, body, r) {
  const view = v.run;
  const open = (cx, section) => {
    view.trace = section;
    cx.notify();
  };
  const visits = r.visits ?? [];
  const routes = (r.routeLog ?? []).filter((event) => event.conditions);
  const branches = routes.map((event, index) =>
    record(
      v,
      event.from + " → " + (event.to || "No match"),
      "Attempt " +
        event.attempt +
        "  ·  " +
        event.at.slice(11, 19) +
        " UTC  ·  " +
        event.matches.filter(Boolean).length +
        " matched",
      button(
        "inspect-route-" + index,
        "View route",
        (cx) => open(cx, index),
        "link",
      ),
    ),
  );
  if (view.trace === "sessions") {
    body.child(
      row()
        .justify_between()
        .child(heading("Sessions"))
        .child(
          button("close-trace", "← Timeline", (cx) => open(cx, null), "link"),
        ),
    );
    const sessions = new Map();
    for (const visit of visits) {
      if (!sessions.has(visit.session)) sessions.set(visit.session, []);
      sessions.get(visit.session).push(visit);
    }
    for (const [id, turns] of sessions) {
      const first = turns[0],
        last = turns.at(-1);
      const card = section(first.worker + "  ·  Attempt " + first.attempt)
        .child(fact(v, "Session ID", id))
        .child(fact(v, "Steps", turns.map((step) => step.name).join(" → ")))
        .child(
          note(
            turns.length > 1
              ? "Same session across " + turns.length + " calls"
              : "New session",
          ),
        );
      if (first.parent) card.child(fact(v, "Inside", first.parent));
      if (last.inputs) card.child(fact(v, "Declared input", last.inputs));
      if (last.outputs) card.child(fact(v, "Expected result", last.outputs));
      if (last.summary && !last.parent)
        card
          .child(note("Returned"))
          .child(markdown("returned-" + id, last.summary));
      body.child(card);
    }
    return true;
  }
  const route = routes[view.trace];
  if (route) {
    body.child(
      row()
        .justify_between()
        .child(heading("Route evidence"))
        .child(
          button("close-trace", "← Timeline", (cx) => open(cx, null), "link"),
        ),
    );
    body.child(heading(route.from + " → " + (route.to || "No match")));
    body.child(
      workList(
        route.conditions.map((edge, j) => {
          const selected = route.matches.indexOf(true) === j;
          return record(
            v,
            j + 1 + "   " + edge.stage,
            edge.when,
            status(
              selected
                ? "Selected"
                : route.matches[j]
                  ? "Matched · skipped"
                  : "No match",
              selected ? "done" : "neutral",
            ),
          );
        }),
      ),
    );
    body.child(
      section("ROUTE EVIDENCE")
        .child(text(route.reason))
        .child(
          note(
            route.to
              ? "The coordinator selected the first match."
              : "No condition matched. The run paused.",
          ),
        ),
    );
    body.child(
      note(
        "Attempt " +
          route.attempt +
          "  ·  " +
          route.at +
          "  ·  " +
          short(r.revision),
      ),
    );
    return true;
  }
  if (visits.length) {
    body.child(
      row()
        .justify_between()
        .child(heading("Execution path"))
        .child(
          button(
            "inspect-sessions",
            "Sessions",
            (cx) => open(cx, "sessions"),
            "link",
          ),
        ),
    );
    let branch = 0;
    const path = [];
    for (const [index, visit] of visits.entries()) {
      if (visit.mode === "route") {
        if (branches[branch]) path.push(branches[branch++]);
        continue;
      }
      if (visit.parent) continue;
      path.push(
        record(
          v,
          visit.at.slice(11, 19) + "   " + visit.name,
          reported(
            "visit-" + index,
            visit.summary,
            [visit.worker, visit.mode, "Attempt " + visit.attempt]
              .filter(Boolean)
              .join("  ·  "),
          ),
        ),
      );
    }
    path.push(...branches.slice(branch));
    if (path.length) body.child(workList(path));
  } else if (branches.length)
    body.child(section("ORDERED ROUTES").child(workList(branches)));
  return false;
}
import { names as harnessNames, method } from "./harnesses.js";
function timeline(v, body, r) {
  if (r.pins) {
    const workers = section("WORKER HARNESSES");
    for (const [name, pin] of Object.entries(r.pins))
      workers.child(
        fact(
          v,
          name,
          [
            harnessNames[pin.type] + " " + pin.version,
            pin.model,
            pin.reasoningLevel,
            method(pin),
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      );
    body.child(workers);
  }
  if (r.pendingGate) gateDetails(body, r.pendingGate);
  answers(body, r);
  if (r.replaces) body.child(fact(v, "Replaces", r.replaces));
  if (pathEvidence(v, body, r)) return;
  if (r.policyEvents?.length) {
    const panel = section("BEFORE FILE WRITES");
    for (const e of r.policyEvents) {
      panel.child(
        fact(
          v,
          label(e.outcome),
          label(e.origin) +
            " hook " +
            e.order +
            " · " +
            e.worker +
            " · Attempt " +
            e.attempt +
            (e.path ? " · " + e.tool + " " + e.path : ""),
        ),
      );
    }
    const last = r.policyEvents.at(-1);
    if (last.blocked ?? last.outcome !== "logged")
      panel.child(note("Write blocked before any files were changed."));
    body.child(panel);
  }
  body
    .child(fact(v, "Factory revision", short(r.revision)))
    .child(fact(v, "Base commit", short(r.base)));
  const entries = [...r.events].reverse().map((e) => {
    const name = e.occurred.slice(11, 19) + " UTC    " + label(e.event);
    const meta = [
      e.attempt && "Attempt " + e.attempt,
      e.stage && label(e.stage),
      e.decision && e.reason,
    ];
    const actions = [];
    if (e.terminal && ["bound", "launched"].includes(e.event)) {
      const open = terminalButton("terminal-" + e.version, e);
      if (open) actions.push(open);
      else meta.push(e.terminal + " unavailable");
    }
    return record(v, name, meta.filter(Boolean).join("  ·  "), ...actions);
  });
  if (entries.length) body.child(workList(entries));
  const meta = section("RUN DETAILS")
    .child(
      text(r.runId + "  ·  " + r.adapter + "  ·  " + (r.taskType || "Bug fix")),
    )
    .child(text(r.task.task))
    .child(note(r.task.acceptance))
    .child(path("Base " + r.base + "\nRevision " + r.revision, v.narrow));
  if (r.candidate)
    meta.child(path("Candidate " + r.candidate.digest, v.narrow));
  if (r.gate) meta.child(path("Evidence " + r.gate.evidenceDigest, v.narrow));
  body.child(meta);
}
function scoreList(v, body, r) {
  const { scores, taskScore } = r.quality;
  const all = scores ?? (taskScore ? [taskScore] : []);
  if (!all.length) return;
  body.child(groupTitle("Scores", "Recorded when the run closed")).child(
    workList(
      all.map((score) => {
        const { kind, stage, worker, attempt } = score.result ?? {};
        const target = !stage
          ? "Task"
          : (kind === "worker" ? worker + " in " : "") +
            label(stage) +
            "  ·  Attempt " +
            attempt;
        const scored = score.status === "scored";
        const tone = !scored ? "neutral" : score.passed ? "done" : "failed";
        const timing =
          score.latencyMs === undefined ? [] : [score.latencyMs + " ms"];
        return stack()
          .child(
            record(
              v,
              target,
              [score.name, score.model, ...timing].join("  ·  "),
              status(label(scored ? score.label : score.status), tone),
            ),
          )
          .child(text(score.rationale || score.rubric));
      }),
    ),
  );
  body.child(note("Scores are advisory. Your decision stays separate."));
}

function history(v, body, r) {
  const s = v.state,
    t = theme();
  if (r.quality) {
    const gates = [...r.quality.gates.entries()];
    if (s.page !== "Quality") gates.reverse();
    for (const [i, g] of gates) {
      if (!g.action) continue;
      const score = g.shadow;
      const card = section("REVIEWED ATTEMPT " + g.attempt)
        .child(path(g.digest, v.narrow))
        .child(
          text(
            [label(g.action), g.reasonKind, g.reason]
              .filter(Boolean)
              .join(" · "),
          ),
        )
        .child(note("Owner decision " + g.decided));
      if (score.status === "scored") {
        card
          .child(
            heading(
              "Shadow " + score.label + "   " + score.value + "/" + score.scale,
            ),
          )
          .child(
            note(
              score.version +
                " · threshold " +
                score.threshold +
                " · " +
                score.at,
            ),
          )
          .child(text(score.rubric))
          .child(note(score.rationale));
      } else card.child(note("Shadow · " + label(score.status)));
      if (g.attempt !== r.attempt || g.digest !== r.candidate?.digest) {
        const item = r.quality.evidence[i];
        card.child(
          button(
            "evidence-" + g.gateId,
            s.expanded === g.gateId
              ? "Hide prior evidence"
              : "Inspect prior evidence",
            (cx) => {
              s.expanded = s.expanded === g.gateId ? null : g.gateId;
              cx.notify();
            },
          ),
        );
        if (s.expanded === g.gateId) {
          card.child(diffText("prior-" + g.gateId, item.candidate.diff));
          card.child(
            path(
              [
                ...(item.regression ? [item.regression.log] : []),
                item.check.log,
                item.review.summary,
                ...item.review.findings.map((f) => f.evidence),
              ].join("\n"),
              v.narrow,
            ),
          );
        }
      }
      body.child(card);
    }
    scoreList(v, body, r);
    for (const c of r.quality.corrections)
      body.child(text("Later correction · " + c.reason, t.blocked));
  }
}

function inspection(v, body, r) {
  if (r.routeBlocked) {
    body
      .child(notice(r.reason, "warning"))
      .child(
        note(
          "Cancel this run to release the project. The recorded route and evidence remain in Timeline & details.",
        ),
      );
    return;
  }
  if (!r.hasJob && r.cursor && r.routeLog?.length && !r.routePending) {
    body.child(heading("Continue at " + r.cursor));
    body.child(notice(r.reason || "The last transition is saved.", "warning"));
    body.child(
      note(
        "No worker is claimed. Resume uses the saved inputs and leaves completed calls intact.",
      ),
    );
    const last = r.visits?.at(-1);
    if (last)
      body.child(
        fact(
          v,
          "Last call",
          last.name + "  ·  " + last.at.slice(11, 19) + " UTC",
        ),
      );
    body.child(fact(v, "Next stage", r.cursor));
    routeLink(v, body, r);
    return;
  }
  const open = terminalButton("live-terminal", r.terminal);
  body
    .child(
      notice(
        r.reason || "This run needs inspection before work can continue.",
        "warning",
      ),
    )
    .child(
      section("LAST RECORDED STATE")
        .child(fact(v, "Stage", label(r.stage) + "  ·  Attempt " + r.attempt))
        .child(fact(v, "Run", r.runId))
        .child(fact(v, "Terminal", open ? r.terminal.terminal : "Unavailable"))
        .child(fact(v, "Factory", short(r.revision))),
    );
  if (open) body.child(row().child(open));
  body
    .child(heading("Check the existing attempt"))
    .child(
      text(
        "The project stays reserved until the coordinator confirms the worker has exited. Resume checks the recorded execution before launching more work. If the worker stopped without a result, close the attempt.",
        theme().muted,
      ),
    );
}

function reported(id, value, meta) {
  if (!value) return meta;
  const body = markdown(id, value, theme().muted);
  return meta ? stack().gap(4).child(note(meta)).child(body) : body;
}

function progress(v, body, r, results) {
  const rich = (stage, value, fallback) =>
    reported("progress-" + stage, value) || fallback;
  const reports = (before) =>
    (r.reports ?? [])
      .filter((item) => item.beforeBuild === before)
      .map((item) => [
        "analysis-" + item.index,
        label(item.name),
        item,
        rich("analysis-" + item.index, item.summary),
      ]);
  const analysis = [
    "analysis",
    r.analysisName || "Analysis",
    false,
    "Read-only analysis",
  ];
  const stages = r.entry
    ? [
        [
          "analysis",
          r.entry.stage || r.entry.worker,
          r.reports?.at(-1),
          r.entry.sourceRun
            ? "Read-only report from " + r.entry.sourceRun
            : "Read-only worker report",
        ],
      ]
    : [
        [
          "scope",
          "Scope",
          r.scope,
          rich("scope", r.scope?.behavior, "Identify the relevant files."),
        ],
        ...reports(true),
        ...(r.stage === "analysis" && !r.candidate ? [analysis] : []),
        [
          "build",
          "Build",
          r.candidate,
          rich("build", r.summary, "Prepare the patch."),
        ],
        ...(r.regression || r.stage === "regression"
          ? [
              [
                "regression",
                "Base comparison",
                r.regression,
                "Run new tests against the original code.",
              ],
            ]
          : []),
        [
          "check",
          "Independent checks",
          r.check,
          r.check?.argv?.join(" ") || "Run the configured checks.",
        ],
        ...reports(false),
        ...(r.stage === "analysis" && r.candidate ? [analysis] : []),
        [
          "review",
          "Review",
          r.review,
          rich("review", r.review?.summary, "Inspect the candidate."),
        ],
        [
          "owner",
          "Owner decision",
          false,
          "You decide what stays on this Mac.",
        ],
      ];
  if (r.stage === "route") {
    const next = !r.scope ? "scope" : r.candidate ? "review" : "build";
    if (r.entry)
      stages.push([
        "route",
        "Check gate condition",
        false,
        "Reviewing the report",
      ]);
    else
      stages.splice(
        stages.findIndex(([id]) => id === next),
        0,
        ["route", "Assess routes", false, "Checking conditions in order"],
      );
  }
  const entries = stages.map(([stage, name, complete, info], index) => {
    const current = stage === r.stage && !complete;
    const result = results.find((item) => item.key === stage);
    const state = complete
      ? result?.ok === false
        ? status("Failed", "failed")
        : result?.ok === null
          ? status(result.title, "neutral")
          : status("Complete", "done")
      : r.state === "queued"
        ? status("Not started", "neutral")
        : current
          ? badge(r.state)
          : status(stage === "owner" ? "Waiting" : "Queued", "neutral");
    const open =
      current &&
      ["running", "canceling"].includes(r.state) &&
      terminalButton("live-terminal", r.terminal);
    return record(
      v,
      String(index + 1).padStart(2, "0") + "    " + name,
      info,
      state,
      ...(open ? [open] : []),
    );
  });
  body.child(workList(entries));
  if (r.terminal && !terminalFor(r.terminal, terminals()))
    body.child(
      note(
        "Live terminal unavailable. Recorded events are in Timeline & details.",
      ),
    );
  if (r.state === "queued") {
    const working = parallelNote(v.state.data.parallel);
    body.child(
      note(
        (working
          ? working + " This run starts on its own when one stops working."
          : "This run starts on its own when a slot frees up.") +
          " The task, factory and base commit are fixed now.",
      ),
    );
  }
  if (
    r.state === "running" &&
    v.state.data.runs.find((item) => item.runId === r.runId)?.managed
  )
    body.child(
      note("You can close the panel. The coordinator will keep running."),
    );
}

function routeLink(v, body, r) {
  const routes = r.routeLog?.filter((step) => step.conditions);
  if (!routes?.length) return;
  const step = routes.at(-1);
  body.child(
    row().child(
      button(
        "last-route",
        "View route  ·  " + step.from + " → " + (step.to || "No match"),
        (cx) => {
          v.run.tab = "timeline";
          v.run.trace = routes.length - 1;
          cx.notify();
        },
        "link",
      ),
    ),
  );
}

function checks(v, body, r) {
  const prior = r.quality?.gates.findLast(
    (g) => g.action && g.attempt < r.attempt,
  );
  if (prior && !v.run.action)
    body.child(
      row()
        .justify_between()
        .child(heading("Attempt " + r.attempt))
        .child(
          button(
            "prior-attempt",
            "View attempt " + prior.attempt,
            (cx) => {
              v.state.expanded = prior.gateId;
              v.run.tab = "history";
              cx.notify();
            },
            "link",
          ),
        ),
    );
  routeLink(v, body, r);
  const t = theme(),
    entries = [],
    logs = [];
  for (const { key, title, ok } of checkSummary(r)) {
    const result = status(
      ok === null
        ? "Neutral"
        : ok
          ? key === "regression"
            ? "Reproduced"
            : "Passed"
          : "Failed",
      ok === null ? "neutral" : ok ? "done" : "failed",
    );
    if (key === "review") {
      entries.push(
        record(
          v,
          "Independent review",
          reported("review-summary", r.review.summary),
          result,
        ),
      );
      for (const [index, f] of r.review.findings.entries())
        entries.push(
          markdown(
            "finding-" + index,
            "**" + label(f.severity) + "**  ·  " + f.evidence,
            f.severity === "blocking" ? t.blocked : t.foreground,
          ),
        );
      continue;
    }
    const check = r[key];
    if (check.skipped) {
      entries.push(
        record(
          v,
          "Automated checks",
          "This factory has checks: []. Your review is the only gate.",
          status("Skipped", "neutral"),
        ),
      );
      continue;
    }
    const info = [
      check.argv?.join(" "),
      title,
      "Exit " + check.exit,
      check.durationMs != null ? check.durationMs + " ms" : null,
      check.nodeVersion,
    ]
      .filter(Boolean)
      .join("  ·  ");
    entries.push(
      record(
        v,
        key === "check" ? "Candidate tests" : "Original implementation",
        info,
        result,
      ),
    );
    const log = check.log
      ? literalText("log-" + v.run.key + "-" + key, check.log)
      : note("No output recorded.");
    if (ok === false) entries.push(log);
    else
      logs.push(
        section(
          key === "check" ? "TEST OUTPUT" : "BASE COMPARISON OUTPUT",
        ).child(log),
      );
  }
  body.child(workList(entries));
  for (const report of r.reports ?? [])
    body.child(
      section(
        report.name.toUpperCase() +
          (report.beforeBuild && r.attempt > 1
            ? " · REUSED FROM ATTEMPT 1"
            : " · READ ONLY"),
      ).child(
        markdown("report-" + report.name + "-" + report.index, report.summary),
      ),
    );
  if (canDecide(r, "accept") && !v.run.action)
    body.child(
      row().child(
        button(
          "accept-note",
          "Add acceptance note",
          (cx) => v.beginDecision(cx, r, "accept"),
          "",
          !controls(v),
        ),
      ),
    );
  for (const log of logs) body.child(log);
}

function retained(v, body, r, results) {
  body
    .child(
      notice(
        "Patch kept locally. Your checkout and remote branches are unchanged.",
        "success",
      ),
    )
    .child(
      section("RETAINED BRANCH")
        .child(fact(v, "Branch", r.branch))
        .child(
          fact(
            v,
            "Candidate",
            r.candidate?.tree?.slice(0, 12) || short(r.candidate?.digest),
          ),
        )
        .child(fact(v, "Factory revision", short(r.revision)))
        .child(
          fact(v, "Checks", results.map((item) => item.title).join("  ·  ")),
        ),
    );
  const decisions = (r.quality?.gates ?? []).filter((g) => g.action).reverse();
  if (decisions.length)
    body.child(heading("Decisions")).child(
      workList(
        decisions.map((g) => {
          const name =
            {
              accept: "Accepted locally",
              rework: "Rework requested",
              discard: "Discarded",
            }[g.action] || label(g.action);
          const meta = [
            g.reasonKind === "defect"
              ? "Confirmed defect"
              : g.reasonKind && label(g.reasonKind),
            g.reason,
            g.decided && g.decided.slice(11, 16) + " UTC",
          ]
            .filter(Boolean)
            .join("  ·  ");
          return record(
            v,
            "Attempt " + g.attempt + "  ·  " + name,
            meta,
            g.action === "accept"
              ? badge("accepted")
              : button("inspect-" + g.gateId, "Inspect", (cx) => {
                  v.state.expanded = g.gateId;
                  v.run.tab = "history";
                  cx.notify();
                }),
          );
        }),
      ),
    );
}

function reviewStatus(body, r, results, current) {
  const blocker = acceptanceBlocker(r);
  if (blocker && !r.issue && r.state === "await_owner") {
    const remedy =
      r.attempt < r.limit
        ? "Request rework or discard the patch."
        : "No attempts remain. You can discard the patch.";
    body.child(notice(blocker + ". " + remedy, "error"));
  } else if (results.length) {
    const line = row().gap(14);
    for (const item of results)
      line.child(
        status(
          item.title,
          item.ok === null ? "neutral" : item.ok ? "done" : "failed",
        ),
      );
    body.child(line);
  }
  if (current !== "checks")
    for (const [index, f] of (r.review?.findings || []).entries())
      if (f.severity === "blocking")
        body.child(
          markdown(
            "blocking-" + index,
            "**Blocking**  ·  " + f.evidence,
            theme().blocked,
          ),
        );
}

function ended(r) {
  return ["failed", "canceled"].includes(r.state);
}

function endedAt(r) {
  const at = (r.events ?? []).findLast((e) => e.state === r.state)?.occurred;
  return at ? at.slice(0, 10) + "  ·  " + at.slice(11, 16) + " UTC" : "Unknown";
}

function worktreeState(r) {
  if (r.worktree)
    return (
      r.workName + "  ·  " + (r.dismissed?.kept ? "kept, has changes" : "kept")
    );
  return r.workName + "  ·  removed";
}

function endedView(v, body, r) {
  const failed = r.state === "failed";
  body.child(
    section("WHAT HAPPENED")
      .child(fact(v, "Stage", label(r.stage) + "  ·  Attempt " + r.attempt))
      .child(fact(v, failed ? "Failed" : "Canceled", endedAt(r)))
      .child(fact(v, "Worktree", worktreeState(r)))
      .child(fact(v, "Factory", short(r.revision))),
  );
  body.child(
    heading(
      r.dismissed
        ? "Dismissed"
        : r.candidate
          ? "This patch can’t be accepted"
          : "Nothing to review",
    ),
  );
  const next =
    "Run again starts a new run with the same task." +
    (r.dismissed
      ? ""
      : " Dismiss removes the worktree and moves this run to Dismissed. Its timeline stays.");
  body.child(
    note(
      r.dismissed
        ? (r.dismissed.kept
            ? "The worktree has files that changed, so it was kept at " +
              r.worktree +
              ". "
            : "The worktree was removed. ") + next
        : r.candidate
          ? "The patch didn’t pass, so there is nothing to accept. Read it under Patch or in the worktree. " +
            next
          : (failed
              ? "No patch was recorded, so there is nothing to accept or discard. "
              : "The run stopped before it recorded a patch. ") + next,
    ),
  );
  const actions = row()
    .gap(8)
    .child(
      button("ended-timeline", "Timeline & details", (cx) => {
        v.run.tab = "timeline";
        cx.notify();
      }),
    );
  if (r.worktree) actions.child(worktreeButton(r));
  body.child(actions);
}

function dismissView(v, body, r) {
  body
    .child(heading("Dismiss this run?"))
    .child(
      note(
        "Dismiss clears the " +
          (r.state === "failed" ? "failed" : "canceled") +
          " run from Runs. Nothing about its history is lost.",
      ),
    )
    .child(
      section("WHAT CHANGES")
        .child(
          fact(
            v,
            "Worktree",
            r.worktree ? r.workName + " is removed" : "Already removed",
          ),
        )
        .child(fact(v, "Runs", "Moves to Dismissed"))
        .child(fact(v, "Timeline", "Kept, with the failure reason"))
        .child(fact(v, "Quality", "Unchanged")),
    )
    .child(
      notice(
        "If the worktree has files you changed, Dismiss keeps it and tells you where it is.",
      ),
    );
}

function liveRun(r) {
  return ["queued", "running", "canceling", "failed", "canceled"].includes(
    r.state,
  );
}
export function runTabs(v, r) {
  const view = v.run,
    results = checkSummary(r),
    live = liveRun(r),
    accepted = r.state === "accepted" && r.branch;
  const options = [];
  if (r.pendingGate) options.push(["gate", "Question"]);
  if (r.state === "reported") options.push(["report", "Report"]);
  if (r.state === "inspection") options.push(["inspection", "Inspection"]);
  if (ended(r)) options.push(["ended", "What happened"]);
  if (live) options.push(["progress", "Progress"]);
  if (accepted) options.push(["retained", "Retained branch"]);
  if (r.candidate)
    options.push([
      "patch",
      view.files.length
        ? "Patch  ·  " +
          view.files.length +
          (view.files.length === 1 ? " file" : " files")
        : "Patch",
    ]);
  if (r.artifacts?.length)
    options.push(["artifacts", "Artifacts  ·  " + r.artifacts.length]);
  if (results.length) options.push(["checks", "Checks & review"]);
  if (
    r.quality?.gates.some((g) => g.action) ||
    r.quality?.taskScore ||
    r.quality?.scores?.length ||
    r.quality?.corrections.length
  )
    options.push(["history", "Decisions"]);
  options.push(["timeline", "Timeline & details"]);
  return options;
}
export function selectRunTab(v, cx, key) {
  const view = v.run;
  if (view.action && key === "history") return;
  view.tab = key;
  view.trace = null;
  view.reading = !!view.action;
  cx.notify();
}
export function detail(v, body, r) {
  const opened = openArtifact(v, r);
  if (opened) return artifactPage(v, body, r, opened);
  const view = v.run,
    results = checkSummary(r);
  const live = liveRun(r);
  const options = runTabs(v, r);
  const current = options.some(([key]) => key === view.tab)
    ? view.tab
    : options[0][0];
  if (v.narrow)
    body.child(
      row()
        .child(badge(r.state))
        .child(note("Attempt " + r.attempt + " of " + r.limit)),
    );
  if (live && !v.narrow) {
    const start = r.events[0]?.occurred;
    body.child(
      note(
        (r.state === "queued"
          ? [
              r.runId,
              start && "Queued " + start.slice(11, 16) + " UTC",
              "Factory " + short(r.revision),
              "Base " + short(r.base),
            ]
          : [
              r.runId,
              "Attempt " + r.attempt + " of " + r.limit,
              start && "Started " + start.slice(11, 16) + " UTC",
            ]
        )
          .filter(Boolean)
          .join("  ·  "),
      ),
    );
  }
  if (r.draftFactory)
    body.child(
      note(
        "Ran with an uncommitted factory " +
          short(r.revision) +
          ". Quality and Improve leave this run out.",
      ),
    );
  const tabs = row().gap(5).items_center().flex_wrap();
  options.forEach(([key, title], index) => {
    const item = tab(
      "run-tab-" + key,
      title,
      (cx) => selectRunTab(v, cx, key),
      key === current,
      !!view.action && key === "history",
    );
    tabs.child(index < 9 ? item.tooltip("⌘" + (index + 1)) : item);
  });
  if (r.worktree && !ended(r))
    tabs.child(row().flex_1().justify_end().child(worktreeButton(r)));
  body.child(tabs);
  if (current === "gate") return gateView(v, body, r);
  if (current === "report") {
    body.child(
      section("READ-ONLY REPORT")
        .child(
          note(
            [r.entry.stage, r.entry.worker, r.entry.sourceRun]
              .filter(Boolean)
              .join("  ·  "),
          ),
        )
        .child(markdown("report-" + view.key, r.summary)),
    );
    artifactList(v, body, r);
    return;
  }
  if (current === "artifacts" && (!view.action || view.reading))
    return artifactList(v, body, r);
  if (view.action && !view.reading) return reasonForm(v, body, r);
  if (view.dismissing === r.runId) return dismissView(v, body, r);
  if (r.issue || (r.reason && current !== "inspection"))
    body.child(notice(r.issue || r.reason, "error"));
  if (r.state === "exhausted")
    body.child(
      notice(
        "Rework limit reached. All attempts are retained in Decisions. Discard this delivery before starting a replacement.",
        "warning",
      ),
    );
  if (r.state === "exhausted" || (r.exhausted && r.state === "discarded"))
    body.child(
      row()
        .child(
          button(
            "prepare-replacement",
            "Prepare replacement",
            (cx) => v.replacement(cx, r),
            "",
            v.state.pending || !!v.draft,
          ),
        )
        .child(
          note(
            v.draft
              ? "A draft is already open."
              : "Review the new task before launch.",
          ),
        ),
    );
  if (r.state === "accepting")
    body.child(notice("Finishing local acceptance… " + (r.branch || "")));
  if (current === "patch" || current === "checks")
    reviewStatus(body, r, results, current);
  if (current === "patch") {
    body.gap(12);
    patch(v, body, r);
  } else if (current === "checks") checks(v, body, r);
  else if (current === "history") history(v, body, r);
  else if (current === "progress") progress(v, body, r, results);
  else if (current === "ended") endedView(v, body, r);
  else if (current === "retained") retained(v, body, r, results);
  else if (current === "inspection") inspection(v, body, r);
  else timeline(v, body, r);
  if (["patch", "checks", "progress"].includes(current))
    body.child(
      section("ACCEPTANCE CRITERIA")
        .child(text(r.task.acceptance))
        .child(note("Run revision  ·  " + short(r.revision))),
    );
}

function actionTitle(r, action) {
  return action === "close"
    ? "Close attempt"
    : action === "discard"
      ? "Discard patch"
      : action === "accept"
        ? "Accept"
        : r.attempt >= r.limit
          ? "Mark exhausted"
          : "Request rework";
}
function reasonForm(v, body, r) {
  const action = v.run.action,
    last = r.attempt >= r.limit;
  body.child(
    row()
      .justify_between()
      .child(heading(actionTitle(r, action)))
      .child(note("Attempt " + r.attempt + " of " + r.limit)),
  );
  if (action !== "accept" && action !== "close") {
    const choices = row().gap(5);
    for (const [id, name] of [
      ["defect", "Confirmed defect"],
      ["scope", "Scope change"],
      ["other", "Other"],
    ])
      choices.child(
        tab(
          "reason-" + id,
          name,
          (cx) => {
            v.reasonKind = id;
            cx.notify();
          },
          v.reasonKind === id,
          v.state.pending,
        ),
      );
    body.child(choices);
  }
  const question =
    action === "rework"
      ? last
        ? "Why mark this attempt exhausted?"
        : "What needs to change?"
      : action === "discard"
        ? "Why discard this patch?"
        : action === "close"
          ? "Why close this attempt?"
          : "Optional note for the review history";
  body.child(field(question, v.reason, true, 110));
  if (action === "close")
    body.child(
      notice(
        "Check in Herdr that the worker stopped. Closing cancels the run and frees the project. It is refused while Core shows the worker running.",
        "warning",
      ),
    );
  if (action === "discard")
    body.child(
      notice(
        "Discard closes this review without keeping the patch. The run and your decision stay in history.",
        "warning",
      ),
    );
  if (v.reasonKind === "defect" && action !== "accept")
    body.child(
      notice(
        "A confirmed defect counts toward quality metrics. Choose Scope change if the requirements changed.",
      ),
    );
  if (action === "rework" && !last) {
    const active = v.state.data.activeRevision;
    if (active && r.revision && active !== r.revision)
      body.child(
        notice(
          "The factory changed since this run started. Rework keeps revision " +
            short(r.revision) +
            ", so new workers, skills and MCP servers aren't used. To use the active factory, discard this patch and start a new run.",
          "warning",
        ),
      );
    body.child(
      note(
        "The builder receives the reason and the evidence from this attempt. Rework uses the factory revision this run started with.",
      ),
    );
  }
}

function reasonValid(v) {
  const reason = v.reason.value().trim();
  return (v.run.action === "accept" || !!reason) && reason.length <= 8192;
}
export function decisionReady(v, r) {
  return (
    !!v.run.action &&
    !v.run.reading &&
    !v.state.pending &&
    controls(v) &&
    canDecide(r, v.run.action) &&
    reasonValid(v)
  );
}
function confirmation(v, r) {
  const action = v.run.action,
    reason = v.reason.value().trim(),
    left = r.limit - r.attempt;
  const valid = reasonValid(v);
  const confirm = button(
    "confirm-" + action,
    action === "discard" ? "Discard" : actionTitle(r, action),
    (cx) => v.decide(cx, r, action),
    action === "discard" || action === "close" ? "danger" : "primary",
    !decisionReady(v, r),
    v.narrow || !decisionReady(v, r) ? "" : "⌘↩",
  );
  if (action === "accept" && armed(v, "accept:" + reviewKey(r)))
    confirm.border_2().border_color(theme().accent);
  const hint =
    reason.length > 8192
      ? "Limit the reason to 8,192 characters."
      : !valid
        ? "Reason required"
        : action === "close"
          ? "The run will be canceled"
          : action === "discard"
            ? "No branch will be created"
            : action === "accept"
              ? "Local branch only"
              : left + (left === 1 ? " attempt left" : " attempts left");
  return workFooter(
    v,
    note(hint),
    row()
      .child(
        button(
          "cancel-reason",
          "Cancel",
          (cx) => v.dismissDecision(cx),
          "",
          v.state.pending,
          v.narrow || v.state.pending ? "" : "Esc",
        ),
      )
      .child(confirm),
  );
}
function endedActions(v, r) {
  const s = v.state,
    locked = !controls(v);
  const ops = row().gap(8);
  if (v.run.dismissing === r.runId) {
    ops
      .child(
        button("cancel-dismiss", "Cancel", (cx) => {
          v.run.dismissing = null;
          cx.notify();
        }),
      )
      .child(
        button(
          "confirm-dismiss",
          "Dismiss",
          (cx) => {
            v.run.dismissing = null;
            v.submit(cx, {
              command: "dismiss",
              runId: r.runId,
              expectedVersion: r.version,
            });
          },
          "danger",
          locked,
        ),
      );
    return workFooter(
      v,
      note(
        r.worktree
          ? "The run’s worktree will be removed"
          : "The run moves to Dismissed",
      ),
      ops,
    );
  }
  if (!r.dismissed)
    ops.child(
      button(
        "dismiss",
        "Dismiss",
        (cx) => {
          v.run.dismissing = r.runId;
          cx.notify();
        },
        "",
        locked,
      ),
    );
  ops.child(
    button(
      "run-again",
      "Run again",
      (cx) => v.runAgain(cx, r),
      "primary",
      s.pending,
    ),
  );
  const status = r.dismissed
    ? "Dismissed"
    : (r.state === "failed" ? "Failed" : "Canceled") +
      "  ·  " +
      (r.candidate ? "Patch not accepted" : "No patch recorded");
  return workFooter(v, note(status), ops);
}

export function runActions(v, r) {
  const opened = openArtifact(v, r);
  if (opened) return artifactActions(v, r, opened);
  if (r.pendingGate) return gateActions(v, r);
  const t = theme(),
    s = v.state;
  if (v.run.action && v.run.reading)
    return workFooter(
      v,
      note("Feedback kept for this attempt"),
      row().child(
        button(
          "return-to-form",
          "Return to feedback",
          (cx) => {
            v.run.reading = false;
            cx.notify();
            v.reason.focus();
          },
          "primary",
          s.pending,
        ),
      ),
    );
  if (v.run.action) return confirmation(v, r);
  if (ended(r)) return endedActions(v, r);
  const ops = row();
  const locked = !controls(v);
  let blocker = null;
  let status = s.pending ? "Saving…" : !s.online ? "Offline" : "";
  if (["await_owner", "exhausted"].includes(r.state)) {
    if (v.run.tab === "history") {
      status = "Review history";
      ops.child(
        button("current-review", "Return to current patch", (cx) => {
          v.run.tab = "patch";
          cx.notify();
        }),
      );
    } else {
      if (!locked) {
        if (r.state === "exhausted") status = "Attempt limit reached";
        else if (canDecide(r, "accept"))
          status = r.check?.skipped ? "Review passed" : "Checks passed";
        else {
          blocker = acceptanceBlocker(r);
          status = blocker || "Acceptance blocked";
        }
      }
      const key = (action, shortcut) =>
        !v.narrow && !locked && canDecide(r, action) ? shortcut : "";
      ops.child(
        button(
          "discard",
          "Discard",
          (cx) => v.beginDecision(cx, r, "discard"),
          "danger",
          locked || !canDecide(r, "discard"),
          key("discard", "⌘⌫"),
        ),
      );
      if (r.state === "await_owner") {
        ops.child(
          button(
            "rework",
            r.attempt >= r.limit ? "Mark exhausted" : "Request rework",
            (cx) => v.beginDecision(cx, r, "rework"),
            "",
            locked || !canDecide(r, "rework"),
            key("rework", "⌘E"),
          ),
        );
        const accept = button(
          "accept",
          "Accept",
          (cx) => v.decide(cx, r, "accept"),
          "primary",
          locked || !canDecide(r, "accept"),
          key("accept", "⌘↩"),
        );
        if (armed(v, "accept:" + reviewKey(r)))
          accept.border_2().border_color(theme().accent);
        ops.child(accept);
      }
    }
  } else {
    const summary = s.data.runs.find((item) => item.runId === r.runId);
    if (!status)
      status =
        r.state === "inspection"
          ? "Waiting for inspection"
          : r.state === "running" && summary
            ? elapsed(summary, s.data.refreshed) + " elapsed"
            : r.state === "queued" && summary
              ? "Waiting " + elapsed(summary, s.data.refreshed)
              : "";
    for (const [command, title, states] of [
      ["resume", "Resume", ["inspection", "running", "canceling", "accepting"]],
      ["cancel", "Cancel run", ["queued", "running", "inspection"]],
    ])
      if (
        states.includes(r.state) &&
        !(
          command === "resume" &&
          (r.routeBlocked || (r.state !== "inspection" && r.coordinated))
        )
      )
        ops.child(
          button(
            command,
            command === "resume" &&
              r.cursor &&
              !r.hasJob &&
              !r.routePending &&
              r.state === "inspection"
              ? "Resume at " + r.cursor
              : title,
            (cx) =>
              v.submit(cx, {
                command,
                runId: r.runId,
                expectedVersion: r.version,
              }),
            command === "cancel" ? "danger" : "",
            locked,
          ),
        );
    if (r.state === "discarded") {
      status ||= "Discarded";
      ops.child(
        button(
          "run-again",
          "Run again",
          (cx) => v.runAgain(cx, r),
          "primary",
          s.pending,
        ),
      );
    }
    if (canDecide(r, "close"))
      ops.child(
        button(
          "close",
          "Close attempt",
          (cx) => v.beginDecision(cx, r, "close"),
          "danger",
          locked,
        ),
      );
  }
  if (
    !status &&
    !["inspection", "running", "canceling", "accepting"].includes(r.state)
  )
    return null;
  const message =
    blocker && !r.issue && v.run.tab !== "checks"
      ? button(
          "show-failed-check",
          status + "  →",
          (cx) => {
            v.run.tab = "checks";
            cx.notify();
          },
          "danger",
        )
      : status === "Checks passed" || status === "Review passed"
        ? text(status, t.ansi2, 12)
        : note(status);
  return workFooter(v, message, ops);
}
