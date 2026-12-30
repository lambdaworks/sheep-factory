import { theme } from "herdr";
import { cli } from "../config.js";
import { label, machineStatus, platformName } from "../model.js";
import { cacheAge, destinationKey } from "./project-model.js";
import {
  row,
  stack,
  button,
  text,
  note,
  icon,
  notice,
  path,
  short,
  field,
} from "./shared.js";
import { rule, link, title } from "./workflow-ui.js";
import { record, runTime, status, fact } from "./work-ui.js";
import { selector } from "./selector.js";

function disclosure(v, card, key, caption, ...lines) {
  const p = v.state.picker;
  card.child(
    row().child(
      link(
        key,
        caption,
        (cx) => {
          p[key] = !p[key];
          cx.notify();
        },
        p[key] ? "down" : "right",
        false,
        theme().muted,
      ),
    ),
  );
  if (p[key]) for (const line of lines) card.child(line);
}
function lock(caption) {
  return row()
    .gap(6)
    .child(icon("lock", theme().muted, 14))
    .child(text(caption, theme().muted));
}
function snapshot(v, dialog, project, entry) {
  const p = v.state.picker,
    t = theme();
  dialog
    .child(
      row()
        .px(22)
        .h(54)
        .justify_between()
        .child(
          link(
            "back-machines",
            "Machines",
            (cx) => v.back(cx),
            "back",
            false,
            t.foreground,
          ),
        )
        .child(lock("Read only")),
    )
    .child(rule());
  const card = stack().gap(13).p(22);
  if (!entry)
    return dialog.child(
      card.child(
        note(
          "Enrollment changed. Return to Machines and select the destination again.",
        ),
      ),
    );
  const info = entry.snapshot,
    now = p.data.refreshed;
  card
    .child(title(project + "  /  " + entry.name, 24))
    .child(
      text(
        info.machine + "  ·  Updated " + cacheAge(info.at, now),
        t.muted,
        14,
      ),
    )
    .child(
      row()
        .child(icon("info", t.muted, 14))
        .child(
          text(
            info.capabilities.includes("detail")
              ? "Open Work to review and control these runs."
              : "Review and control these runs on " + info.machine + ".",
            t.muted,
          ).flex_1(),
        ),
    )
    .child(rule());
  if (!info.runs.length)
    card.child(note("No runs were recorded in this snapshot."));
  for (const r of info.runs) {
    const review = r.state === "await_owner";
    const tone = review
      ? "waiting"
      : r.state === "accepted"
        ? "done"
        : r.state === "running"
          ? "active"
          : r.state === "failed"
            ? "failed"
            : "neutral";
    card.child(
      record(
        v,
        r.runId,
        runTime(r.updated, now),
        status(review ? "Needs review" : label(r.state), tone),
      ),
    );
  }
  card.child(rule());
  disclosure(
    v,
    card,
    "refreshHelp",
    "How to refresh this snapshot",
    note(
      "Run this in a local terminal. The panel automatically rereads the cache.",
    ),
    path(
      "node '" + cli.replaceAll("'", "'\\''") + "' remote status " + entry.name,
      v.narrow,
    ),
    note(
      info.at +
        " · Revision " +
        short(info.revision) +
        " · Base " +
        short(info.base),
    ),
  );
  dialog.child(card);
}
function machineRow(v, name, location, detail, action) {
  const place = text(location, theme().muted).truncate();
  const summary = v.narrow
    ? stack().gap(3).child(place).child(text(detail, theme().muted))
    : row()
        .flex_nowrap()
        .gap(0)
        .child(place)
        .child(text("  ·  " + detail, theme().muted).flex_none());
  return row()
    .flex_nowrap()
    .gap(14)
    .child(icon("monitor", theme().muted, 17))
    .child(
      stack()
        .gap(5)
        .flex_1()
        .child(text(name, theme().foreground, 15).truncate())
        .child(summary.id("machine-location-" + name).tooltip(location)),
    )
    .child(action);
}
const parallelChoices = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 0];
const atOnce = (n) => (n === 0 ? "Unlimited" : n + " at once");
function parallelControl(v, command, name, help, current, disabled) {
  const id = "parallel-" + command;
  return row()
    .flex_nowrap()
    .gap(14)
    .child(
      stack()
        .gap(4)
        .flex_1()
        .child(text(name, theme().foreground, 14).font_medium())
        .child(note(help)),
    )
    .child(
      selector(
        v,
        id,
        atOnce(current),
        "gauge",
        parallelChoices.map((n) => ({
          id: id + "-" + (n || "unlimited"),
          label: atOnce(n),
          selected: n === current,
          pick: (cx) =>
            v.submit(cx, { command, value: n ? String(n) : "unlimited" }),
        })),
        { right: true, width: 180, disabled },
      ),
    );
}
function parallelRuns(v, dir, project, disabled) {
  const box = stack()
    .gap(14)
    .pl(v.narrow ? 0 : 31)
    .child(note("PARALLEL RUNS"));
  if (dir.project)
    box.child(
      parallelControl(
        v,
        "parallel",
        project + " on this Mac",
        "Runs of this project that work at once. Extra runs wait in its queue. Runs waiting for you don’t count.",
        dir.project.limit,
        disabled,
      ),
    );
  return box.child(
    parallelControl(
      v,
      "limit",
      "All projects on this Mac",
      "Runs that work at once across every project.",
      dir.limit,
      disabled,
    ),
  );
}
const caption = (d) =>
  d.snapshot.machine === d.name
    ? d.name
    : d.snapshot.machine + "  ·  " + d.name;
