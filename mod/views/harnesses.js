import { theme } from "herdr";
import { names, signIn, suggestions } from "../check.js";
export { names };
import { readHarnesses } from "../bridge.js";

import { button, row, stack, note, text, section } from "./shared.js";
import { title, label, rule, stackFields } from "./workflow-ui.js";
import { selector } from "./selector.js";

const provider = (type) => (type === "claude-code" ? "Claude" : "ChatGPT");
export const usesKey = (auth) => auth === "native-key" || auth === "api-key";
export const method = ({ type, auth }) =>
  usesKey(auth)
    ? "API key"
    : auth === "subscription" || auth === "chatgpt"
      ? provider(type) + " subscription"
      : "";
export function refreshHarnesses(v, cx) {
  const s = v.state,
    cwd = s.location.cwd;
  if (s.checkingHarnesses) return;
  s.checkingHarnesses = true;
  s.harnesses ??= {};
  cx.spawn(async (cx) => {
    try {
      s.harnesses = await readHarnesses(cwd);
    } catch {
      s.harnesses = { failed: true };
    } finally {
      s.checkingHarnesses = false;
      if (s === v.state) cx.notify();
    }
  });
}
function manage(v, cx, type) {
  v.state.harnessDialog = { type };
  v.state.modelPicker = null;
  v.state.menu = null;
  v.armed = null;
  if (!v.state.harnesses) refreshHarnesses(v, cx);
  cx.notify();
}
export function closeHarnesses(v, cx) {
  v.state.harnessDialog = null;
  cx.notify();
}
function status(s, type) {
  return (
    s.harnesses?.[type]?.status ??
    (s.harnesses?.failed ? "Check failed" : "Checking…")
  );
}
export function harnessDialog(v) {
  const s = v.state,
    d = s.harnessDialog,
    t = theme();
  const box = stack()
    .id("manage-harnesses")
    .w(Math.min(532, (v.panelWidth ?? 820) - 30))
    .max_h(Math.min(500, (v.panelHeight ?? 700) - 30))
    .overflow_y_scrollbar()
    .p(18)
    .gap(12)
    .bg(t.surface)
    .border_1()
    .border_color(t.border)
    .rounded(12)
    .shadow_lg();
  box
    .child(
      row()
        .justify_between()
        .child(title("Harnesses", 19))
        .child(
          button(
            "close-harnesses",
            "Done",
            (cx) => closeHarnesses(v, cx),
            "link",
          ),
        ),
    )
    .child(note("Workers use each CLI’s account on this Mac."));
  for (const [type, name] of Object.entries(names)) {
    const current = status(s, type),
      active = d.type === type;
    box.child(rule()).child(
      row()
        .justify_between()
        .child(
          button(
            "manage-" + type,
            name,
            (cx) => manage(v, cx, type),
            active ? "selected" : "link",
          ),
        )
        .child(note(current)),
    );
    if (!active) continue;
    const account = s.harnesses?.[type];
    if (current === "Ready") box.child(text(method({ ...account, type })));
    else if (current === "Not installed")
      box.child(note("Install " + name + " on this Mac, then sign in."));
    else
      box.child(
        note(
          "Run this command in Terminal and sign in with " +
            provider(type) +
            ".",
        ),
      );
    if (current !== "Ready")
      box.child(
        stack().bg(t.chrome).p(10).rounded(6).child(text(signIn[type])),
      );
  }
  box.child(rule()).child(
    row()
      .justify_between()
      .child(note("Manage accounts in each CLI."))
      .child(
        button(
          "recheck-harnesses",
          s.checkingHarnesses ? "Checking…" : "Check again",
          (cx) => refreshHarnesses(v, cx),
          "link",
          s.pending || s.checkingHarnesses,
        ),
      ),
  );
  return stack()
    .absolute()
    .inset_0()
    .items_center()
    .justify_center()
    .bg("#030509be")
    .on_mouse_down("left", (_, cx) => cx.stop_propagation())
    .child(box);
}

