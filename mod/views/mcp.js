import { theme } from "herdr";
import { InputState } from "gpui-base";
import { button, field, note, row, section, stack, text } from "./shared.js";
import { icon, link, rule, title } from "./workflow-ui.js";
import { draftInput } from "./draft-save.js";
import { selector } from "./selector.js";
import { factoryDestination } from "./factory-navigation.js";
import { mcpNotices } from "../model.js";

const stateText = {
  ready: "Ready",
  approve: "Needs approval",
  token: "Needs token",
  signin: "Needs sign-in",
  missing: "Not installed",
  unchecked: "Not checked",
  unsaved: "Not active yet",
};
const cellText = {
  ready: "Ready",
  approve: "Approve",
  token: "Add token",
  signin: "Sign in",
  missing: "Not installed",
  unchecked: "Check",
  unsaved: "Not active",
};
const actionFor = {
  approve: ["Approve", "approve"],
  signin: ["Sign in", "signin"],
  missing: ["Check again", "check"],
  unchecked: ["Check", "check"],
  ready: ["Check", "check"],
};
const localCommand = {
  approve: "mcpApprove",
  signin: "mcpSignIn",
  check: "mcpCheck",
};

const tone = (state) =>
  state === "ready"
    ? theme().done
    : state === "missing"
      ? theme().blocked
      : state === "unchecked" || state === "unsaved"
        ? theme().muted
        : theme().ansi3;
const symbol = (state) =>
  state === "ready" ? "check" : state === "missing" ? "error" : "warning";

export function mcpAttention(d) {
  return mcpNotices(d).length > 0;
}

function editorForm(v) {
  return v.factoryEdit?.visual?.form ?? v.factoryEdit?.form;
}