function compatibility(v, dialog, entry) {
  const s = v.state,
    data = s.data;
  const card = stack().p(22).gap(14);
  dialog
    .child(
      row()
        .px(22)
        .h(58)
        .justify_between()
        .child(
          link("back-compatibility", "Machines", (cx) => v.back(cx), "back"),
        )
        .child(title("Machine compatibility", 17)),
    )
    .child(rule());
  if (!entry)
    return dialog.child(card.child(note("Machine no longer linked.")));
  const snap = entry.snapshot,
    r = snap.runner;
  const { issue, label: state, busy } = machineStatus(data, entry);
  card
    .child(
      row()
        .justify_between()
        .child(title(entry.name, 17))
        .child(status(state, issue ? "failed" : busy ? "waiting" : "done")),
    )
    .child(note(entry.checkout ?? r?.path ?? snap.machine));
  if (issue) card.child(notice(issue, "warning"));
  if (r)
    card
      .child(fact(v, "Platform", platformName(r)))
      .child(
        fact(
          v,
          "Capacity",
          r.used + " of " + (r.unlimited ? "unlimited" : r.limit) + " working",
        ),
      )
      .child(fact(v, "Adapters", r.adapters.join(", ") || "None"));
  card
    .child(
      fact(
        v,
        "Factory revision",
        short(snap.revision) +
          (snap.revision === data.activeRevision
            ? " · Matches"
            : " · Expected " + short(data.activeRevision)),
      ),
    )
    .child(
      fact(
        v,
        "Base commit",
        short(snap.base) +
          (snap.base === data.base
            ? " · Matches"
            : " · Expected " + short(data.base)),
      ),
    )
    .child(rule())
    .child(title("Workflow requirements", 15));
  for (const [i, row] of (data.graph?.compatibility ?? []).entries()) {
    const runner = data.graph.execution.runners.find(
      (d) => d.name === row.runner,
    );
    const verdict =
      snap.revision !== data.activeRevision ||
      snap.base !== data.base ||
      !r?.policy ||
      i >= r.policy.length
        ? "Unverified"
        : (r.policy[i] ?? "Verified");
    const count = data.graph.execution.workers[row.worker].hooks.length;
    card.child(
      fact(
        v,
        row.worker,
        [
          row.runner ?? "Runtime default",
          runner && platformName(runner),
          count ? count + " hooks" : null,
          verdict,
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    );
  }
  if (!data.graph?.compatibility?.length)
    card.child(note("Runtime defaults for all workers."));
  card.child(
    note(
      "Updated " +
        cacheAge(snap.at, s.picker.data.refreshed) +
        " · One machine runs every stage.",
    ),
  );
  dialog
    .child(card)
    .child(rule())
    .child(
      row()
        .px(22)
        .py(14)
        .justify_between()
        .child(
          button(
            "check-compatibility",
            "Check again",
            (cx) => v.submit(cx, { command: "remoteRefresh" }),
            "",
            s.pending || !s.online || !snap.capabilities.includes("start"),
          ),
        )
        .child(
          button(
            "done-compatibility",
            "Done",
            (cx) => v.back(cx),
            "primary",
            s.pending,
          ),
        ),
    );
}

function directory(v, dialog, project, dir) {
  const s = v.state,
    p = s.picker,
    t = theme();
  dialog
    .child(
      row()
        .px(22)
        .h(64)
        .child(
          title("Machines for " + project, 20)
            .truncate()
            .flex_1(),
        )
        .child(
          button(
            "close-machines",
            icon("close"),
            (cx) => v.back(cx),
            "link",
            s.pending,
          )
            .accessibility_label("Close Machines")
            .px(2),
        ),
    )
    .child(rule());
  const card = stack().gap(18).px(22).py(20);
  if (!dir) return dialog.child(card.child(note("Loading machines…")));
  const entries = dir.destinations ?? [],
    candidates = entries.filter((d) => !d.linked);
  const choice = candidates.find((d) => destinationKey(d) === p.choice);
  const disabled = s.pending || !s.online;
  card
    .child(
      machineRow(
        v,
        "This Mac",
        s.data.root.replace(/^\/Users\/[^/]+/, "~"),
        dir.used +
          " of " +
          (dir.unlimited ? "unlimited" : dir.limit) +
          " working",
        status(
          s.location?.expected
            ? "Selected"
            : v.narrow
              ? "Focused"
              : "Focused in Herdr",
          "done",
        ),
      ),
    )
    .child(parallelRuns(v, dir, project, disabled))
    .child(rule());
  for (const d of entries.filter((d) => d.linked)) {
    card.child(
      machineRow(
        v,
        caption(d),
        d.checkout ?? d.snapshot.runner?.path ?? project,
        "Updated " + cacheAge(d.snapshot.at, p.data.refreshed),
        link(
          "expand-machine-" + d.name,
          p.expanded === destinationKey(d) ? "Hide details" : "Details",
          (cx) => {
            p.expanded =
              p.expanded === destinationKey(d) ? null : destinationKey(d);
            cx.notify();
          },
          p.expanded === destinationKey(d) ? "down" : "right",
        ),
      ),
    );
    if (p.expanded === destinationKey(d))
      card.child(
        row()
          .justify_end()
          .child(
            link(
              "snapshot-" + d.name,
              v.narrow ? "View" : "View snapshot   ›",
              (cx) => v.showRemote(cx, d),
              null,
              s.pending,
            ),
          )
          .child(
            button(
              "machine-compatibility-" + d.name,
              "Compatibility",
              (cx) => {
                p.compatibility = destinationKey(d);
                cx.notify();
              },
              "",
              s.pending,
            ),
          ),
      );
    card.child(rule());
  }
  const registered = (dir.herdrMachines ?? []).filter(
    (machine) => machine.enabled,
  );
  if (registered.length && p.runnerForm) {
    const machine = registered.find((entry) => entry.id === p.runnerMachine);
    const form = stack().gap(9).child(title("Configure a Herdr runner", 16));
    form.child(
      selector(
        v,
        "herdr-runner-selector",
        machine?.label ?? "Choose a Herdr machine",
        "monitor",
        registered.map((entry) => ({
          id: entry.id,
          label: entry.label,
          meta: entry.target,
          selected: entry.id === p.runnerMachine,
          pick(cx) {
            p.runnerMachine = entry.id;
            cx.notify();
          },
        })),
        { field: true, disabled },
      ),
    );
    for (const [key, title] of [
      ["name", "Runner name"],
      ["bridge", "Factory SSH alias"],
      ["checkout", "Remote checkout path"],
      ["destinationProject", "Remote project ID"],
      ["identity", "Enrollment identity"],
    ])
      form.child(field(title, p.runnerForm[key]));
    form.child(
      button(
        "configure-runner",
        "Add project runner",
        (cx) => {
          const data = Object.fromEntries(
            Object.entries(p.runnerForm).map(([key, input]) => [
              key,
              input.value().trim(),
            ]),
          );
          v.submit(cx, {
            command: "configureRunner",
            machine: machine.id,
            ...data,
          });
        },
        "primary",
        disabled || !machine,
      ),
    );
    card.child(form).child(rule());
  }
  const form = stack()
    .gap(11)
    .child(title("Link another machine", 16))
    .child(
      text(
        "Choose an enrolled copy of " +
          project +
          " to view its runs here. Reviews and approvals stay on that machine.",
        t.muted,
      ),
    );
  if (candidates.length)
    form.child(
      selector(
        v,
        "machine-selector",
        choice ? caption(choice) : "Choose an enrolled machine",
        "monitor",
        candidates.map((d) => ({
          id: "choose-" + d.name,
          label: caption(d),
          meta: d.target + " · " + d.projectId,
          selected: d === choice,
          pick(cx) {
            p.choice = destinationKey(d);
            cx.notify();
          },
        })),
        {
          field: true,
          max: Math.min((v.panelWidth ?? 820) - 156, 413),
          disabled,
        },
      ),
    );
  else form.child(note("No other enrolled machines available."));
  disclosure(
    v,
    form,
    "enrollHelp",
    "How to enroll a machine",
    note(
      "In the other checkout, grant read access. Use the returned project and identity with your SSH alias on this Mac.",
    ),
    path('node "$cli" remote grant read', v.narrow),
    path(
      'node "$cli" remote enroll NAME SSH_ALIAS PROJECT_ID IDENTITY',
      v.narrow,
    ),
  );
  card.child(form);
  dialog
    .child(card)
    .child(rule())
    .child(
      row()
        .px(22)
        .py(15)
        .justify_between()
        .child(lock("Read-only access"))
        .child(
          button(
            "link-machine",
            "Link machine",
            (cx) =>
              v.submit(cx, {
                command: "linkMachine",
                name: choice.name,
                project: choice.projectId,
                identity: choice.snapshot.identity,
              }),
            "primary",
            disabled || !choice,
          ),
        ),
    );
}
export function machineDialog(v) {
  const s = v.state,
    p = s.picker,
    t = theme(),
    dir = p.data?.directory;
  const project = s.data.root.split("/").pop();
  const entry = dir?.destinations?.find(
    (d) => d.linked && destinationKey(d) === (p.compatibility ?? p.remote),
  );
  const dialog = stack()
    .w(Math.min(570, (v.panelWidth ?? 820) - 32))
    .gap(0)
    .bg(t.surface)
    .border_1()
    .border_color(t.border)
    .rounded(14)
    .shadow_lg();
  const height = (v.panelHeight ?? 700) - 32;
  const rows = p.remote
    ? (entry?.snapshot.runs.length ?? 0)
    : (dir?.destinations?.filter((d) => d.linked).length ?? 0);
  const estimate = p.remote ? 330 + rows * 75 : 460 + rows * 84;
  if (
    height < estimate + (v.narrow ? 64 : 0) ||
    s.error ||
    s.notice ||
    p.compatibility ||
    p.expanded ||
    p.enrollHelp ||
    p.refreshHelp
  )
    dialog
      .id(p.remote ? "machine-snapshot" : "machines")
      .h(height)
      .overflow_y_scrollbar();
  if (s.error || s.notice)
    dialog.child(notice(s.error || s.notice, s.error ? "error" : "warning"));
  if (p.compatibility) compatibility(v, dialog, entry);
  else if (p.remote) snapshot(v, dialog, project, entry);
  else directory(v, dialog, project, dir);
  return stack()
    .absolute()
    .inset_0()
    .items_center()
    .justify_center()
    .bg("#030509be")
    .on_mouse_down("left", (_, cx) => cx.stop_propagation())
    .child(dialog);
}
