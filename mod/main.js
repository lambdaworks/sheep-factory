import { View } from "gpui-kit";
import { InputState, TextareaState, EditorState } from "gpui-base";
import { checking, focused, spaces, panes, pickFolder } from "herdr";
import { read, send, source } from "./bridge.js";
import {
  context,
  initial,
  newId,
  applySnapshot,
  active,
  decision,
} from "./model.js";
import { renderPanel } from "./ui.js";

function location() {
  return context(spaces(), focused(), panes());
}

export default class Factory extends View {
  init(_props, cx) {
    this.rootFocus = cx.focus_handle();
    this.source = EditorState.new({
      readonly: true,
      soft_wrap: true,
      font_size: 12,
    });
    this.editors = {};
    for (const key of ["diff", "regression", "check"])
      this.editors[key] = EditorState.new({
        readonly: true,
        soft_wrap: true,
        line_numbers: false,
        font_size: 12,
      });
    this.reset(location());
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(500, (cx) => {
      if (this.sync(cx)) return;
      const s = this.state;
      if (
        s.location.cwd &&
        !s.pending &&
        !s.loading &&
        Date.now() - this.lastRead > (s.data?.runs.some(active) ? 2200 : 12000)
      )
        this.refresh(cx);
    });
  }
  reset(current) {
    this.state = { ...initial(), location: current };
    this.rowFocus = new Map();
    this.draft = null;
    this.starter = null;
    this.reason = InputState.new({
      placeholder: "Required for rework or discard",
    });
    this.reasonKind = "other";
    this.filters = Object.fromEntries(
      ["taskType", "revision", "evaluator", "from", "to"].map((k) => [
        k,
        InputState.new({ value: "" }),
      ]),
    );
    this.filter = { cohort: "production" };
    this.rejection = InputState.new({
      placeholder: "Why should this proposal stop?",
    });
    this.gate = null;
    this.lastRead = 0;
  }
  sync(cx) {
    const next = location();
    if (this.state.location.key === next.key) return false;
    this.reset(next);
    this.refresh(cx);
    cx.notify();
    return true;
  }
  prepareRows(cx) {
    for (const r of this.state.data.runs) {
      if (!this.rowFocus.has(r.runId))
        this.rowFocus.set(r.runId, cx.focus_handle());
    }
  }
  refresh(cx, mutation = null, restore = null) {
    const s = this.state;
    if (!s.location.cwd || s.pending) return;
    const epoch = ++s.epoch;
    s.pending = !!mutation;
    s.loading = true;
    const cwd = s.location.cwd;
    cx.notify();
    cx.spawn(async (cx) => {
      const current = () => s === this.state && epoch === s.epoch;
      try {
        if (mutation) {
          try {
            const result = await send(cwd, mutation);
            if (!current()) return;
            if (
              result.kind === "approve" ||
              result.kind === "undo" ||
              result.kind === "reject"
            ) {
              s.proposal = null;
              s.comparison = null;
              s.benchmark = null;
              this.rejection.set_value("");
            } else if (result.proposal) {
              s.proposal = result.proposal;
              s.comparison = result.comparison;
              this.rejection.set_value("");
            }
            if (
              mutation.command === "schedule" &&
              mutation.operation === "add"
            ) {
              s.page = "Projects";
              this.draft = null;
            }
            if (result.runId) {
              s.selected = result.runId;
              if (mutation.command === "start") {
                s.page = "Runs";
                this.draft = null;
              }
            }
            if (
              mutation.command === "createFactory" ||
              mutation.command === "import"
            ) {
              s.page = "Blueprint";
              s.revision = result.revision;
              s.setup = null;
              this.starter = null;
            } else {
              s.revision = null;
              if (mutation.command === "bind") s.setup = null;
            }
            s.source = null;
            s.notice = "";
          } catch (e) {
            if (!current()) return;
            if (!e.code || e.code === "unavailable") throw e;
            s.notice = e.message;
          }
        }
        const data = await read(
          cwd,
          s.selected,
          s.revision,
          s.page === "Quality" && !s.selected ? this.filter : null,
          s.page === "Improve" && !s.selected,
          s.page === "Projects",
        );
        if (!current()) return;
        if (s.location.expected && data.projectId !== s.location.expected)
          throw Error("Project moved. Reopen the checkout.");
        if (s.data && data.projectId !== s.data.projectId) {
          this.reset(s.location);
          this.refresh(cx);
          return;
        }
        applySnapshot(s, data);
        this.prepareRows(cx);
        for (const [key, editor] of Object.entries(this.editors)) {
          const content =
            (key === "diff"
              ? data.detail?.candidate?.diff
              : data.detail?.[key]?.log) || "";
          if (editor.value() !== content) editor.set_value(content);
        }
        s.error = "";
        const gate = data.detail?.gate?.gateId;
        if (gate !== this.gate) {
          this.reason.set_value("");
          this.reasonKind = "other";
          this.gate = gate;
        }
        if (restore) this.rowFocus.get(restore)?.focus();
      } catch (e) {
        if (!current()) return;
        s.online = false;
        s.error = e.message || "Factory bridge unavailable.";
      } finally {
        if (current()) {
          s.pending = false;
          s.loading = false;
          this.lastRead = Date.now();
          cx.notify();
        }
      }
    });
  }
  keyboard(cx, key) {
    if (key === "cmd-r") {
      cx.stop_propagation();
      if (!this.sync(cx)) this.refresh(cx);
    } else if (key === "cmd-[" && this.state.selected) {
      cx.stop_propagation();
      this.navigate(cx, this.state.page);
    }
  }
  navigate(cx, page, selected = null, revision = null) {
    const s = this.state;
    if (s.pending || this.sync(cx)) return;
    const prior = s.selected;
    s.source = null;
    s.page = page;
    s.selected = selected;
    s.revision = revision;
    s.notice = "";
    if (page === "New run" && !this.draft) this.newDraft();
    this.refresh(cx, null, prior && !selected ? prior : null);
  }
  switchProject(cx, entry) {
    const s = this.state;
    if (s.pending || this.sync(cx) || !entry.available || !s.online) return;
    this.reset({ ...s.location, cwd: entry.root, expected: entry.projectId });
    this.refresh(cx);
    cx.notify();
  }
  confirmProject(cx) {
    if (this.sync(cx)) return;
    const s = this.state,
      d = s.data;
    if (!d || !s.online || s.pending) return;
    s.confirmed = true;
    if (!d.activeRevision)
      this.navigate(cx, d.revisions.length ? "Blueprint" : "Improve");
    else cx.notify();
  }
  setup(cx, screen) {
    if (this.sync(cx) || this.state.pending) return;
    const s = this.state;
    if (!s.data || s.data.activeRevision) return;
    if (screen === "create" && !this.starter) {
      const name = s.data.root.split("/").pop();
      this.starter = {
        name: InputState.new({ value: name }),
        model: InputState.new({ value: "gpt-6.2-sol" }),
        attempts: InputState.new({ value: "3" }),
        threshold: InputState.new({ value: "8.8" }),
      };
    }
    s.setup = screen;
    s.scenario = 0;
    s.notice = "";
    if (s.page !== "Improve") this.navigate(cx, "Improve");
    else cx.notify();
  }
  createFactory(cx) {
    const f = this.starter;
    if (!f || this.sync(cx) || this.state.data?.activeRevision) return;
    const numeric = (field) =>
      field.value().trim() ? Number(field.value()) : null;
    this.submit(cx, {
      command: "createFactory",
      name: f.name.value().trim(),
      model: f.model.value().trim(),
      maxAttempts: numeric(f.attempts),
      shadowThreshold: numeric(f.threshold),
    });
  }
  chooseFactory(cx) {
    const s = this.state;
    if (!s.online || s.pending || this.sync(cx)) return;
    cx.spawn(async (cx) => {
      try {
        const directory = await pickFolder({
          prompt: "Choose the directory containing factory.yaml",
        });
        if (directory && s === this.state)
          this.submit(cx, { command: "import", directory });
      } catch {
        if (s === this.state) {
          s.notice = "Could not open the folder picker.";
          cx.notify();
        }
      }
    });
  }
  inspectSource(cx, revision, index) {
    const s = this.state;
    if (s.pending || this.sync(cx)) return;
    const key = revision + "-" + index;
    s.source = key;
    s.filename = null;
    cx.spawn(async (cx) => {
      try {
        const file = await source(s.location.cwd, revision, index);
        if (
          s !== this.state ||
          s.source !== key ||
          s.data.projectId !== file.projectId
        )
          return;
        this.source.set_value(file.content);
        s.filename = file.path;
      } catch (e) {
        if (s === this.state) {
          s.error = e.message;
          s.online = false;
        }
      }
      cx.notify();
    });
  }
  newDraft(adapter = this.state.data?.demo ? "demo" : "codex") {
    const example = adapter === "demo" ? this.state.data.demo : null;
    this.draft = {
      adapter,
      runId: newId(),
      scheduleName: InputState.new({ placeholder: "daily-check" }),
      time: InputState.new({ value: "09:00" }),
      zone: InputState.new({ value: "UTC" }),
      type: InputState.new({ value: "Bug fix" }),
      bugId: InputState.new({ placeholder: "Example PROJ-123" }),
      task: TextareaState.new({
        rows: 2,
        value: example?.task || "",
        placeholder: "What should change?",
      }),
      acceptance: TextareaState.new({
        rows: 2,
        value: example?.acceptance || "",
        placeholder: "Which observable behavior proves the fix?",
      }),
      files: InputState.new({
        value: example?.files.join(", ") || "",
        placeholder: "src/save.mjs, test/retry.test.mjs",
      }),
      seconds: InputState.new({ value: String(example?.seconds || 90) }),
    };
  }
  submit(cx, action) {
    const s = this.state;
    if (this.sync(cx) || !s.online || !s.confirmed || s.pending || !s.data)
      return;
    s.notice = "";
    this.refresh(cx, {
      version: 1,
      requestId: newId(),
      projectId: s.data.projectId,
      ...action,
    });
  }
  launch(cx, recurring = false) {
    const s = this.state,
      d = this.draft;
    if (!d || !s.data) return;
    const task =
      s.data.demo && d.adapter === "demo"
        ? s.data.demo
        : {
            task: d.task.value().trim(),
            ...(d.bugId.value().trim()
              ? { bugId: d.bugId.value().trim() }
              : {}),
            acceptance: d.acceptance.value().trim(),
            files: d.files
              .value()
              .split(",")
              .map((v) => v.trim())
              .filter(Boolean),
            seconds: Number(d.seconds.value()),
          };
    const taskType = d.type.value().trim();
    if (
      !taskType ||
      !task.task ||
      !task.acceptance ||
      !task.files.length ||
      !Number.isInteger(task.seconds) ||
      task.seconds < 1 ||
      task.seconds > 300
    ) {
      s.notice = "Complete all fields and set a 1–300 second stage limit.";
      cx.notify();
      return;
    }
    if (recurring)
      return this.submit(cx, {
        command: "schedule",
        key: d.scheduleName.value().trim(),
        operation: "add",
        revision: s.data.activeRevision,
        generation: s.data.generation,
        spec: {
          time: d.time.value().trim(),
          zone: d.zone.value().trim(),
          adapter: d.adapter,
          taskType,
          task,
        },
      });
    this.submit(cx, {
      command: "start",
      runId: d.runId,
      expectedVersion: 0,
      revision: s.data.activeRevision,
      base: s.data.base,
      adapter: d.adapter,
      taskType,
      task,
    });
  }
  filterQuality(cx, cohort) {
    if (this.sync(cx) || this.state.pending) return;
    const next = { cohort };
    for (const [key, field] of Object.entries(this.filters)) {
      const value = field.value().trim();
      if (value) next[key] = value;
    }
    if (
      [next.from, next.to].some(
        (d) =>
          d &&
          (!/^\d{4}-\d{2}-\d{2}$/.test(d) ||
            !Number.isFinite(Date.parse(d)) ||
            new Date(d).toISOString().slice(0, 10) !== d),
      ) ||
      (next.from && next.to && next.from > next.to)
    ) {
      this.state.notice = "Use an ordered date range in YYYY-MM-DD format.";
      cx.notify();
      return;
    }
    this.filter = next;
    this.state.metric = null;
    this.state.notice = "";
    this.refresh(cx);
  }
  decide(cx, run, action) {
    const reason = this.reason.value().trim();
    if (action !== "accept" && !reason) {
      this.state.notice =
        "Add a reason before requesting rework or discarding.";
      cx.notify();
      this.reason.focus();
      return;
    }
    this.submit(cx, {
      ...decision(run, action, reason),
      ...(action === "accept" ? {} : { reasonKind: this.reasonKind }),
    });
  }
  render(cx) {
    return renderPanel(this, cx);
  }
}
