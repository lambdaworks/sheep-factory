import {
  refreshHarnesses,
  closeHarnesses,
  harnessIssue,
} from "./views/harnesses.js";
import { eventExample } from "./check.js";
import { hasConflict, showingConflict } from "./views/factory-model.js";
import { automationSection } from "./views/automation-model.js";
import { factoryDestination, sectionOf } from "./views/factory-navigation.js";
import { bindCompletions } from "./views/autocomplete.js";
import { dismissMenu } from "./views/selector.js";
import { initModelSearch } from "./views/model-picker.js";
import { armed, armWindow, trackField } from "./views/shared.js";
import { decisionReady, runTabs, selectRunTab } from "./views/delivery.js";
import { conflictKey } from "./views/repository.js";
import { launchState } from "./views/intake.js";
import { showPane } from "./views/workflow.js";
import { flushDraft, unsaved } from "./views/draft-save.js";
import { View } from "gpui-kit";
import { InputState, TextareaState, EditorState } from "gpui-base";
import {
  appHome,
  checking,
  focused,
  spaces,
  panes,
  pickFolder,
  props,
  shared,
  setShared,
} from "herdr";
import {
  localSpaces,
  routeKey,
  reviewTarget,
  visibleKey,
} from "./space-model.js";
import {
  read,
  readProjects,
  send,
  source,
  catalog,
  artifact,
} from "./bridge.js";
import { darkTheme, previewKey } from "./views/artifacts.js";
import {
  buildStage,
  context,
  initial,
  newId,
  applySnapshot,
  readFailed,
  active,
  canGoBack,
  currentChange,
  executionRunner,
  placement,
  launchInput,
  draftIssue,
  startRunners,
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
  enterCached,
  reopenStale,
  editableGraph,
  openEditor,
  editorAction,
  editorReply,
} from "./views/factory-editor.js";
import { schedulePage, warmSchedules } from "./schedule-cache.js";
import {
  loadPage,
  pageKey,
  recall,
  remember,
  warmPages,
} from "./page-cache.js";
import { renderPanel } from "./ui.js";

function location() {
  return context(spaces(), focused(), panes());
}