export function factoryServers(v) {
  const form = editorForm(v);
  const byName = new Map();
  for (const w of form?.workers ?? [])
    for (const m of w.mcp ?? []) {
      const item = byName.get(m.name) ?? {
        ...m,
        workers: [],
        files: [],
        inheritedBy: [],
      };
      item.workers.push(w.name);
      const file = m.inherited ? "factory.yaml" : w.file;
      if (!item.files.includes(file)) item.files.push(file);
      if (m.inherited) item.inheritedBy.push(w.name);
      byName.set(m.name, item);
    }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function local(v, m) {
  return (v.state.data.mcpServers ?? []).find((x) => x.name === m.name);
}

function machines(v, m) {
  const d = v.state.data,
    mine = local(v, m);
  const saved = mine && mine.digest === m.digest;
  const out = [
    {
      key: "local",
      label: "This Mac",
      remote: null,
      status: saved
        ? { state: mine.state, detail: mine.detail }
        : {
            state: "unsaved",
            detail:
              "Runs still use the active revision. Review changes and activate it to set the server up here.",
          },
    },
  ];
  for (const entry of d.remoteRunners ?? []) {
    const r = entry.snapshot?.runner?.mcp?.find((x) => x.name === m.name);
    out.push({
      key: entry.name,
      label: entry.name,
      remote: entry,
      status: !saved
        ? {
            state: "unsaved",
            detail:
              "Runs still use the active revision. Review changes and activate it to set the server up here.",
          }
        : !r
          ? { state: "unchecked", detail: "Refresh the machine." }
          : r.digest && r.digest !== m.digest
            ? { state: "approve", detail: "The entry there differs." }
            : { state: r.state, detail: r.detail },
    });
  }
  return out;
}

function readyCount(v, m) {
  const list = machines(v, m);
  return [list.filter((x) => x.status.state === "ready").length, list.length];
}

function openServer(v, cx, name) {
  const s = v.state;
  s.mcpServer = name;
  s.mcpAdd = null;
  s.mcpTokens = {};
  factoryDestination(v, cx, "MCP servers");
  cx.notify();
}

function startAdd(v, cx, workers = []) {
  const s = v.state;
  s.mcpServer = null;
  s.mcpAdd = {
    step: "list",
    search: InputState.new({ placeholder: "Search servers on this Mac" }),
    workers: new Set(workers),
    defaults: false,
  };
  s.mcpCustom = null;
  factoryDestination(v, cx, "MCP servers");
  v.submit(cx, { command: "mcpHarnesses" });
}

function summary(m) {
  if (m.transport === "url")
    return (
      "URL  ·  " +
      (m.secrets.length ? "Token" : "Sign-in") +
      "  ·  " +
      m.tools.length +
      " tools"
    );
  return (
    "Command  ·  " +
    m.tools.length +
    " tools" +
    (m.secrets.length
      ? "  ·  " +
        m.secrets.length +
        (m.secrets.length === 1 ? " secret" : " secrets")
      : "")
  );
}

function workersText(v, m) {
  const all = editorForm(v)?.workers.length ?? 0;
  if (m.workers.length === all && m.inheritedBy.length === all)
    return "All workers";
  return m.workers.length === 1 ? m.workers[0] : m.workers.length + " workers";
}

function machinesCell(v, m) {
  const t = theme();
  const list = machines(v, m);
  const ready = list.filter((x) => x.status.state === "ready").length;
  const issues = list.filter(
    (x) => !["ready", "unchecked"].includes(x.status.state),
  );
  const state =
    ready === list.length ? "ready" : issues.length ? "approve" : "unchecked";
  const cell = stack()
    .flex_1()
    .gap(4)
    .child(
      row()
        .gap(6)
        .items_center()
        .child(icon(symbol(state), tone(state), 12))
        .child(
          text(
            "Ready on " + ready + " of " + list.length,
            state === "ready" ? t.muted : tone(state),
            12,
          ).font_medium(),
        ),
    );
  for (const x of issues.slice(0, 3))
    cell.child(
      row()
        .gap(6)
        .pl(18)
        .items_center()
        .child(note(x.label))
        .child(note("·"))
        .child(
          text(
            cellText[x.status.state] ?? x.status.state,
            x.status.state === "missing"
              ? t.blocked
              : x.status.state === "unsaved"
                ? t.muted
                : t.accent,
            12,
          ).font_medium(),
        ),
    );
  if (issues.length > 3)
    cell.child(note("+" + (issues.length - 3) + " more").pl(18));
  return cell;
}

function serverList(v, body) {
  const s = v.state,
    t = theme();
  const servers = factoryServers(v);
  body.child(
    row()
      .justify_between()
      .items_center()
      .child(
        note(
          "Servers your workers can call. Each machine approves a server for this project and keeps its own secrets and sign-ins.",
        ).flex_1(),
      )
      .child(
        button(
          "mcp-add",
          "Add MCP server",
          (cx) => startAdd(v, cx),
          "primary",
          s.pending,
        ),
      ),
  );
  if (!servers.length) {
    body.child(
      note(
        "No MCP servers yet. Workers use only the repository and their skills.",
      ),
    );
    return;
  }
  const table = stack()
    .rounded(10)
    .border_1()
    .border_color(t.border)
    .bg(t.surface);
  const head = row().px(14).py(10).items_center();
  head.child(note("SERVER").font_family("Menlo").w(200).flex_none());
  head.child(note("WORKERS").font_family("Menlo").w(110).flex_none());
  head.child(note("MACHINES").font_family("Menlo").flex_1());
  table.child(head);
  for (const m of servers) {
    table.child(rule());
    const line = row()
      .id("mcp-row-" + m.name)
      .px(14)
      .py(12)
      .items_start()
      .cursor_pointer()
      .hover((el) => el.bg(t.selected))
      .on_click((_, cx) => openServer(v, cx, m.name))
      .child(
        stack()
          .w(200)
          .flex_none()
          .gap(2)
          .child(
            row()
              .gap(8)
              .items_center()
              .child(icon("plug", t.muted, 14))
              .child(text(m.name, t.foreground, 14).font_medium()),
          )
          .child(note(summary(m))),
      )
      .child(note(workersText(v, m)).w(110).flex_none().truncate())
      .child(machinesCell(v, m));
    table.child(line);
  }
  body.child(table);
  body.child(
    note(
      "Runs go only to machines where every server of the run's workers is ready. Select a server to see every machine and set it up there.",
    ),
  );
}

function masked(placeholder) {
  const input = InputState.new({ placeholder });
  input.set_masked(true);
  return input;
}

function tokenRow(v, key, secret, target, submit) {
  const s = v.state;
  const input = s.mcpTokens?.[key];
  if (!input) return null;
  return row()
    .gap(8)
    .pl(24)
    .pb(10)
    .items_center()
    .child(stack().flex_1().child(field("", input)))
    .child(
      button(
        "mcp-save-" + key,
        "Save to " + target,
        (cx) => {
          const value = input.value();
          if (!value) return;
          input.set_value("");
          delete s.mcpTokens[key];
          submit(cx, value);
        },
        "primary",
        s.pending,
      ),
    );
}

function machineAction(v, m, x) {
  const s = v.state,
    state = x.status.state;
  const remoteOk =
    !x.remote || x.remote.snapshot?.capabilities?.includes("detail");
  if (!remoteOk || state === "unsaved") return null;
  const secrets = x.remote
    ? m.secrets
    : (local(v, m)?.secrets ?? []).filter((q) => !q.set).map((q) => q.name);
  if (state === "token" && secrets.length) {
    const key = x.key + "/" + m.name;
    const open = !!s.mcpTokens?.[key];
    return link("mcp-token-" + key, open ? "Cancel" : "Add token", (cx) => {
      s.mcpTokens ??= {};
      if (open) delete s.mcpTokens[key];
      else s.mcpTokens[key] = masked(secrets[0]);
      cx.notify();
    });
  }
  const pair = actionFor[state];
  if (!pair) return null;
  const [label, op] = pair;
  return link("mcp-" + op + "-" + x.key + "-" + m.name, label, (cx) =>
    v.submit(
      cx,
      x.remote
        ? {
            command: "mcpRemote",
            destination: x.remote.name,
            op,
            name: m.name,
            ...(op === "approve" ? { digest: m.digest } : {}),
          }
        : {
            command: localCommand[op],
            name: m.name,
            ...(op === "approve" ? { digest: m.digest } : {}),
          },
    ),
  );
}

function serverDetail(v, body, m) {
  const s = v.state,
    t = theme();
  const head = row().gap(8).items_center();
  head.child(
    note(
      "Used by " +
        m.workers.join(", ") +
        (m.inheritedBy.length ? "  ·  inherited from workerDefaults" : ""),
    ),
  );
  body.child(
    row()
      .justify_between()
      .items_center()
      .child(head)
      .child(
        link("mcp-back", "All servers", (cx) => {
          s.mcpServer = null;
          cx.notify();
        }),
      ),
  );
  const entry = stack()
    .gap(4)
    .p(12)
    .rounded(8)
    .border_1()
    .border_color(t.border)
    .bg(t.surface);
  if (m.transport === "url")
    entry.child(note("url: " + m.url).font_family("Menlo"));
  else {
    entry.child(note("command: " + m.command).font_family("Menlo"));
    if (m.args?.length)
      entry.child(
        note("args: [" + m.args.join(", ") + "]").font_family("Menlo"),
      );
  }
  if (m.secrets.length)
    entry.child(
      note("secrets: " + m.secrets.join(", ") + " (names only)").font_family(
        "Menlo",
      ),
    );
  body.child(
    stack()
      .gap(8)
      .child(
        row()
          .justify_between()
          .child(note("ENTRY").font_family("Menlo"))
          .child(
            link("mcp-source", "Edit in Source", (cx) =>
              v.editFactory(cx, m.files[0]),
            ),
          ),
      )
      .child(entry)
      .child(note("Declared in " + m.files.join(", ")).font_family("Menlo")),
  );
  const chips = row().gap(6).flex_wrap();
  for (const tool of m.tools)
    chips.child(
      text(tool, t.foreground, 11)
        .font_family("Menlo")
        .bg(t.raised)
        .rounded(6)
        .px(8)
        .py(3),
    );
  body.child(
    stack()
      .gap(8)
      .child(
        note("TOOLS THE WORKERS MAY CALL  ·  " + m.tools.length).font_family(
          "Menlo",
        ),
      )
      .child(chips),
  );
  const card = stack()
    .px(14)
    .py(4)
    .rounded(8)
    .border_1()
    .border_color(t.border)
    .bg(t.surface);
  machines(v, m).forEach((x, i) => {
    if (i) card.child(rule());
    const info = stack()
      .flex_1()
      .gap(1)
      .child(text(x.label, t.foreground, 13));
    if (x.status.detail) info.child(note(x.status.detail));
    const line = row()
      .gap(10)
      .py(9)
      .items_center()
      .child(icon("monitor", t.muted, 14))
      .child(info)
      .child(
        row()
          .gap(6)
          .items_center()
          .child(icon(symbol(x.status.state), tone(x.status.state), 13))
          .child(
            text(
              stateText[x.status.state] ?? x.status.state,
              x.status.state === "ready" ? t.muted : tone(x.status.state),
              13,
            ).font_medium(),
          ),
      );
    const action = machineAction(v, m, x);
    line.child(
      row()
        .w(84)
        .flex_none()
        .justify_end()
        .child(action ?? stack()),
    );
    card.child(line);
    const key = x.key + "/" + m.name;
    const secret = x.remote
      ? m.secrets[0]
      : (local(v, m)?.secrets ?? []).find((q) => !q.set)?.name;
    const entryRow =
      secret &&
      tokenRow(v, key, secret, x.label, (cx, value) =>
        v.submit(
          cx,
          x.remote
            ? {
                command: "mcpRemote",
                destination: x.remote.name,
                op: "secret",
                name: m.name,
                secret,
                value,
              }
            : { command: "mcpSecret", name: m.name, secret, value },
        ),
      );
    if (entryRow) card.child(entryRow);
  });
  body.child(
    stack()
      .gap(8)
      .child(note("ON EACH MACHINE").font_family("Menlo"))
      .child(card),
  );
  body.child(
    note(
      m.secrets.length
        ? "Each machine keeps its own " +
            m.secrets.join(", ") +
            ". Factory sends it to that machine over Herdr and never stores it in the repository."
        : "Approval applies to this project on each machine. Changing the command, arguments, environment or tools needs a new approval.",
    ),
  );
  const mine = local(v, m);
  const actions = row().gap(8).justify_end();
  if (mine && mine.state !== "approve")
    actions.child(
      button(
        "mcp-revoke-" + m.name,
        "Revoke on this Mac",
        (cx) => v.submit(cx, { command: "mcpRevoke", name: m.name }),
        "",
        s.pending,
      ),
    );
  actions.child(
    button(
      "mcp-remove-all-" + m.name,
      "Remove from all workers",
      (cx) =>
        v.submit(cx, {
          command: "mcpRemove",
          name: m.name,
          everywhere: true,
          ...draftInput(v.factoryEdit),
        }),
      "",
      s.pending,
    ),
  );
  body.child(
    row()
      .justify_between()
      .items_center()
      .child(note("Runs with your rights on each machine that approves it."))
      .child(actions),
  );
}

export function mcpPage(v, body) {
  const s = v.state;
  body.gap(16);
  if (s.mcpAdd) return addFlow(v, body);
  const m =
    s.mcpServer && factoryServers(v).find((x) => x.name === s.mcpServer);
  if (m) return serverDetail(v, body, m);
  s.mcpServer = null;
  serverList(v, body);
}

export function serverPicker(v) {
  const s = v.state;
  const servers = factoryServers(v);
  if (!servers.length && !s.mcpAdd) return null;
  const items = servers.map((m) => ({
    id: "choose-mcp-" + m.name,
    label: m.name,
    icon: "plug",
    detail: summary(m),
    selected: s.mcpServer === m.name && !s.mcpAdd,
    pick(cx) {
      openServer(v, cx, m.name);
    },
  }));
  items.push({
    id: "choose-mcp-add",
    icon: "plus",
    label: "Add MCP server…",
    pinned: true,
    pick(cx) {
      startAdd(v, cx);
    },
  });
  const label = s.mcpAdd ? "Add MCP server" : (s.mcpServer ?? "All servers");
  return selector(v, "mcp-selector", label, "plug", items);
}

export function mcpSection(v, w) {
  const s = v.state,
    t = theme();
  const body = section("MCP SERVERS").gap(8);
  const servers = factoryServers(v);
  const mine = w.mcp ?? [];
  const others = servers.filter((m) => !mine.some((x) => x.name === m.name));
  const items = others.map((m) => ({
    id: "use-mcp-" + m.name,
    label: m.name,
    icon: "plug",
    detail: "Used by " + m.workers.join(", "),
    pick(cx) {
      s.menu = null;
      v.submit(cx, {
        command: "mcpAttach",
        worker: w.name,
        name: m.name,
        ...draftInput(v.factoryEdit),
      });
    },
  }));
  items.push({
    id: "use-mcp-new",
    icon: "plus",
    label: "New MCP server…",
    detail: "Opens MCP servers",
    pinned: true,
    pick(cx) {
      s.menu = null;
      startAdd(v, cx, [w.name]);
    },
  });
  body.child(note("Servers this worker can call through Sheep Factory."));
  const use = selector(
    v,
    "use-mcp-" + w.name,
    "Add MCP server",
    "plus",
    items,
    { width: 420 },
  );
  if (!mine.length)
    body.child(note("None. The worker uses only the repository."));
  const card = stack()
    .px(14)
    .py(2)
    .rounded(8)
    .border_1()
    .border_color(t.border)
    .bg(t.surface);
  mine.forEach((m, i) => {
    if (i) card.child(rule());
    const full = servers.find((x) => x.name === m.name) ?? m;
    const [ready, total] = readyCount(v, { ...full, digest: m.digest });
    const state = ready === total ? "ready" : "approve";
    card.child(
      row()
        .gap(10)
        .py(9)
        .items_center()
        .child(icon("plug", t.muted, 14))
        .child(text(m.name, t.foreground, 13).font_medium().w(80).flex_none())
        .child(
          note(m.inherited ? "Inherited from workerDefaults" : "worker.md")
            .flex_1()
            .truncate(),
        )
        .child(
          row()
            .gap(6)
            .items_center()
            .child(icon(symbol(state), tone(state), 13))
            .child(
              text(
                ready === total
                  ? "Ready on " + total + " of " + total
                  : "Ready on " + ready + " of " + total + " machines",
                state === "ready" ? t.muted : tone(state),
                12,
              ),
            ),
        )
        .child(
          link("mcp-open-" + m.name, "Open", (cx) => openServer(v, cx, m.name)),
        )
        .child(
          link("mcp-detach-" + m.name, "Remove", (cx) =>
            v.submit(cx, {
              command: "mcpRemove",
              worker: w.name,
              name: m.name,
              ...draftInput(v.factoryEdit),
            }),
          ),
        ),
    );
  });
  if (mine.length) card.child(rule());
  card.child(row().py(8).child(use));
  body.child(card);
  const inherited = servers
    .filter((m) => m.inheritedBy.length && !mine.some((x) => x.name === m.name))
    .map((m) => m.name);
  if (mine.length && inherited.length && !mine.some((m) => m.inherited))
    body.child(
      note(
        w.name +
          " lists its own servers, so it doesn't inherit " +
          inherited.join(", ") +
          " from workerDefaults.",
      ),
    );
  body.child(note("Set servers up on each machine in MCP servers."));
  return body;
}

function steps(current) {
  const r = row().gap(18).items_center();
  ["1  Server", "2  Tools and secrets", "3  Workers"].forEach((label, i) =>
    r.child(
      text(
        label,
        i === current ? theme().foreground : theme().muted,
        12,
      ).font_weight(i === current ? 600 : 400),
    ),
  );
  return r;
}

function newCustom(s) {
  s.mcpCustom ??= {
    url: false,
    name: InputState.new({ placeholder: "figma" }),
    command: InputState.new({ placeholder: "npx" }),
    args: InputState.new({ placeholder: "Arguments, separated by spaces" }),
    secrets: InputState.new({ placeholder: "FIGMA_API_KEY" }),
    address: InputState.new({ placeholder: "https://mcp.example.com/mcp" }),
  };
}

function probeSource(s) {
  const a = s.mcpAdd;
  if (a.harness) return { harness: a.harness };
  const c = s.mcpCustom;
  const names = c.secrets
    .value()
    .split(/[\s,]+/)
    .filter(Boolean);
  return {
    custom: {
      name: c.name.value().trim(),
      ...(c.url
        ? { url: c.address.value().trim() }
        : {
            command: c.command.value().trim(),
            args: c.args.value().trim()
              ? c.args.value().trim().split(/\s+/)
              : [],
            secrets: Object.fromEntries(names.map((n) => [n, ""])),
          }),
    },
  };
}

function secretsInput(s) {
  const out = {};
  for (const [k, input] of Object.entries(s.mcpAdd.secretInputs ?? {})) {
    const value = input.value();
    if (value) out[k] = value;
  }
  return out;
}

function footer(body, summaryText, actions) {
  const r = row().gap(8);
  for (const a of actions) r.child(a);
  body.child(
    row()
      .justify_between()
      .items_center()
      .pt(4)
      .child(note(summaryText).flex_1())
      .child(r),
  );
}

function addFlow(v, body) {
  const s = v.state,
    a = s.mcpAdd,
    t = theme();
  const cancel = button("mcp-add-cancel", "Cancel", (cx) => {
    s.mcpAdd = null;
    cx.notify();
  });
  if (a.step === "list") {
    body.child(steps(0)).child(field("", a.search));
    body.child(note("FOUND IN HARNESSES ON THIS MAC").font_family("Menlo"));
    const query = a.search.value().trim().toLowerCase();
    const found = (a.harnesses ?? []).filter((h) =>
      h.name.toLowerCase().includes(query),
    );
    if (!a.harnesses) body.child(note("Reading harness settings…"));
    else if (!found.length) body.child(note("No MCP servers found."));
    else {
      const card = stack()
        .px(14)
        .py(2)
        .rounded(8)
        .border_1()
        .border_color(t.border)
        .bg(t.surface);
      found.forEach((h, i) => {
        if (i) card.child(rule());
        const kind =
          h.transport === "url"
            ? "URL"
            : "Command" +
              (h.secrets.length
                ? "  ·  " +
                  h.secrets.length +
                  (h.secrets.length === 1 ? " secret" : " secrets")
                : "");
        card.child(
          row()
            .gap(10)
            .py(10)
            .items_center()
            .child(icon("plug", t.muted, 14))
            .child(
              stack()
                .flex_1()
                .child(text(h.name, t.foreground, 14).font_medium())
                .child(note(kind + "  ·  " + h.sources.join(", "))),
            )
            .child(
              h.added
                ? note("Added")
                : link("mcp-pick-" + h.name, "Add", (cx) => {
                    a.harness = h.name;
                    a.step = "detail";
                    a.draft = a.probe = null;
                    v.submit(cx, {
                      command: "mcpProbe",
                      server: { harness: h.name },
                    });
                  }),
            ),
        );
      });
      body.child(card);
    }
    body.child(
      row()
        .id("mcp-custom")
        .gap(10)
        .px(14)
        .py(10)
        .rounded(8)
        .border_1()
        .border_color(t.border)
        .items_center()
        .cursor_pointer()
        .on_click((_, cx) => {
          newCustom(s);
          a.harness = null;
          a.step = "custom";
          cx.notify();
        })
        .child(icon("plus", t.accent, 14))
        .child(text("Custom MCP server…", t.accent, 13).flex_1())
        .child(note("Command or URL")),
    );
    footer(
      body,
      "Secret values in these configurations are never copied into the repository.",
      [cancel],
    );
    return;
  }
  if (a.step === "custom") {
    const c = s.mcpCustom;
    const kind = row().gap(0).p(2).rounded(7).border_1().border_color(t.border);
    for (const [label, url] of [
      ["Command", false],
      ["URL", true],
    ])
      kind.child(
        button(
          "mcp-kind-" + label,
          label,
          (cx) => {
            c.url = url;
            cx.notify();
          },
          c.url === url ? "selected" : "tab",
        ),
      );
    body.child(steps(0)).child(row().child(kind)).child(field("Name", c.name));
    body.child(
      note(
        "The name the agent sees. Letters, numbers, dashes and underscores.",
      ),
    );
    if (c.url) {
      body.child(field("URL", c.address));
      body.child(
        note(
          "Servers that need a sign-in ask for it on each machine after you add them.",
        ),
      );
    } else {
      body.child(field("Command", c.command));
      body.child(
        note(
          "Use a command found on every machine, like npx, uvx or docker, or a standard install path.",
        ),
      );
      body.child(field("Arguments", c.args)).child(field("Secrets", c.secrets));
      body.child(
        note(
          "Names only. Each machine enters its own value. The server gets them as environment variables.",
        ),
      );
    }
    footer(body, "Factory starts the server once to read its tools.", [
      cancel,
      button(
        "mcp-custom-check",
        "Check server",
        (cx) => {
          a.step = "detail";
          a.draft = a.probe = null;
          v.submit(cx, { command: "mcpProbe", server: probeSource(s) });
        },
        "primary",
        s.pending,
      ),
    ]);
    return;
  }
  if (a.step === "workers") return workersStep(v, body);
  body.child(steps(1));
  if (!a.draft) {
    body.child(note("Checking the server…"));
    footer(body, "", [cancel]);
    return;
  }
  const e = a.draft.entry;
  const box = stack()
    .gap(6)
    .p(12)
    .rounded(8)
    .border_1()
    .border_color(t.border)
    .child(note("ENTRY").font_family("Menlo"))
    .child(
      note(
        e.url
          ? "url: " + e.url
          : "command: " + [e.command, ...(e.args ?? [])].join(" "),
      ).font_family("Menlo"),
    );
  body.child(box);
  const secrets = a.draft.secrets.filter((q) => a.secretInputs?.[q.name]);
  if (secrets.length) {
    const card = stack()
      .gap(8)
      .p(12)
      .rounded(8)
      .border_1()
      .border_color(t.border)
      .child(
        note(secrets.length === 1 ? "SECRET" : "SECRETS").font_family("Menlo"),
      );
    for (const q of secrets)
      card.child(
        field(
          q.name + (q.known ? "  ·  Found on this Mac" : ""),
          a.secretInputs[q.name],
        ),
      );
    card.child(
      note(
        "The name goes into the factory. The value stays on this Mac. Other machines ask for it when you approve the server there.",
      ),
    );
    body.child(card);
  }
  const p = a.probe;
  if (p && !p.ok) {
    body.child(
      stack()
        .gap(6)
        .p(14)
        .rounded(8)
        .border_1()
        .border_color(t.blocked)
        .child(
          row()
            .gap(8)
            .items_center()
            .child(icon("error", t.blocked, 14))
            .child(
              text(
                a.draft.name + " didn't answer on this Mac",
                t.foreground,
                13,
              ).font_weight(600),
            ),
        )
        .child(note(p.detail)),
    );
  }
  if (p?.tools?.length) {
    a.ticked ??= new Set(p.tools.filter((x) => !x.changes).map((x) => x.name));
    const card = stack()
      .gap(6)
      .p(12)
      .rounded(8)
      .border_1()
      .border_color(t.border)
      .child(
        note(
          "TOOLS THE WORKERS MAY CALL  ·  " +
            a.ticked.size +
            " OF " +
            p.tools.length,
        ).font_family("Menlo"),
      );
    for (const tool of p.tools) {
      const on = a.ticked.has(tool.name);
      card.child(
        row()
          .id("mcp-tool-" + tool.name)
          .gap(8)
          .items_center()
          .cursor_pointer()
          .on_click((_, cx) => {
            if (on) a.ticked.delete(tool.name);
            else a.ticked.add(tool.name);
            cx.notify();
          })
          .child(mark(on, false))
          .child(
            text(tool.name, on ? t.foreground : t.muted, 12).font_family(
              "Menlo",
            ),
          )
          .child(note(tool.description.slice(0, 80)).truncate()),
      );
    }
    card.child(note("Tools that change or delete things start unticked."));
    body.child(card);
  }
  footer(
    body,
    p?.ok ? "Checked on this Mac  ·  " + p.tools.length + " tools" : "",
    [
      cancel,
      button(
        "mcp-recheck",
        "Check again",
        (cx) => {
          a.probe = null;
          v.submit(cx, {
            command: "mcpProbe",
            server: probeSource(s),
            secrets: secretsInput(s),
          });
        },
        p?.ok ? "" : "primary",
        s.pending,
      ),
      ...(p?.ok
        ? [
            button(
              "mcp-next-workers",
              "Next: workers",
              (cx) => {
                a.step = "workers";
                cx.notify();
              },
              "primary",
              s.pending || !a.ticked?.size,
            ),
          ]
        : []),
    ],
  );
}

function mark(on, radio) {
  const t = theme();
  const box = stack()
    .w(14)
    .h(14)
    .flex_none()
    .rounded(radio ? 7 : 3)
    .border_1()
    .border_color(on ? t.accent : t.muted)
    .items_center()
    .justify_center();
  if (!on) return box;
  return radio
    ? box.child(stack().w(6).h(6).rounded(3).bg(t.accent))
    : box.bg(t.accent).child(icon("check", t.background, 10));
}

function choice(id, on, label, detail, radio, onPick) {
  const t = theme();
  const r = row()
    .id(id)
    .gap(10)
    .px(12)
    .py(10)
    .rounded(8)
    .border_1()
    .border_color(on ? t.accent : t.border)
    .cursor_pointer()
    .on_click((_, cx) => onPick(cx))
    .child(mark(on, radio));
  const info = stack()
    .flex_1()
    .gap(2)
    .child(text(label, t.foreground, 13).font_medium());
  if (detail) info.child(note(detail));
  return r.child(info);
}

function workersStep(v, body) {
  const s = v.state,
    a = s.mcpAdd,
    t = theme();
  const form = editorForm(v);
  const name = a.draft.name;
  const servers = factoryServers(v);
  const inherited = servers
    .filter((m) => m.inheritedBy.length)
    .map((m) => m.name);
  body.child(steps(2)).child(title("Which workers can call " + name + "?", 15));
  body.child(
    choice(
      "mcp-all-workers",
      a.defaults,
      "All workers",
      "Writes workerDefaults in factory.yaml. Workers with their own MCP servers don't inherit it.",
      true,
      (cx) => {
        a.defaults = true;
        cx.notify();
      },
    ),
  );
  body.child(
    choice(
      "mcp-some-workers",
      !a.defaults,
      "Selected workers",
      "Writes mcpServers in each worker.md.",
      true,
      (cx) => {
        a.defaults = false;
        cx.notify();
      },
    ),
  );
  if (!a.defaults) {
    const list = stack().gap(4).pl(26);
    for (const w of form.workers) {
      const on = a.workers.has(w.name);
      const own = (w.mcp ?? []).filter((m) => !m.inherited).map((m) => m.name);
      const from = (w.mcp ?? []).filter((m) => m.inherited).map((m) => m.name);
      const detail = own.length
        ? "Has " + own.join(", ")
        : from.length
          ? "Inherits " + from.join(", ") + " from workerDefaults"
          : "";
      list.child(
        row()
          .id("mcp-worker-" + w.name)
          .gap(10)
          .py(4)
          .items_center()
          .cursor_pointer()
          .on_click((_, cx) => {
            if (on) a.workers.delete(w.name);
            else a.workers.add(w.name);
            cx.notify();
          })
          .child(mark(on, false))
          .child(
            text(w.name, t.foreground, 12)
              .font_family("Menlo")
              .w(100)
              .flex_none(),
          )
          .child(note(detail)),
      );
    }
    body.child(list);
    const copied = form.workers.filter(
      (w) =>
        a.workers.has(w.name) &&
        inherited.length &&
        !(w.mcp ?? []).some((m) => !m.inherited),
    );
    for (const w of copied)
      body.child(
        row()
          .gap(10)
          .p(12)
          .rounded(8)
          .bg(t.raised)
          .child(icon("info", t.ansi3, 14))
          .child(
            note(
              w.name +
                " will list its own servers, so " +
                inherited.join(", ") +
                " " +
                (inherited.length === 1 ? "is" : "are") +
                " copied into " +
                w.file +
                " with " +
                name +
                ". Changes in workerDefaults no longer reach " +
                w.name +
                ".",
            ).flex_1(),
          ),
      );
  }
  const targets = a.defaults
    ? "Writes factory.yaml"
    : a.workers.size
      ? "Writes " +
        form.workers
          .filter((w) => a.workers.has(w.name))
          .map((w) => w.file)
          .join(" and ")
      : "Choose at least one worker.";
  footer(body, targets, [
    button("mcp-back-tools", "Back", (cx) => {
      a.step = "detail";
      cx.notify();
    }),
    button(
      "mcp-add-factory",
      "Add to factory",
      (cx) =>
        v.submit(cx, {
          command: "mcpAdd",
          ...(a.defaults ? { defaults: true } : { workers: [...a.workers] }),
          server: probeSource(s),
          secrets: secretsInput(s),
          tools: [...a.ticked],
          ...draftInput(v.factoryEdit),
        }),
      "primary",
      s.pending || (!a.defaults && !a.workers.size),
    ),
  ]);
}

export function mcpReply(v, request, result) {
  const s = v.state,
    a = s.mcpAdd;
  if (request.command === "mcpHarnesses" && a) a.harnesses = result.harnesses;
  if (request.command === "mcpProbe" && a) {
    a.draft = result.draft;
    a.probe = result.probe;
    a.ticked = null;
    a.secretInputs ??= {};
    for (const secret of result.draft.secrets)
      a.secretInputs[secret.name] ??= masked(
        secret.known ? "Found in harness settings" : "Value",
      );
  }
}