export function harnessFields(v, prefix, modelSettings) {
  const s = v.state,
    e = v.factoryEdit.visual,
    inputs = e.inputs,
    input = inputs[prefix + "harness"];
  if (!input) return modelSettings(v, prefix);
  const selected = input.value(),
    type = selected || inputs.harness.value();
  function choose(cx, next) {
    if (next && next === selected) return;
    input.set_value(next);
    if (type !== next) {
      inputs[prefix + "model"].set_value(next ? suggestions[next][0] : "");
      inputs[prefix + "reasoning"].set_value(next ? "off" : "inherit");
      inputs[prefix + "fallback"]?.set_value("inherit");
    }
    v.factoryEdit.confirm = false;
    v.factoryEdit.diagnostic = null;
    v.factoryEdit.status = "";
    s.notice = "";
    s.modelPicker = null;
    cx.notify();
  }
  const items = Object.entries(names).map(([id, name]) => ({
    id: "choose-" + id,
    label: name,
    detail: status(s, id),
    selected: selected === id,
    pick: (cx) => choose(cx, id),
  }));
  if (prefix)
    items.unshift({
      id: "inherit-harness",
      label: "Use factory defaults",
      selected: !selected,
      pick: (cx) => choose(cx, ""),
    });
  items.push({
    id: "manage-all",
    label: "Manage harnesses",
    pinned: true,
    pick: (cx) => manage(v, cx, type),
  });
  const fields = stackFields(v)
    ? stack().gap(10)
    : row().items_start().gap(16).flex_nowrap();
  const left = stack()
    .gap(6)
    .child(label(prefix ? "Harness" : "Default harness"))
    .child(
      selector(
        v,
        "harness-" + (prefix || "default"),
        names[type] + (!selected ? " · Factory" : ""),
        "settings",
        items,
        { field: true, alignStart: true, target: true },
      ),
    );
  fields
    .child(stackFields(v) ? left : left.flex_1())
    .child(modelSettings(v, prefix));
  const current = status(s, type);
  const body = stack().gap(8);
  if (prefix)
    body.child(
      row()
        .justify_between()
        .child(title("Worker settings", 16))
        .child(
          button(
            "inherit-settings",
            "Use factory defaults",
            (cx) => choose(cx, ""),
            "link",
            s.pending,
          ),
        ),
    );
  const action = current.startsWith("Sign-in")
    ? "Sign-in help"
    : "Manage harnesses";
  body.child(fields).child(
    row()
      .justify_between()
      .child(note("This Mac · " + current))
      .child(
        button(
          "open-harnesses",
          action,
          (cx) => manage(v, cx, type),
          "link",
          s.pending,
        ),
      ),
  );
  return body;
}
export function launchGraph(v) {
  const data = v.state.data;
  return v.draft?.draftFactory ? data.draftGraph : data.graph;
}
export function workerRows(v) {
  const s = v.state,
    g = launchGraph(v),
    f = v.draft;
  if (!g?.workers || f.runner !== undefined || f.daily || f.adapter === "demo")
    return [];
  const target =
    f.target?.worker === g.entryOptions?.foreman && f.target?.worker
      ? undefined
      : (f.target?.worker ??
        g.stages.find((stage) => stage.name === f.target?.stage)?.worker);
  return (target ? [target] : g.required).map((name) => {
    const w = g.workers[name];
    if (!w) return { name, type: "codex", status: "Worker unavailable" };
    const account = s.harnesses?.[w.type];
    return {
      name,
      ...w,
      auth: account?.auth,
      status:
        w.mcp && w.type !== "codex" ? "MCP requires Codex" : status(s, w.type),
    };
  });
}
export function harnessIssue(v) {
  if (v.draft.draftFactory && !launchGraph(v))
    return v.state.data.draftIssue || "Check your workflow edits.";
  const workers = workerRows(v);
  const missing = workers.find((w) => w.status !== "Ready");
  if (missing) return names[missing.type] + " · " + missing.status;
  if (!workers.length && v.state.data.codex === false)
    return "Codex unavailable";
}
export function workerSummary(v, body) {
  const workers = workerRows(v);
  if (!workers.length) return;
  const first = workers.find((w) => w.status !== "Ready") ?? workers[0];
  const group = section("WORKERS ON THIS MAC");
  for (const w of workers)
    group.child(
      row()
        .justify_between()
        .child(
          stack()
            .gap(2)
            .flex_1()
            .child(text(w.name + " · " + names[w.type]))
            .child(
              note(
                [w.model || "Default", w.reasoningLevel]
                  .filter(Boolean)
                  .join(" · "),
              ),
            ),
        )
        .child(note(w.status === "Ready" ? method(w) || w.status : w.status)),
    );
  group.child(
    button(
      "manage-workers",
      "Manage harnesses",
      (cx) => manage(v, cx, first.type),
      "link",
      v.state.pending,
    ),
  );
  body.child(group);
}
export function signInAction(v, actions) {
  const worker = workerRows(v).find((w) => w.status.startsWith("Sign-in"));
  if (worker)
    actions.child(
      button(
        "connect-worker",
        "Sign-in help",
        (cx) => manage(v, cx, worker.type),
        "link",
        v.state.pending,
      ),
    );
  return actions;
}