export default class Factory extends View {
  init(_props, cx) {
    bindCompletions(cx);
    initModelSearch(this);
    this.rootFocus = cx.focus_handle();
    this.selectorFocus = cx.focus_handle();
    this.pickerFocus = cx.focus_handle();
    this.visited = new Map();
    this.factoryDrafts = new Map();
    this.source = EditorState.new({
      readonly: true,
      soft_wrap: true,
      font_size: 12,
    });
    this.space = props()?.factorySpace;
    this.reset(this.space ? this.tabLocation() : location());
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(500, (cx) => {
      if (this.sync(cx)) return;
      if (this.armed && Date.now() >= this.armed.until) {
        this.armed = null;
        cx.notify();
      }
      const s = this.state;
      if (s.removal) return;
      if (
        !s.pending &&
        !s.loading &&
        !s.polling &&
        !s.picker &&
        s.online &&
        !this.factoryEdit?.validating &&
        flushDraft(this, cx, null, false)
      )
        return;
      if (this.space && this.followSpace(cx)) return;
      if (
        s.location.cwd &&
        !s.pending &&
        !s.loading &&
        !s.polling &&
        Date.now() - this.lastRead > (s.data?.runs.some(active) ? 2200 : 12000)
      )
        this.refresh(cx, null, null, true);
      this.pollRunners(cx);
    });
  }
  tabLocation() {
    const { space, root, projectId } = this.space;
    return {
      key: JSON.stringify([space, root]),
      cwd: root,
      expected: projectId,
    };
  }
  visiblePane() {
    const space = spaces().find((s) => s.active && s.id === this.space.space);
    const tab = space?.tabs.find((t) => t.active);
    if (!tab) return;
    return panes().find((p) => p.tab === tab.id && p.mod === "sheep-factory")
      ?.pane;
  }
  publishProject(pane) {
    if (!pane) return;
    const projectId =
      this.state.data?.projectId ?? this.state.location.expected ?? null;
    const visible = shared(visibleKey);
    if (visible?.pane !== pane || visible.projectId !== projectId)
      setShared(visibleKey, { pane, projectId });
  }
  followSpace(cx) {
    const pane = this.visiblePane();
    if (!pane) return true;
    this.publishProject(pane);
    const request = shared(routeKey);
    const s = this.state;
    if (
      !request ||
      request.space !== this.space.space ||
      s.pending ||
      s.loading ||
      s.polling
    )
      return false;
    setShared(routeKey, null);
    if (request.expires < Date.now()) return false;
    const removingHere =
      request.remove &&
      s.data?.projectId === request.projectId &&
      s.data?.root === request.root;
    if (
      (s.editing && !removingHere) ||
      s.factoryReview ||
      s.page === "New run" ||
      s.picker ||
      this.run.action ||
      (this.run.questionRun &&
        (this.run.choice || this.reason.value().trim())) ||
      s.scheduleReview ||
      s.rejecting
    ) {
      s.notice = request.remove
        ? "Finish the current action, then choose Remove factory again."
        : "Finish the current action, then open the Inbox to review pending decisions.";
      cx.notify();
      return true;
    }
    if (removingHere) {
      this.reviewRemoval(cx);
      return true;
    }
    this.space = {
      space: request.space,
      root: request.root,
      projectId: request.projectId,
    };
    if (
      s.location.cwd !== request.root ||
      s.location.expected !== request.projectId
    ) {
      this.reset(this.tabLocation());
      this.state.spaceDecision = request.decision;
      this.state.reviewRemoval = request.remove;
      this.refresh(cx);
    } else {
      s.spaceDecision = request.decision;
      this.navigate(cx, "Work");
    }
    return true;
  }
  reset(current) {
    const old = this.state;
    if (this.factoryEdit?.automation?.panel)
      this.factoryEdit.automation.panel.test = null;
    if (old?.data) {
      const key = projectKey(old.data);
      this.visited.set(key, bookmark(old, this.run, this.filter));
      if (this.factoryEdit) this.factoryDrafts.set(key, this.factoryEdit);
      else this.factoryDrafts.delete(key);
    }
    this.factoryEdit = null;
    this.state = { ...initial(), location: current };
    if (this.space && !checking()) this.publishProject(this.visiblePane());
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
      placeholder: "Add details",
    });
    this.reason.set_auto_grow(2, 6);
    this.reason.on("change", (_event, cx) => cx.notify());
    this.reasonKind = "other";
    this.filters = Object.fromEntries(
      ["taskType", "revision", "evaluator", "from", "to"].map((k) => [
        k,
        InputState.new({ value: "" }),
      ]),
    );
    this.filter = { cohort: "production" };
    this.rejection = trackField(
      TextareaState.new({
        rows: 3,
        placeholder: "Why should this proposal stop?",
      }),
    );
    this.rejection.on("change", (_event, cx) => cx.notify());
    this.run = runView(null);
    this.previews = new Map();
    this.lastRead = 0;
  }
  sync(cx) {
    if (this.space) return false;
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
  refresh(cx, mutation = null, restore = null, background = false) {
    const s = this.state;
    if (!s.location.cwd || s.pending) return;
    const epoch = ++s.epoch;
    s.pending = !!mutation;
    const everything = s.reload;
    s.reload = false;
    if (mutation) {
      s.scheduleRead = null;
      s.writes = (s.writes ?? 0) + 1;
    }
    s.loading = !background;
    s.polling = background;
    const cwd = s.location.cwd;
    const cached = !mutation && !background && pageKey(s, this.filter);
    if (recall(s, cached) && cached.field === "graph")
      s.stageIndex = buildStage(s.data.graph);
    if (!background) cx.notify();
    cx.spawn(async (cx) => {
      const current = () => s === this.state && epoch === s.epoch;
      let opening, draft, light;
      try {
        if (mutation) {
          try {
            const result = await send(cwd, mutation);
            if (!current() || this.sync(cx)) return;
            if (mutation.command === "reviewRemoval") {
              s.removal.review = result;
              return;
            }
            if (mutation.command === "removeFactory") {
              this.afterRemoval(
                cx,
                result.deleted.length
                  ? "Factory disconnected and files deleted."
                  : "Factory disconnected. Repository files are unchanged.",
              );
              return;
            }
            if (editorReply(this, cx, mutation, result)) return;
            if (mutation.command === "copyEvent") {
              const panel = this.factoryEdit?.automation?.panel;
              if (panel)
                panel.copied = eventExample(mutation.event, mutation.filter);
              return;
            }
            if (mutation.command === "eventAccess")
              s.eventPage = { id: mutation.key };
            if (mutation.command === "previewDestination") {
              const owner = s.editing ? this.factoryEdit : this.starter;
              if (owner) owner.destination = result.directory;
              return;
            }
            if (mutation.command === "previewImport") {
              s.importPreview = {
                ...result,
                directory: mutation.directory,
                repositories: mutation.repositories,
                addition: mutation.addition,
              };
              return;
            }
            if (mutation.command === "linkMachine" && s.picker)
              s.picker.choice = null;
            if (mutation.command === "configureRunner" && s.picker) {
              for (const field of Object.values(s.picker.runnerForm))
                field.set_value("");
              s.picker.runnerMachine = null;
            }
            if (mutation.command === "remoteAction") {
              if (mutation.action === "detail") {
                s.remoteDetail = {
                  ...s.remoteDetail,
                  run: result,
                  stale: false,
                };
              } else {
                s.remoteDetail = null;
                this.rejection.set_value("");
              }
              s.remoteRetry = null;
            }
            if (mutation.command === "remoteRefresh") {
              this.updateRunnerStatus(s, result);
            }
            if (mutation.command === "remoteAbandonQueued") {
              s.confirmAbandon = null;
              s.remoteQueueResult = (s.remoteQueueResult ?? []).map((item) =>
                item.requestId === result.requestId ? result : item,
              );
            }
            if (mutation.command === "remoteStart") {
              s.page = "Work";
              s.selected = null;
              s.preview = null;
              s.origin = null;
              s.remoteQueueResult = [result];
              this.draft = null;
            }
            if (mutation.command === "preflight") {
              const input = launchInput(this.draft, s.data);
              if (result.projectId !== s.data.projectId)
                throw Error("Project changed. Review the current checkout.");
              if (
                JSON.stringify(input) === JSON.stringify(s.checkingInput) &&
                result.revision === input.revision &&
                result.base === input.base &&
                result.generation === input.generation &&
                ((input.target && result.entry) ||
                  (input.daily &&
                    Array.isArray(result.next) &&
                    result.next.length))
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
              if (result.kind === "approve") {
                if (s.page === "Work") s.page = "Improve";
              } else {
                s.proposal = s.comparison = s.benchmark = null;
              }
              this.rejection.set_value("");
            } else if (result.proposal) {
              s.investigation = null;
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
            if (mutation.command === "schedule") {
              s.scheduleReview = null;
              if (mutation.operation === "convert") {
                this.factoryEdit = null;
                s.page = "Blueprint";
                s.factorySection = "Automations";
                s.editing = false;
                s.fullSource = false;
              }
            }
            if (mutation.command === "answer") {
              this.reason.set_value("");
              this.run.choice = null;
            }
            if (result.runId && !mutation.command.startsWith("remote")) {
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
              opening = {
                page: "Blueprint",
                revision: result.revision,
                stageIndex: 0,
                editing: false,
                setup: null,
                lastImport:
                  mutation.command === "import" && !s.data?.activeRevision
                    ? s.importPreview
                    : null,
                importPreview: null,
              };
            } else if (!s.picker) {
              s.revision = null;
              if (
                mutation.command === "bind" ||
                (mutation.command === "activateFactory" && !mutation.base)
              ) {
                s.setup = null;
                s.page = "Work";
                s.editing = false;
                s.factoryReview = null;
                this.factoryEdit = null;
                s.justBound = true;
              }
            }
            if (!s.picker) s.source = null;
            s.notice = "";
          } catch (e) {
            if (!current()) return;
            if (s.removal) {
              s.removal.error = e.message;
              return;
            }
            if (
              mutation.command.startsWith("remote") ||
              (mutation.command === "configureRunner" &&
                e.code === "unavailable")
            ) {
              s.notice = e.message;
              if (s.remoteDetail) s.remoteDetail.stale = true;
            } else {
              if (!e.code || e.code === "unavailable") throw e;
              if (mutation.command === "activateFactory")
                s.factoryReview = null;
              if (!s.picker && s.page === "New run") s.preview = null;
              s.notice = e.message;
            }
          }
        }
        const next = opening ? { ...s, ...opening } : s;
        const page = pageKey(next, this.filter);
        if (!s.picker && !mutation && !background && !everything) {
          light = await loadPage(s, page, this.filter);
          if (!current() || this.sync(cx)) return;
        }
        const data = light
          ? light
          : s.picker
            ? await readProjects(
                cwd,
                s.picker.machines
                  ? []
                  : localSpaces(spaces(), panes(), focused()),
              )
            : s.page === "Schedules" && !s.selected && s.data
              ? await schedulePage(s)
              : await read(
                  cwd,
                  s.selected,
                  next.revision,
                  next.page === "Quality" && !s.selected ? this.filter : null,
                  s.selected ? null : s.review ? "Improve" : next.page,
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
          if (s.picker.machines && !s.picker.data) {
            const candidate = data.directory?.destinations?.find(
              (d) => !d.linked,
            );
            if (candidate) s.picker.choice = destinationKey(candidate);
          }
          s.picker.data = data;
          s.online = true;
          s.error = "";
          if (s.picker.focus) {
            s.picker.focus = false;
            this.search.focus();
          }
          return;
        }
        if (opening) {
          if (s.page === "Setup" && editableGraph({ ...next, data })) {
            draft = await send(cwd, {
              command: "openFactoryDraft",
              version: 1,
              requestId: newId(),
              projectId: data.projectId,
              source: opening.revision,
            });
            if (!current() || this.sync(cx)) return;
            if (draft.projectId !== data.projectId)
              throw Error("The factory checkout changed.");
          }
          Object.assign(s, opening);
          this.factoryEdit = null;
          this.starter = null;
        }
        if (s.data?.activeRevision && !data.activeRevision) {
          this.afterRemoval(cx, "Factory disconnected on this Mac.");
          return;
        }
        const firstRead = !s.data;
        applySnapshot(s, data);
        if (this.space && firstRead) this.publishProject(this.visiblePane());
        remember(s, page, data);
        if (data.schedules) s.schedules = data.schedules;
        else warmSchedules(s, cx);
        warmPages(this, cx);
        if (
          ["Setup", "Blueprint", "Revisions", "New run"].includes(s.page) &&
          (!s.harnesses ||
            firstRead ||
            (s.page === "New run" && !s.harnessDialog))
        )
          refreshHarnesses(this, cx);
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
          (hasConflict(this) ||
            data.generation !== s.factoryReview.generation ||
            data.activeRevision !== s.factoryReview.base)
        ) {
          s.factoryReview = null;
          s.notice = hasConflict(this)
            ? ""
            : "The active factory changed. Review the new diff.";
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
        this.loadPreviews(cx);
        s.error = "";
        if (s.resume) {
          if (s.page === "Blueprint" && s.resume.graph === data.graph?.revision)
            s.stageIndex = s.resume.stageIndex;
          if (s.selected && s.resume.runKey === this.run.key)
            this.run.tab = s.resume.tab;
          s.resume = null;
        }
        if (s.reviewRemoval) {
          s.reviewRemoval = false;
          if (data.activeRevision) {
            this.reviewRemoval(cx);
            return;
          }
        }
        if (s.spaceDecision && !s.selected && !s.review) {
          const target = reviewTarget(data, s.spaceDecision);
          s.spaceDecision = null;
          if (target?.runId) this.navigate(cx, "Runs", target.runId);
          else if (target) this.openChange(cx, target);
          else
            s.notice =
              "This decision is no longer available. Check the Inbox for current work.";
        } else if (firstRead) {
          this.openProject(cx);
          if (s.removalNotice) s.notice = s.removalNotice;
        } else if (s.page === "Setup" && data.activeRevision) {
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
        readFailed(s, e.message);
      } finally {
        if (current()) {
          s.pending = false;
          s.checkingInput = null;
          s.loading = false;
          s.polling = false;
          if (!light) this.lastRead = Date.now();
          if (
            opening &&
            mutation?.command === "import" &&
            s.data?.activeRevision &&
            mutation.revision &&
            !s.notice &&
            s.online
          ) {
            this.factoryAction(cx, "revision", opening.revision);
          } else if (
            s.online &&
            !s.notice &&
            (!mutation ||
              (mutation.command === "schedule" &&
                mutation.operation === "convert") ||
              [
                "discardFactoryDraft",
                "bind",
                "import",
                "createFactory",
              ].includes(mutation.command))
          ) {
            reopenStale(this);
            enterFactory(this, cx, draft);
          }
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
  reload(cx) {
    this.state.reload = true;
    this.refresh(cx);
  }
  reviewRemoval(cx) {
    const s = this.state;
    if (
      this.sync(cx) ||
      !s.data?.activeRevision ||
      !s.online ||
      s.pending ||
      s.picker ||
      s.removal
    )
      return;
    const d = this.factoryEdit;
    const busy = d && (d.saving || d.validating || unsaved(d));
    s.removal = {
      mode: "disconnect",
      error: busy
        ? "Save or discard your factory draft before removing this factory."
        : "",
    };
    this.rootFocus.focus();
    if (busy) cx.notify();
    else this.submit(cx, { command: "reviewRemoval" });
  }
  cancelRemoval(cx) {
    if (this.state.pending) return;
    this.state.removal = null;
    this.rootFocus.focus();
    cx.notify();
  }
  afterRemoval(cx, message) {
    const s = this.state;
    const key = projectKey(s.data);
    this.reset(s.location);
    this.visited.delete(key);
    this.factoryDrafts.delete(key);
    this.state.removalNotice = message;
    this.refresh(cx);
  }
  keyboard(cx, key) {
    const s = this.state;
    if (s.harnessDialog) {
      if (key === "escape") {
        closeHarnesses(this, cx);
        cx.stop_propagation();
      }
      return;
    }
    if (s.removal) {
      if (key === "escape") this.cancelRemoval(cx);
      if (key !== "tab" && key !== "shift-tab") cx.stop_propagation();
      return;
    }
    if (this.armed && key !== "cmd-enter") {
      this.armed = null;
      cx.notify();
      if (key === "escape") return cx.stop_propagation();
    }
    if (
      conflictKey(this, cx, key) ||
      this.reviewKeyboard(cx, key) ||
      this.launchKeyboard(cx, key)
    )
      return cx.stop_propagation();
    if (key === "escape" && s.modelPicker) {
      cx.stop_propagation();
      s.modelPicker = null;
      return cx.notify();
    }
    if (
      key === "escape" &&
      (s.menu ||
        (!s.picker &&
          (s.drawer ||
            (!s.factoryReview && s.fullSource && s.data?.activeRevision))))
    ) {
      cx.stop_propagation();
      if (s.menu) return dismissMenu(this, cx);
      if (s.drawer) s.drawer = false;
      else {
        return factoryDestination(this, cx, sectionOf(this));
      }
      return cx.notify();
    }
    if (
      s.editing &&
      !s.factoryReview &&
      this.factoryEdit?.visual?.pane === "delete"
    ) {
      cx.stop_propagation();
      if (key === "escape" && !s.pending) showPane(this, cx, "worker");
      return;
    }
    if (
      key === "escape" &&
      s.editing &&
      !s.picker &&
      !s.factoryReview &&
      automationSection(this) &&
      this.factoryEdit.automation?.panel
    ) {
      cx.stop_propagation();
      const panel = this.factoryEdit.automation.panel;
      if (panel.test?.payload) panel.test.payload = null;
      else if (panel.test) panel.test = null;
      else this.factoryEdit.automation.panel = null;
      return cx.notify();
    }
    if (key === "cmd-/") {
      s.keys = !s.keys;
      cx.stop_propagation();
      return cx.notify();
    }
    const pages = {
      "cmd-alt-1": "Work",
      "cmd-alt-2": "Blueprint",
      "cmd-alt-3": "Improve",
    };
    const visual = this.factoryEdit?.visual;
    if (
      key === "escape" &&
      s.editing &&
      !s.factoryReview &&
      !s.picker &&
      !s.pending &&
      visual &&
      !s.modelPicker &&
      (visual.preview || visual.menu || visual.pane)
    ) {
      cx.stop_propagation();
      if (visual.menu) {
        visual.menu = false;
        return cx.notify();
      }
      if (visual.preview?.kind === "newWorker" || visual.pane === "delete")
        return showPane(
          this,
          cx,
          visual.preview?.replacing ? "delete" : "worker",
        );
      return showPane(
        this,
        cx,
        visual.pane === "shared" || visual.preview?.kind === "override"
          ? "skills"
          : null,
      );
    }
    if (key === "cmd-s" && s.editing && !s.factoryReview && !s.picker) {
      cx.stop_propagation();
      return this.factoryAction(cx, s.data.activeRevision ? "review" : "save");
    }
    if (key === "cmd-r") {
      cx.stop_propagation();
      if (!this.sync(cx)) this.reload(cx);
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
  reviewKeyboard(cx, key) {
    const s = this.state,
      r = s.data?.detail;
    if (!s.selected || !r || s.picker || s.pending) return false;
    if (this.run.action) return this.formKeyboard(cx, r, key);
    if (/^cmd-[1-9]$/.test(key)) {
      const option = runTabs(this, r)[Number(key.slice(4)) - 1];
      if (option) selectRunTab(this, cx, option[0]);
      return !!option;
    }
    const action = {
      "cmd-e": "rework",
      "cmd-backspace": "discard",
      "cmd-enter": "accept",
    }[key];
    if (
      !action ||
      (action !== "discard" && r.state !== "await_owner") ||
      !this.validDecision(cx, r, action)
    )
      return false;
    if (action !== "accept") this.beginDecision(cx, r, action);
    else
      this.confirmKey(cx, "accept:" + reviewKey(r), () =>
        this.decide(cx, r, "accept"),
      );
    return true;
  }
  formKeyboard(cx, r, key) {
    const action = this.run.action;
    if (key !== "cmd-enter" || !decisionReady(this, r)) return false;
    if (action === "accept")
      this.confirmKey(cx, "accept:" + reviewKey(r), () =>
        this.decide(cx, r, action),
      );
    else this.decide(cx, r, action);
    return true;
  }
  launchKeyboard(cx, key) {
    const s = this.state;
    if (
      key !== "cmd-enter" ||
      s.page !== "New run" ||
      s.picker ||
      !s.data ||
      !this.draft ||
      launchState(this).blocked
    )
      return false;
    this.confirmKey(cx, "launch", () => this.launch(cx));
    return true;
  }
  confirmKey(cx, id, act) {
    if (armed(this, id)) {
      this.armed = null;
      act();
    } else this.armed = { id, until: Date.now() + armWindow };
    cx.notify();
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
    if (s.drawer) {
      s.drawer = false;
      cx.notify();
      return;
    }
    if (s.remoteDetail) {
      s.remoteDetail = null;
      this.rejection.set_value("");
      cx.notify();
    } else if (!s.data && s.previous) {
      this.reset(s.previous);
      this.refresh(cx);
    } else if (s.picker?.compatibility) {
      s.picker.compatibility = null;
      cx.notify();
    } else if (s.picker?.remote) {
      s.picker.remote = null;
      if (!s.picker.machines) this.search.focus();
      cx.notify();
    } else if (s.picker) {
      s.menu = null;
      s.notice = s.picker.previousNotice;
      s.picker = null;
      this.pickerFocus.focus();
      this.refresh(cx);
    } else if (s.eventPage) {
      s.eventPage = s.eventPage.review ? { id: s.eventPage.id } : null;
      cx.notify();
    } else if (s.factoryReview) {
      s.factoryReview = null;
      cx.notify();
    } else if (showingConflict(this)) {
      this.factoryEdit.keepLocal = true;
      cx.notify();
    } else if (s.editing) {
      if (s.modelPicker) s.modelPicker = null;
      else if (
        this.factoryEdit.visual?.preview ||
        this.factoryEdit.visual?.menu ||
        this.factoryEdit.visual?.pane
      )
        return showPane(this, cx, null);
      else if (this.factoryEdit.confirm) this.factoryEdit.confirm = false;
      else if (automationSection(this)) {
        if (this.factoryEdit.automation?.path)
          return factoryDestination(this, cx, "Automations");
        return this.navigate(cx, "Work");
      } else if (!this.factoryEdit.visual)
        return this.editFactory(cx, null, s.stageIndex ?? 0);
      else if (!s.data.activeRevision) return showPane(this, cx, "basics");
      else return this.navigate(cx, "Work");
      cx.notify();
    } else if (s.source) {
      s.source = null;
      cx.notify();
    } else if (["Blueprint", "Revisions"].includes(s.page) && s.revision) {
      this.navigate(cx, "Revisions");
    } else if (s.selected && this.run.artifact) {
      this.run.artifact = null;
      cx.notify();
    } else if (s.selected && this.run.action && this.run.reading) {
      this.run.reading = false;
      cx.notify();
      this.reason.focus();
    } else if (s.selected && this.run.action) {
      this.dismissDecision(cx);
    } else if (s.rejecting) {
      this.cancelRejection(cx);
    } else if (s.metric && !s.selected) {
      s.metric = null;
      cx.notify();
    } else if (s.investigation && !s.selected) {
      s.investigation = s.discovery = null;
      cx.notify();
    } else if (s.page === "Quality" && s.qualityOrigin && !s.selected) {
      Object.assign(s, s.qualityOrigin);
      s.qualityOrigin = null;
      s.notice = "";
      this.refresh(cx);
    } else if (s.page === "New run" && s.preview) {
      s.preview = null;
      s.notice = "";
      cx.notify();
    } else if (s.page === "Setup" && s.setup && !s.selected) {
      this.setup(cx, null);
    } else if (s.selected) {
      s.drawer = false;
      s.menu = null;
      s.workerIntent = null;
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
      this.factoryAction(cx, "decision", actions.approve);
    } else if (action === "reject" && s.rejecting === key) {
      const reason = this.rejection.value().trim();
      if (reason && reason.length <= 2048)
        this.submit(cx, { ...actions.reject, reason });
    }
  }
  openQuality(cx, { revision, taskType, evaluator }) {
    const s = this.state;
    if (s.pending || this.sync(cx)) return;
    const {
      page,
      review,
      proposal,
      comparison,
      benchmark,
      discovery,
      investigation,
    } = s;
    s.qualityOrigin = {
      page,
      review,
      proposal,
      comparison,
      benchmark,
      discovery,
      investigation,
    };
    s.investigation = null;
    s.review = s.proposal = s.comparison = s.benchmark = null;
    s.page = "Quality";
    s.showFilters = false;
    this.cancelRejection(cx);
    const values = { revision, taskType, evaluator };
    for (const [key, f] of Object.entries(this.filters))
      f.set_value(values[key] || "");
    this.filterQuality(cx, "production");
  }
  navigate(
    cx,
    page,
    selected = null,
    revision = null,
    { section = null, eventPath = null } = {},
  ) {
    const s = this.state;
    if (s.pending || this.sync(cx)) return;
    s.remoteDetail = null;
    s.scheduleReview = null;
    s.eventPage = null;
    s.eventPath = null;
    if (this.factoryEdit?.automation?.panel)
      this.factoryEdit.automation.panel.test = null;
    flushDraft(this, cx);
    if (this.factoryEdit) this.factoryEdit.after = null;
    s.modelPicker = null;
    s.drawer = false;
    s.menu = null;
    s.workerIntent = null;
    const prior = s.selected || s.review?.comparison;
    if (page === "Projects" || page === "Machines") {
      if (!s.data || s.picker) return;
      this.search.set_value("");
      const machines = page === "Machines";
      s.picker = { machines, focus: !machines, previousNotice: s.notice };
      if (machines)
        s.picker.runnerForm = {
          name: InputState.new({ placeholder: "build-mac" }),
          bridge: InputState.new({ placeholder: "build-mac-factory" }),
          checkout: InputState.new({ placeholder: "/Users/runner/project" }),
          destinationProject: InputState.new({
            placeholder: "Project ID from remote grant",
          }),
          identity: InputState.new({
            placeholder: "Identity from remote grant",
          }),
        };
      if (machines) this.rootFocus.focus();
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
    s.fullSource = false;
    s.factorySection = section;
    s.eventPath = eventPath;
    s.importSettings = false;
    s.importPreview = null;
    s.editing = false;
    s.justBound = false;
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
      s.investigation = s.metric = null;
      s.review = s.proposal = s.benchmark = s.comparison = null;
      if (!overlay) this.rejection.set_value("");
    }
    s.source = null;
    if (page === "Blueprint") {
      s.stageIndex = buildStage(s.data?.graph);
    }
    s.preview = null;
    s.page = page;
    if (page === "Setup" && s.data && !this.starter) this.setup(cx, null);
    s.selected = selected;
    s.revision = revision;
    s.notice = "";
    if (page === "New run" && !this.draft) this.newDraft();
    const restore = prior && !selected && !overlay ? prior : null;
    this.refresh(
      cx,
      null,
      restore,
      page === "Blueprint" && enterCached(this, cx),
    );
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
    if (s.picker && entry.projectId === s.data.projectId) {
      if (!s.data.activeRevision && !["Setup", "Blueprint"].includes(s.page)) {
        s.picker = null;
        this.navigate(cx, s.data.revisions.length ? "Blueprint" : "Setup");
      } else this.back(cx);
      return;
    }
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
    if (!this.starter) {
      const name = s.data.root.split("/").pop();
      this.starter = {
        name: InputState.new({ value: name }),
        model: InputState.new({ value: "gpt-6.2-sol" }),
        reasoning: InputState.new({ value: "medium" }),
        attempts: InputState.new({ value: "3" }),
        threshold: InputState.new({ value: "8.8" }),
      };

      for (const field of [
        this.starter.name,
        this.starter.model,
        this.starter.attempts,
        this.starter.threshold,
      ])
        trackField(field).on("change", (_e, cx) => cx.notify());
    }
    s.setup = screen;
    s.importPreview = null;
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
      destination: f.destination ?? this.state.data.root + "/.factory",
      name: f.name.value().trim(),
      model: f.model.value().trim(),
      reasoning: f.reasoning.value(),
      maxAttempts: Number(f.attempts.value()),
      shadowThreshold: Number(f.threshold.value()),
    });
  }
  backToImport(cx) {
    const s = this.state;
    if (s.pending || !s.lastImport || this.sync(cx)) return;
    this.setup(cx, "import");
    s.importPreview = s.lastImport;
    cx.notify();
  }
  chooseSharedSource(cx, identity) {
    const s = this.state,
      preview = s.importPreview,
      page = s.page;
    if (!s.online || s.pending || !preview || this.sync(cx)) return;
    cx.spawn(async (cx) => {
      try {
        const folder = await pickFolder({
          prompt: "Choose a local Git checkout or mirror for " + identity,
        });
        if (
          folder &&
          s === this.state &&
          s.page === page &&
          !s.pending &&
          s.importPreview === preview &&
          !s.picker
        )
          this.submit(cx, {
            command: "previewImport",
            directory: preview.directory,
            repositories: { ...preview.repositories, [identity]: folder },
            ...(preview.addition ? { addition: preview.addition } : {}),
          });
      } catch {
        if (s === this.state) {
          s.notice = "Could not select the Git source.";
          cx.notify();
        }
      }
    });
  }
  chooseFactory(cx, destination = false) {
    const s = this.state;
    if (!s.online || s.pending || this.sync(cx)) return;
    const page = s.page;
    const owner = s.editing ? this.factoryEdit : this.starter;
    cx.spawn(async (cx) => {
      try {
        const directory = await pickFolder({
          prompt: destination
            ? "Choose an empty folder inside this project"
            : "Choose the directory containing factory.yaml",
        });
        if (
          directory &&
          s === this.state &&
          s.page === page &&
          !s.picker &&
          !s.pending
        ) {
          if (destination) {
            if (
              owner &&
              owner === (s.editing ? this.factoryEdit : this.starter) &&
              !s.factoryReview
            )
              this.submit(cx, { command: "previewDestination", directory });
            return;
          }
          if (page === "Setup") {
            this.setup(cx, "import");
            if (s !== this.state || s.setup !== "import") return;
          }
          this.submit(cx, {
            command: page === "Setup" ? "previewImport" : "import",
            directory,
          });
        }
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
    if (s.factoryReview?.destination && revision === s.factoryReview.candidate)
      return this.factoryAction(cx, "activate");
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
  validate(cx, action) {
    const s = this.state,
      d = this.factoryEdit;
    if (
      !d ||
      d.validating ||
      this.sync(cx) ||
      !s.online ||
      s.pending ||
      !s.data
    )
      return;
    const { next, fromPreview, ...input } = action;
    const request = {
      version: 1,
      requestId: newId(),
      projectId: s.data.projectId,
      ...input,
    };
    const cwd = s.location.cwd;
    const live = () => s === this.state && d === this.factoryEdit && s.editing;
    d.validating = true;
    s.notice = "";
    cx.spawn(async (cx) => {
      try {
        const result = await send(cwd, request);
        if (!live() || this.sync(cx)) return;
        editorReply(this, cx, { ...request, next, fromPreview }, result);
      } catch (e) {
        if (!live()) return;
        if (!e.code || e.code === "unavailable") {
          s.online = false;
          s.error = e.message || "Factory bridge unavailable.";
        } else s.notice = e.message;
      } finally {
        d.validating = false;
        const reopen = d.reopen;
        d.reopen = null;
        if (reopen && s === this.state && d === this.factoryEdit && !s.editing)
          openEditor(this, cx, ...reopen);
        else if (live()) {
          cx.notify();
          if (s.nextEditorAction && !s.pending) {
            const after = s.nextEditorAction;
            s.nextEditorAction = null;
            this.factoryAction(cx, after);
          }
        }
      }
    });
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
  openSchedule(cx) {
    this.navigate(cx, "New run");
    if (this.state.page === "New run" && this.draft) {
      this.draft.daily = true;
      cx.notify();
    }
  }
  runAgain(cx, r) {
    if (this.sync(cx)) return;
    const task =
      r.task ??
      (typeof r.taskJson === "string" ? JSON.parse(r.taskJson) : null);
    if (!task) return;
    if (this.draft) {
      this.navigate(cx, "New run");
      this.state.notice =
        "A New run draft is already open. Start or clear it before copying another run.";
      cx.notify();
      return;
    }
    this.navigate(cx, "New run");
    if (this.state.page !== "New run") return;
    this.newDraft(r.adapter);
    this.draft.copiedFrom = {
      runId: r.runId,
      title: task.task.split("\n")[0],
      discarded: r.state === "discarded",
      reason: r.reason,
    };
    this.fillDraft(r.taskType, task);
    cx.notify();
  }
  fillDraft(type, task) {
    for (const [key, value] of Object.entries({
      type,
      task: task.task,
      acceptance: task.acceptance,
      seconds: task.seconds,
      bugId: task.bugId,
    }))
      this.draft[key].set_value(String(value ?? ""));
  }
  replacement(cx, r) {
    if (this.draft || this.sync(cx)) return;
    this.navigate(cx, "New run");
    if (this.state.page !== "New run") return;
    this.newDraft(r.adapter);
    this.draft.replaces = r.runId;
    this.fillDraft(r.taskType, r.task);
    cx.notify();
  }
  newDraft(adapter = this.state.data?.demo ? "demo" : "codex") {
    this.draft = {
      adapter: adapter === "demo" ? "demo" : "codex",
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
      seconds: InputState.new({ value: "600" }),
    };
    for (const input of [this.draft.task, this.draft.acceptance])
      input.set_auto_grow(2, 8);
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
  submit(cx, action) {
    const s = this.state;
    if (
      s.remotePoll &&
      ["remoteRefresh", "remoteStart"].includes(action.command)
    )
      return;
    if (
      s.picker &&
      (s.picker.remote ||
        (s.picker.machines
          ? !["linkMachine", "configureRunner", "remoteRefresh"].includes(
              action.command,
            )
          : action.command !== "rebind"))
    )
      return;
    if (
      this.sync(cx) ||
      !s.online ||
      s.pending ||
      !s.data ||
      this.factoryEdit?.validating
    )
      return;
    s.notice = "";
    this.refresh(cx, {
      version: 1,
      requestId: action.command === "remoteStart" ? action.runId : newId(),
      projectId: s.data.projectId,
      ...action,
    });
  }
  remoteRun(cx, entry, runId) {
    const s = this.state;
    if (this.sync(cx) || s.pending || !s.online) return;
    s.remoteDetail = { entry, runId };
    this.rejection.set_value("");
    this.remoteAction(cx, "detail", { runId });
  }
  updateRunnerStatus(s, result) {
    const unchecked = new Set(result.unchecked ?? []);
    s.remoteOffline = [
      ...result.offline,
      ...(s.remoteOffline ?? []).filter((name) => unchecked.has(name)),
    ];
    s.remoteQueueResult = result.queue;
  }
  pollRunners(cx) {
    const s = this.state;
    if (
      s.page !== "Work" ||
      s.picker ||
      s.remoteDetail ||
      s.pending ||
      !s.online ||
      s.remotePoll ||
      Date.now() - (s.remoteChecked ?? 0) < 15000 ||
      !s.data?.remoteRunners?.some((runner) =>
        runner.snapshot.capabilities.includes("start"),
      )
    )
      return;
    s.remoteChecked = Date.now();
    s.remotePoll = true;
    cx.notify();
    const cwd = s.location.cwd;
    cx.spawn(async (cx) => {
      try {
        const result = await send(cwd, {
          version: 1,
          command: "remoteRefresh",
          projectId: s.data.projectId,
          requestId: newId(),
        });
        if (this.state !== s) return;
        this.updateRunnerStatus(s, result);
      } catch {
      } finally {
        s.remotePoll = false;
        if (this.state === s) cx.notify();
      }
    });
  }
  remoteAction(cx, action, data) {
    const s = this.state;
    if (this.sync(cx) || !s.remoteDetail || s.pending || !s.online) return;
    const { entry } = s.remoteDetail;
    const request = {
      command: "remoteAction",
      version: 1,
      projectId: s.data.projectId,
      name: entry.name,
      destinationProject: entry.projectId,
      identity: entry.snapshot.identity,
      action,
      data,
    };
    const key = JSON.stringify(request);
    const requestId =
      s.remoteRetry?.key === key ? s.remoteRetry.requestId : newId();
    s.remoteRetry = { key, requestId };
    s.notice = "";
    this.refresh(cx, { ...request, requestId });
  }
  launch(cx) {
    const s = this.state;
    if (
      this.sync(cx) ||
      s.page !== "New run" ||
      s.picker ||
      s.pending ||
      !s.online ||
      !s.data ||
      !this.draft
    )
      return;
    const input = launchInput(this.draft, s.data);
    const runner = executionRunner(this.draft.runner, startRunners(s.data));
    if (!input.daily && runner !== this.draft.runner) {
      s.notice =
        "The selected runner is unavailable. Choose an available runner or This Mac.";
      cx.notify();
      return;
    }
    if (!input.daily && runner !== undefined && s.remotePoll) return;
    const committed = s.data.committed;
    if (
      !input.daily &&
      (committed?.status === "review" || committed?.status === "invalid")
    ) {
      s.notice =
        committed.status === "review"
          ? "Review the committed factory change first."
          : "Fix the committed factory first.";
      cx.notify();
      return;
    }
    const blocked = placement(s.data, this.draft).issue;
    if (blocked) {
      s.notice = blocked;
      cx.notify();
      return;
    }
    const issue =
      !input.daily &&
      runner === undefined &&
      input.adapter === "codex" &&
      harnessIssue(this)
        ? harnessIssue(this)
        : !input.daily && runner === undefined && s.data.runs.some(active)
          ? "Project busy"
          : draftIssue(input);
    if (issue) {
      s.notice = issue;
      cx.notify();
      return;
    }
    const { daily, generation, ...start } = input;
    if (
      !daily &&
      input.target &&
      s.preview &&
      JSON.stringify(input) !== JSON.stringify(s.preview.input)
    ) {
      s.preview = null;
      s.notice = "The target or task changed. Review it again.";
      cx.notify();
      return;
    }
    if (!daily && (!input.target || s.preview?.entry))
      return this.submit(
        cx,
        runner === undefined
          ? {
              command: "start",
              ...start,
              ...(this.draft.replaces ? { replaces: this.draft.replaces } : {}),
              ...(this.draft.draftFactory
                ? { draft: s.data.draftGraph?.revision ?? true }
                : {}),
            }
          : { command: "remoteStart", choice: runner, ...start },
      );
    if (!s.preview) {
      s.checkingInput = input;
      return this.submit(cx, { command: "preflight", ...input });
    }
    if (!daily || JSON.stringify(input) !== JSON.stringify(s.preview.input)) {
      s.preview = null;
      s.notice = "The schedule changed. Review it again.";
      cx.notify();
      return;
    }
    this.submit(cx, {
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
        task: start.task,
      },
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
  loadPreviews(cx) {
    const s = this.state,
      previews = this.previews,
      dark = darkTheme();
    if (this.previewing) return;
    const next = () => {
      const r = s === this.state && s.data?.detail;
      if (!r) return;
      const image = this.run.files[this.run.file]?.preview;
      const missing = (entry) => !previews.has(previewKey(r, entry, dark));
      const item = image && missing(image) ? image : r.artifacts?.find(missing);
      return item && { r, item };
    };
    if (!next()) return;
    this.previewing = true;
    cx.spawn(async (cx) => {
      try {
        for (let work = next(); work; work = next()) {
          const { r, item } = work;
          const key = previewKey(r, item, dark);
          previews.set(key, { loading: true });
          try {
            const result = await artifact(s.location.cwd, {
              runId: r.runId,
              id: item.id,
              dark,
              home: appHome(),
            });
            if (result.projectId !== s.data?.projectId) return;
            previews.set(key, result);
          } catch (e) {
            previews.set(key, {
              reason: e.message || "The preview is unavailable.",
            });
          }
          cx.notify();
        }
      } finally {
        this.previewing = false;
      }
    });
  }
  saveArtifact(cx, r, item) {
    const s = this.state,
      view = this.run;
    if (view.saving) return;
    view.saving = true;
    view.saved = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const target = await pickFolder({ prompt: "Save here" });
        if (!target) return;
        const { saved } = await artifact(s.location.cwd, {
          runId: r.runId,
          id: item.id,
          dark: darkTheme(),
          target,
        });
        view.saved = "Saved as " + saved + ".";
      } catch (e) {
        view.saved = e.message || "Could not save a copy.";
      } finally {
        view.saving = false;
        cx.notify();
      }
    });
  }
  updateRun(r) {
    if (this.run.key !== reviewKey(r)) {
      const stale =
        r?.pendingGate &&
        this.run.questionRun === r.runId &&
        [this.run.choice, this.reason.value().trim()]
          .filter(Boolean)
          .join("\n");
      this.run = runView(r);
      if (stale) this.run.stale = stale;
      this.reason.set_value("");
      this.reasonKind = "other";
      this.state.expanded = null;
      const first = r?.quality?.gates[0];
      if (this.state.page === "Quality" && first?.action) {
        if (
          first.attempt === r.attempt &&
          first.digest === r.candidate?.digest
        ) {
          this.run.tab = "patch";
        } else if (r.quality.evidence[0]?.candidate?.digest === first.digest) {
          this.run.tab = "history";
          this.state.expanded = first.gateId;
        }
      }
    }
  }
  dismissDecision(cx) {
    this.run.action = null;
    this.run.reading = false;
    this.reason.set_value("");
    this.reasonKind = "other";
    this.state.notice = "";
    cx.notify();
  }
  beginDecision(cx, r, action) {
    if (!this.validDecision(cx, r, action) || this.run.action) return;
    this.run.action = action;
    this.run.reading = false;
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
    if (this.run.reading || !this.validDecision(cx, r, action)) return;
    if (this.run.action ? this.run.action !== action : action !== "accept")
      return;
    const reason = this.run.action ? this.reason.value().trim() : "";
    if ((action !== "accept" && !reason) || reason.length > 8192) {
      this.state.notice = "Give a reason of 1–8,192 characters.";
      cx.notify();
      this.reason.focus();
      return;
    }
    if (action === "close")
      return this.submit(cx, {
        command: "close",
        runId: r.runId,
        expectedVersion: r.version,
        reason,
      });
    this.submit(cx, {
      ...decision(r, action, reason),
      ...(action === "accept" ? {} : { reasonKind: this.reasonKind }),
    });
  }
  render(cx) {
    return renderPanel(this, cx);
  }
}
