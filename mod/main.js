import { flushDraft, unsaved } from "./views/draft-save.js";
import { View } from "gpui-kit";
import { InputState, TextareaState, EditorState } from "gpui-base";
import { checking, focused, spaces, panes, pickFolder, pickFiles } from "herdr";
import { read, send, source, catalog } from "./bridge.js";
import {
  context,
  initial,
  newId,
  applySnapshot,
  active,
  canGoBack,
  currentChange,
  fileList,
  pickedPaths,
  launchInput,
  automatic,
  draftIssue,
  starterIssue,
  decision,
} from "./model.js";
import { canDecide, reviewKey, runView } from "./views/run-model.js";
import { changeActions } from "./views/change-model.js";
import {
  projectKey,
  bookmark,
  resumeView,
  matches,
  destinationKey,
} from "./views/project-model.js";
import {
  enterFactory,
  editableGraph,
  openEditor,
  editorAction,
  editorReply,
} from "./views/factory-editor.js";
import { renderPanel } from "./ui.js";

function location() {
  return context(spaces(), focused(), panes());
}

export default class Factory extends View {
  init(_props, cx) {
    this.rootFocus = cx.focus_handle();
    this.pickerFocus = cx.focus_handle();
    this.visited = new Map();
    this.factoryDrafts = new Map();
    this.factoryDiff = EditorState.new({
      readonly: true,
      soft_wrap: true,
      line_numbers: false,
      language: "diff",
      font_size: 13,
    });
    this.source = EditorState.new({
      readonly: true,
      soft_wrap: true,
      font_size: 12,
    });
    this.editors = {};
    for (const key of ["diff", "regression", "check", "file"])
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
        !s.pending &&
        !s.loading &&
        !s.picker &&
        s.online &&
        flushDraft(this, cx, null, false)
      )
        return;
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
    const old = this.state;
    if (old?.data) {
      const key = projectKey(old.data);
      this.visited.set(key, bookmark(old, this.run, this.filter));
      if (this.factoryEdit) this.factoryDrafts.set(key, this.factoryEdit);
      else this.factoryDrafts.delete(key);
    }
    this.factoryEdit = null;
    this.state = { ...initial(), location: current };
    this.rowFocus = new Map();
    this.search = InputState.new({
      placeholder: "Search by project, path or machine",
    });
    this.search.on("change", (_e, cx) => cx.notify());
    this.search.on("submit", (_e, cx) => this.openMatch(cx));
    this.draft = null;
    this.starter = null;
    this.reason = TextareaState.new({
      rows: 2,
      placeholder: "Describe the reason for this decision.",
    });
    this.reason.on("change", (_event, cx) => cx.notify());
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
    this.rejection.on("change", (_event, cx) => cx.notify());
    this.run = runView(null);
    this.lastRead = 0;
  }
  sync(cx) {
    const next = location();
    if (this.state.location.key === next.key) return false;
    flushDraft(this, cx);
    this.reset(next);
    this.refresh(cx);
    cx.notify();
    return true;
  }
  prepareRows(cx) {
    for (const change of this.state.data.changes || []) {
      if (!this.rowFocus.has(change.comparison))
        this.rowFocus.set(change.comparison, cx.focus_handle());
    }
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
            if (!current() || this.sync(cx)) return;
            if (editorReply(this, cx, mutation, result)) return;
            if (
              mutation.command === "preflight" ||
              mutation.command === "suggestFiles"
            ) {
              const input = launchInput(this.draft, s.data);
              if (result.projectId !== s.data.projectId)
                throw Error("Project changed. Review the current checkout.");
              if (
                JSON.stringify(input) === JSON.stringify(s.checkingInput) &&
                result.revision === input.revision &&
                result.base === input.base &&
                result.generation === input.generation &&
                Array.isArray(result.files) &&
                result.files.length
              )
                s.preview = { ...result, input };
              else s.notice = "The draft changed. Review again.";
              return;
            }
            if (
              result.kind === "approve" ||
              result.kind === "undo" ||
              result.kind === "reject" ||
              result.rejection
            ) {
              s.rejecting = null;
              s.review = null;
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
              s.page = "Schedules";
              s.preview = null;
              s.origin = null;
              this.draft = null;
            }
            if (result.runId) {
              s.selected = result.runId;
              if (mutation.command === "start") {
                s.page = "Runs";
                s.preview = null;
                s.origin = null;
                this.draft = null;
              }
            }
            if (
              mutation.command === "createFactory" ||
              mutation.command === "import"
            ) {
              s.editing = false;
              s.page = "Blueprint";
              s.revision = result.revision;
              s.stageIndex = 0;
              s.setup = null;
              this.starter = null;
            } else if (!s.picker) {
              s.revision = null;
              if (mutation.command === "bind") s.setup = null;
            }
            if (!s.picker) s.source = null;
            s.notice = "";
          } catch (e) {
            if (!current()) return;
            if (!e.code || e.code === "unavailable") throw e;
            if (mutation.command === "activateFactory") s.factoryReview = null;
            if (!s.picker && s.page === "New run") s.preview = null;
            s.notice = e.message;
          }
        }
        const data = s.picker
          ? await read(cwd, null, null, null, "Projects")
          : await read(
              cwd,
              s.selected,
              s.revision,
              s.page === "Quality" && !s.selected ? this.filter : null,
              s.selected ? null : s.review ? "Improve" : s.page,
            );
        if (!current() || this.sync(cx)) return;
        if (
          s.location.expected &&
          (data.projectId !== s.location.expected || data.root !== cwd)
        )
          throw Error("Project moved. Reopen the checkout.");
        if (
          s.data &&
          (data.projectId !== s.data.projectId || data.root !== s.data.root)
        ) {
          this.reset(s.location);
          this.refresh(cx);
          return;
        }
        if (s.picker) {
          s.picker.data = data;
          s.online = true;
          s.error = "";
          if (s.picker.focus) {
            s.picker.focus = false;
            this.search.focus();
          }
          return;
        }
        const firstRead = !s.data;
        applySnapshot(s, data);
        if (
          !s.catalog &&
          ["Setup", "Blueprint", "Revisions", "New run"].includes(s.page)
        ) {
          s.catalog = { source: "loading", models: [] };
          cx.spawn(async (cx) => {
            const result = await catalog(cwd, data.projectId);
            if (s !== this.state) return;
            s.catalog = result;
            cx.notify();
          });
        }
        if (
          s.factoryReview &&
          (data.generation !== s.factoryReview.generation ||
            data.activeRevision !== s.factoryReview.base)
        ) {
          s.factoryReview = null;
          s.notice = "The active factory changed. Review the new diff.";
        }
        if (s.rejecting && s.rejecting !== changeActions(s)?.key) {
          s.rejecting = null;
          this.rejection.set_value("");
          s.notice =
            "The comparison changed. Inspect the current evidence before deciding.";
        }
        if (
          s.preview &&
          (data.base !== s.preview.base ||
            data.activeRevision !== s.preview.revision ||
            data.generation !== s.preview.generation)
        ) {
          s.preview = null;
          s.notice =
            "The base commit or factory changed. Review the updated run.";
        }
        this.prepareRows(cx);
        if (!s.origin?.selected) this.updateRun(data.detail);
        s.error = "";
        if (s.resume) {
          if (s.page === "Blueprint" && s.resume.graph === data.graph?.revision)
            s.stageIndex = s.resume.stageIndex;
          if (s.selected && s.resume.runKey === this.run.key)
            this.run.tab = s.resume.tab;
          s.resume = null;
        }
        if (firstRead) this.openProject(cx);
        else if (s.page === "Setup" && data.activeRevision) {
          s.setup = null;
          this.starter = null;
          this.navigate(cx, "Work");
        }
        if (s.page === "Blueprint" && s.openYaml && !editableGraph(s)) {
          s.openYaml = false;
          this.showYaml(cx);
        }
        if (restore) (this.rowFocus.get(restore) || this.rootFocus).focus();
      } catch (e) {
        if (!current()) return;
        s.online = false;
        s.error = e.message || "Factory bridge unavailable.";
      } finally {
        if (current()) {
          s.pending = false;
          s.checkingInput = null;
          s.loading = false;
          this.lastRead = Date.now();
          if (
            s.online &&
            !s.notice &&
            (!mutation ||
              [
                "discardFactoryDraft",
                "bind",
                "import",
                "createFactory",
              ].includes(mutation.command))
          )
            enterFactory(this, cx);
          cx.notify();
          if (s.nextEditorAction) {
            const next = s.nextEditorAction;
            s.nextEditorAction = null;
            this.factoryAction(cx, next);
          }
        }
      }
    });
  }
  keyboard(cx, key) {
    const s = this.state;
    const pages = {
      "cmd-alt-1": "Work",
      "cmd-alt-2": "Blueprint",
      "cmd-alt-3": "Improve",
    };
    if (key === "cmd-s" && s.editing && !s.factoryReview && !s.picker) {
      cx.stop_propagation();
      return this.factoryAction(cx, "save");
    }
    if (key === "cmd-r") {
      cx.stop_propagation();
      if (!this.sync(cx)) this.refresh(cx);
    } else if (
      (key === "cmd-[" || key === "cmd-alt-b" || key === "escape") &&
      canGoBack(s)
    ) {
      cx.stop_propagation();
      this.back(cx);
    } else if (s.data && !s.pending) {
      if (key === "cmd-k") {
        cx.stop_propagation();
        if (s.picker) this.back(cx);
        else this.navigate(cx, "Projects");
      } else if (!s.picker && Object.hasOwn(pages, key)) {
        cx.stop_propagation();
        this.navigate(cx, pages[key]);
      } else if (
        !s.picker &&
        key === "cmd-shift-n" &&
        s.online &&
        s.page !== "New run"
      ) {
        cx.stop_propagation();
        this.navigate(
          cx,
          s.data.activeRevision
            ? "New run"
            : s.data.revisions.length
              ? "Blueprint"
              : "Setup",
        );
      }
    }
  }
  openMatch(cx) {
    const s = this.state,
      dir = s.picker?.data?.directory;
    if (
      !dir ||
      s.picker.remote ||
      s.pending ||
      s.loading ||
      !this.search.value().trim()
    )
      return;
    const { local, remote } = matches(
      dir,
      this.search.value(),
      s.data.projectId,
      this.visited,
    );
    if (local.length + remote.length !== 1) return;
    if (remote.length) this.showRemote(cx, remote[0]);
    else if (local[0].projectId === s.data.projectId) this.back(cx);
    else this.switchProject(cx, local[0]);
  }
  showRemote(cx, entry) {
    const s = this.state;
    if (!s.picker || s.pending || this.sync(cx)) return;
    s.picker.remote = destinationKey(entry);
    this.rootFocus.focus();
    cx.notify();
  }
  back(cx) {
    const s = this.state;
    if (s.pending || this.sync(cx)) return;
    if (!s.data && s.previous) {
      this.reset(s.previous);
      this.refresh(cx);
    } else if (s.picker?.remote) {
      s.picker.remote = null;
      this.search.focus();
      cx.notify();
    } else if (s.picker) {
      s.notice = s.picker.previousNotice;
      s.picker = null;
      this.pickerFocus.focus();
      this.refresh(cx);
    } else if (s.factoryReview) {
      s.factoryReview = null;
      cx.notify();
    } else if (s.editing) {
      if (s.modelPicker) s.modelPicker = null;
      else if (this.factoryEdit.confirm) this.factoryEdit.confirm = false;
      else if (!this.factoryEdit.visual)
        return this.editFactory(cx, null, s.stageIndex ?? 0);
      else return this.navigate(cx, s.data.activeRevision ? "Work" : "Setup");
      cx.notify();
    } else if (s.source) {
      s.source = null;
      cx.notify();
    } else if (["Blueprint", "Revisions"].includes(s.page) && s.revision) {
      this.navigate(cx, "Revisions");
    } else if (s.selected && this.run.action) {
      this.dismissDecision(cx);
    } else if (s.rejecting) {
      this.cancelRejection(cx);
    } else if (s.page === "Quality" && s.qualityOrigin && !s.selected) {
      Object.assign(s, s.qualityOrigin);
      s.qualityOrigin = null;
      s.notice = "";
      this.refresh(cx);
    } else if (s.page === "New run" && s.preview) {
      if (automatic(this.draft)) {
        this.draft.restricted = true;
        this.draft.advanced = true;
        this.draft.files.set_value(s.preview.files.join("\n"));
      }
      s.preview = null;
      s.notice = "";
      cx.notify();
    } else if (s.page === "Setup" && s.setup && !s.selected) {
      this.setup(cx, null);
    } else if (s.selected) {
      const prior = s.selected;
      s.selected = null;
      s.notice = "";
      this.refresh(cx, null, prior);
    } else if (s.page === "New run") {
      Object.assign(s, s.origin || { page: "Work" });
      s.origin = null;
      s.notice = "";
      this.refresh(cx);
    } else this.navigate(cx, s.page);
  }
  openChange(cx, change) {
    const s = this.state;
    if (s.pending || this.sync(cx) || !currentChange(s.data, change)) return;
    s.review = change;
    s.proposal = change.kind === "threshold" ? change.id : null;
    s.benchmark = change.kind === "benchmark" ? change.id : null;
    s.comparison = change.comparison;
    s.discovery = null;
    this.rejection.set_value("");
    this.refresh(cx);
  }
  openEvidence(cx, entry, comparison = entry.comparison) {
    const s = this.state;
    if (s.pending || this.sync(cx)) return;
    s.proposal = entry.kind === "threshold" ? entry.id : null;
    s.benchmark = entry.kind === "benchmark" ? entry.id : null;
    s.comparison = comparison;
    s.discovery = null;
    this.cancelRejection(cx);
  }
  cancelRejection(cx) {
    this.state.rejecting = null;
    this.state.notice = "";
    this.rejection.set_value("");
    cx.notify();
  }
  decideChange(cx, key, action) {
    const s = this.state;
    if (s.loading || s.pending || !s.online || !s.data || this.sync(cx)) return;
    const actions = changeActions(s);
    if (!actions || actions.key !== key) return;
    if (action === "start") {
      s.rejecting = key;
      this.rejection.set_value("");
      cx.notify();
    } else if (action === "approve" && actions.approve && !s.rejecting) {
      this.submit(cx, actions.approve);
    } else if (action === "reject" && s.rejecting === key) {
      const reason = this.rejection.value().trim();
      if (reason && reason.length <= 2048)
        this.submit(cx, { ...actions.reject, reason });
    }
  }
  openQuality(cx, { revision, taskType, evaluator }) {
    const s = this.state;
    if (s.pending || this.sync(cx)) return;
    const { page, review, proposal, comparison, benchmark, discovery } = s;
    s.qualityOrigin = {
      page,
      review,
      proposal,
      comparison,
      benchmark,
      discovery,
    };
    s.review = s.proposal = s.comparison = s.benchmark = null;
    s.page = "Quality";
    s.showFilters = false;
    this.cancelRejection(cx);
    const values = { revision, taskType, evaluator };
    for (const [key, f] of Object.entries(this.filters))
      f.set_value(values[key] || "");
    this.filterQuality(cx, "production");
  }
  navigate(cx, page, selected = null, revision = null) {
    const s = this.state;
    if (s.pending || this.sync(cx)) return;
    flushDraft(this, cx);
    if (this.factoryEdit) this.factoryEdit.after = null;
    s.modelPicker = null;
    const prior = s.selected || s.review?.comparison;
    if (page === "Projects") {
      if (!s.data || s.picker) return;
      this.search.set_value("");
      s.picker = { focus: true, previousNotice: s.notice };
      s.notice = "";
      this.refresh(cx);
      return;
    }
    if (s.picker) return;
    if (
      !s.data?.activeRevision &&
      page !== "Experiments" &&
      page !== "Setup" &&
      !(
        s.data?.revisions.length &&
        ["Blueprint", "YAML", "Revisions"].includes(page)
      )
    ) {
      page = "Setup";
      selected = revision = null;
    }
    s.editing = false;
    s.factoryReview = null;
    s.openYaml = page === "YAML";
    if (s.openYaml) page = "Blueprint";
    const overlay = page === "New run";
    if (overlay && !s.origin) {
      const {
        page,
        selected,
        revision,
        review,
        proposal,
        benchmark,
        comparison,
      } = s;
      s.origin = {
        page,
        selected,
        revision,
        review,
        proposal,
        benchmark,
        comparison,
      };
    }
    if (s.rejecting) this.cancelRejection(cx);
    if (!overlay) {
      s.origin = null;
      if (!selected || page !== "Quality") s.qualityOrigin = null;
    }
    if (!selected || page !== s.page) {
      s.review = s.proposal = s.benchmark = s.comparison = null;
      if (!overlay) this.rejection.set_value("");
    }
    s.source = null;
    if (page === "Blueprint") {
      s.stageIndex = 0;
    }
    s.preview = null;
    s.page = page;
    s.selected = selected;
    s.revision = revision;
    s.notice = "";
    if (page === "New run" && !this.draft) this.newDraft();
    this.refresh(cx, null, prior && !selected && !overlay ? prior : null);
  }
  switchProject(cx, entry) {
    const s = this.state;
    if (s.pending || this.sync(cx) || !entry.available || !s.online) return;
    if (s.loading || s.picker?.remote || !entry.root || !entry.projectId)
      return;
    if (
      s.picker &&
      !s.picker.data?.directory.projects.some(
        (p) =>
          p.available &&
          p.projectId === entry.projectId &&
          p.root === entry.root,
      )
    )
      return;
    const previous = {
      ...s.location,
      cwd: s.data.root,
      expected: s.data.projectId,
    };
    this.reset({ ...s.location, cwd: entry.root, expected: entry.projectId });
    this.state.previous = previous;
    this.refresh(cx);
    cx.notify();
  }
  openProject(cx) {
    const s = this.state,
      d = s.data;
    s.previous = null;
    this.factoryEdit = this.factoryDrafts.get(projectKey(d)) ?? null;
    const saved = this.visited.get(projectKey(d));
    const resume = resumeView(saved, d);
    if (resume) {
      Object.assign(s, resume);
      if (saved.filter) {
        this.filter = { ...saved.filter };
        for (const [key, input] of Object.entries(this.filters))
          input.set_value(this.filter[key] || "");
      }
      s.resume = saved;
      this.refresh(cx);
      return;
    }
    if (!d.activeRevision)
      this.navigate(cx, d.revisions.length ? "Blueprint" : "Setup");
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

      for (const field of [
        this.starter.name,
        this.starter.model,
        this.starter.attempts,
        this.starter.threshold,
      ])
        field.on("change", (_e, cx) => cx.notify());
    }
    s.setup = screen;
    s.scenario = 0;
    s.notice = "";
    if (s.page !== "Setup") this.navigate(cx, "Setup");
    else cx.notify();
  }
  createFactory(cx) {
    const f = this.starter;
    if (!f || this.sync(cx) || this.state.data?.activeRevision) return;
    const issue = starterIssue(f);
    if (issue) {
      this.state.notice = issue;
      cx.notify();
      return;
    }
    this.submit(cx, {
      command: "createFactory",
      name: f.name.value().trim(),
      model: f.model.value().trim(),
      maxAttempts: Number(f.attempts.value()),
      shadowThreshold: Number(f.threshold.value()),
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
  bindBlueprint(cx, revision) {
    const s = this.state;
    if (
      s.page !== "Blueprint" ||
      (s.editing &&
        (this.factoryEdit.saving ||
          this.factoryEdit.token ||
          unsaved(this.factoryEdit))) ||
      s.loading ||
      s.source ||
      s.data?.activeRevision ||
      !s.data?.graph?.ready ||
      s.data.graph.revision !== revision ||
      (s.revision && s.revision !== revision)
    )
      return;
    this.submit(cx, { command: "bind", revision });
  }
  editFactory(cx, file, index) {
    openEditor(this, cx, file, index);
  }
  factoryAction(cx, action, revision) {
    editorAction(this, cx, action, revision);
  }
  showYaml(cx) {
    const s = this.state,
      graph = s.data?.graph;
    if (s.pending || s.picker || this.sync(cx)) return;
    if (s.page !== "Blueprint")
      return this.navigate(cx, "YAML", null, s.revision);
    s.factoryReview = null;
    if (s.editing) {
      if (this.factoryEdit.visual) return this.editFactory(cx, "factory.yaml");
      cx.notify();
      return;
    }
    if (editableGraph(s)) return this.editFactory(cx);
    if (graph)
      this.inspectSource(
        cx,
        graph.revision,
        graph.sources.indexOf("factory.yaml"),
      );
  }
  inspectSource(cx, revision, index) {
    const s = this.state,
      graph = s.data?.graph;
    if (
      !(
        s.page === "Blueprint" ||
        (s.page === "Revisions" && s.revision === revision)
      ) ||
      s.pending ||
      !s.data ||
      !s.online ||
      this.sync(cx) ||
      !graph ||
      graph.revision !== revision ||
      (s.revision && s.revision !== revision) ||
      !graph.sources[index]
    )
      return;
    const target = { revision, path: graph.sources[index] };
    s.source = target;
    cx.notify();
    cx.spawn(async (cx) => {
      const current = () =>
        s === this.state &&
        s.source === target &&
        s.data.graph?.revision === revision;
      try {
        const file = await source(s.location.cwd, revision, index);
        if (!current()) return;
        if (
          s.data.projectId !== file.projectId ||
          file.revision !== revision ||
          file.path !== target.path
        )
          throw Error("Source changed. Reopen the file.");
        this.source.set_value(file.content);
        target.loaded = true;
      } catch (e) {
        if (!current()) return;
        target.error = e.message || "Could not read the pinned file.";
      }
      cx.notify();
    });
  }
  newDraft(adapter = this.state.data?.demo ? "demo" : "codex") {
    this.draft = {
      adapter,
      restricted: false,
      runId: newId(),
      scheduleName: InputState.new({ placeholder: "daily-check" }),
      time: InputState.new({ value: "09:00" }),
      zone: InputState.new({ value: "UTC" }),
      type: InputState.new({ value: "Bug fix" }),
      bugId: InputState.new({ placeholder: "Example PROJ-123" }),
      task: TextareaState.new({
        rows: 2,
        placeholder:
          "For example, prevent duplicate reminders when a save is retried.",
      }),
      acceptance: TextareaState.new({
        rows: 2,
        placeholder: "Which observable behavior proves the fix?",
      }),
      files: TextareaState.new({
        rows: 2,
        placeholder: "src/save.mjs, test/retry.test.mjs",
      }),
      seconds: InputState.new({ value: "90" }),
    };
    for (const field of Object.values(this.draft)) {
      if (typeof field.on === "function")
        field.on("change", (_e, cx) => {
          if (this.state.page === "New run") {
            this.state.notice = "";
            cx.notify();
          }
        });
    }
  }
  pickWrites(cx) {
    const s = this.state,
      draft = this.draft;
    if (!draft || automatic(draft) || s.pending || s.preview || this.sync(cx))
      return;
    cx.spawn(async (cx) => {
      try {
        const paths = await pickFiles({ multiple: true, prompt: "Add files" });
        if (
          !paths?.length ||
          s !== this.state ||
          draft !== this.draft ||
          s.page !== "New run" ||
          s.pending ||
          s.preview ||
          this.sync(cx)
        )
          return;
        const files = [
          ...new Set([
            ...fileList(draft.files.value()),
            ...pickedPaths(s.data.root, paths),
          ]),
        ];
        draft.files.set_value(files.join(", "));
        s.notice = "";
      } catch (e) {
        if (s === this.state)
          s.notice = e.message || "Could not open the file picker.";
      }
      cx.notify();
    });
  }
  submit(cx, action) {
    const s = this.state;
    if (
      s.picker &&
      (s.picker.remote || !["counts", "rebind"].includes(action.command))
    )
      return;
    if (this.sync(cx) || !s.online || s.pending || !s.data) return;
    s.notice = "";
    this.refresh(cx, {
      version: 1,
      requestId: newId(),
      projectId: s.data.projectId,
      ...action,
    });
  }
  reviewRun(cx) {
    const s = this.state;
    if (
      this.sync(cx) ||
      s.page !== "New run" ||
      s.picker ||
      s.pending ||
      !s.online ||
      !s.data ||
      !this.draft ||
      s.preview
    )
      return;
    const input = launchInput(this.draft, s.data);
    const suggest = automatic(this.draft);
    const issue = draftIssue(input, suggest);
    if (issue) {
      s.notice = issue;
      cx.notify();
      return;
    }
    s.checkingInput = input;
    this.submit(cx, {
      command: suggest ? "suggestFiles" : "preflight",
      ...input,
    });
  }
  launch(cx) {
    const s = this.state;
    if (
      this.sync(cx) ||
      s.page !== "New run" ||
      !s.preview ||
      s.pending ||
      !this.draft
    )
      return;
    const { input, files } = s.preview;
    if (
      JSON.stringify(input) !== JSON.stringify(launchInput(this.draft, s.data))
    ) {
      s.preview = null;
      s.notice = "The run changed. Review it again.";
      cx.notify();
      return;
    }
    const { daily, generation, ...start } = input;
    const task = { ...start.task, files };
    if (daily)
      return this.submit(cx, {
        command: "schedule",
        key: daily.key,
        operation: "add",
        revision: start.revision,
        generation,
        spec: {
          time: daily.time,
          zone: daily.zone,
          adapter: start.adapter,
          taskType: start.taskType,
          task,
        },
      });
    this.submit(cx, { command: "start", ...start, task });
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
  updateRun(r) {
    if (this.run.key !== reviewKey(r)) {
      this.run = runView(r);
      this.reason.set_value("");
      this.reasonKind = "other";
      this.state.expanded = null;
    }
    for (const [key, editor] of Object.entries(this.editors)) {
      const content =
        (key === "diff"
          ? r?.candidate?.diff
          : key === "file"
            ? this.run.files[this.run.file]?.raw
            : r?.[key]?.log) || "";
      if (editor.value() !== content) editor.set_value(content);
    }
  }
  dismissDecision(cx) {
    this.run.action = null;
    this.reason.set_value("");
    this.reasonKind = "other";
    this.state.notice = "";
    cx.notify();
  }
  beginDecision(cx, r, action) {
    if (!this.validDecision(cx, r, action) || this.run.action) return;
    this.run.action = action;
    this.state.notice = "";
    cx.notify();
    this.reason.focus();
  }
  validDecision(cx, r, action) {
    const s = this.state;
    return (
      !this.sync(cx) &&
      !s.pending &&
      s.online &&
      s.data &&
      s.selected === r.runId &&
      this.run.tab !== "history" &&
      this.run.key === reviewKey(r) &&
      this.run.key === reviewKey(s.data?.detail) &&
      canDecide(s.data.detail, action)
    );
  }
  decide(cx, r, action) {
    if (!this.validDecision(cx, r, action)) return;
    if (this.run.action ? this.run.action !== action : action !== "accept")
      return;
    const reason = this.run.action ? this.reason.value().trim() : "";
    if ((action !== "accept" && !reason) || reason.length > 8192) {
      this.state.notice = "Give a reason of 1–8,192 characters.";
      cx.notify();
      this.reason.focus();
      return;
    }
    this.submit(cx, {
      ...decision(r, action, reason),
      ...(action === "accept" ? {} : { reasonKind: this.reasonKind }),
    });
  }
  render(cx) {
    return renderPanel(this, cx);
  }
}
