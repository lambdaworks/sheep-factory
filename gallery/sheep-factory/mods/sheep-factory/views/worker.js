import { executionTabs } from "./execution.js";
import { theme } from "herdr";
import { text, button, note, field, row, stack, notice } from "./shared.js";
import { title, label, link, rule, icon, stackFields } from "./workflow-ui.js";
import {
  currentWorker,
  displayName,
  selectedSkill,
  chooseSkill,
  skillPath,
} from "./factory-navigation.js";
import { workerUsage, showPane } from "./workflow.js";
import { selector } from "./selector.js";

function add(v, cx, worker, addSkill, base) {
  addSkill(v, cx, worker, base?.name.value(), base?.body.value());
  const a = v.factoryEdit.visual.skills.at(-1);
  a.fixedName = !!base;
  chooseSkill(v, cx, a);
}

export function workerView(v, body, modelSettings, addSkill, warning) {
  const s = v.state,
    e = v.factoryEdit.visual,
    w = currentWorker(v),
    t = theme();
  const usage = workerUsage(e.form, w.name);
  const names = new Set(
    e.skills
      .filter((a) => !a.remove && (!a.worker || a.worker === w.name))
      .map((a) => a.name.value()),
  );
  const issue = warning(w.prefix);
  const head = row()
    .min_h(32)
    .justify_between()
    .child(note(w.file).font_family("Menlo").flex_1().truncate());
  if (usage)
    head.child(
      link(
        "worker-stage",
        "Used in " + usage + "  ↗",
        (cx) =>
          showPane(
            v,
            cx,
            null,
            e.form.stages.findIndex((a) => a.worker === w.name),
          ),
        null,
        s.pending,
      ),
    );
  else head.child(note("Unassigned"));
  body.gap(14).child(head).child(rule());
  if (w.shared) {
    const { parents, overrides, harness, body: instructions, local } = w.shared;
    body
      .child(title("Inherited from " + parents.join(" → "), 15))
      .child(
        note(
          local
            ? "Local overrides · " + (overrides.join(", ") || "None")
            : "Read-only · Add an override to customize this worker.",
        ),
      )
      .child(text("Effective instructions"))
      .child(text(instructions))
      .child(
        note(
          [w.role, harness.type, harness.model, harness.reasoningLevel]
            .filter(Boolean)
            .join(" · "),
        ),
      )
      .child(rule());
    if (!local) return;
  }
  if (executionTabs(v, body, w, modelSettings)) return;
  const role = stack()
    .gap(5)
    .child(label("Worker role"))
    .child(
      row()
        .h(40)
        .rounded(7)
        .px(12)
        .bg(t.raised)
        .justify_between()
        .child(text(w.role).font_family("Menlo"))
        .child(icon("lock")),
    );
  const stacked = stackFields(v);
  body.child(
    (stacked ? stack() : row().gap(18).items_start().flex_nowrap())
      .child(stacked ? role : role.flex_1())
      .child(modelSettings(v, w.prefix)),
  );
  if (issue) body.child(issue);
  body.child(
    field(
      w.shared ? "Local instructions" : "Worker instructions",
      e.inputs[w.prefix + "instructions"],
      true,
      issue ? 148 : 177,
    ),
  );
  const list = stack().gap(3);
  list.child(
    row()
      .justify_between()
      .child(title("Skills", 16))
      .child(
        link(
          "worker-add-skill",
          "+ Add skill",
          (cx) => add(v, cx, w.name, addSkill),
          null,
          s.pending,
        ),
      ),
  );
  for (const name of names) {
    const variants = e.skills.filter(
      (a) => a.name.value() === name && !a.remove,
    );
    const local = variants.find((a) => a.worker === w.name),
      shared = variants.find((a) => !a.worker);
    const line = row()
      .min_h(42)
      .child(icon("skills"))
      .child(
        text(name || "New skill")
          .flex_1()
          .truncate(),
      );
    line.child(
      link(
        "worker-skill-" + name,
        local
          ? shared
            ? displayName(w.name) + " override  ›"
            : "Worker only  ›"
          : "Shared  ›",
        (cx) => chooseSkill(v, cx, local ?? shared),
        null,
        s.pending,
      ),
    );
    if (!local && shared && name)
      line.child(
        link(
          "override-" + name,
          "Override",
          (cx) => add(v, cx, w.name, addSkill, shared),
          null,
          s.pending,
        ),
      );
    list.child(rule()).child(line);
  }
  body.child(list);
  if (!names.size) body.child(note("No skills assigned."));
}

export function skillView(v, body, addSkill, changed) {
  const s = v.state,
    e = v.factoryEdit.visual,
    a = selectedSkill(v);
  const create = () =>
    button(
      "add-shared",
      "+ Add shared skill",
      (cx) => add(v, cx, "", addSkill),
      "",
      s.pending,
    );
  if (!a) {
    body.child(title("No skills yet")).child(create());
    return;
  }
  const name = a.name.value(),
    shared =
      a.worker &&
      e.skills.find(
        (item) => !item.worker && !item.remove && item.name.value() === name,
      );
  const head = row()
    .justify_between()
    .child(
      note(skillPath(a.worker, name || "…"))
        .font_family("Menlo")
        .flex_1()
        .truncate(),
    );
  head.child(
    button(
      "remove-skill",
      a.remove ? "Undo" : a.fresh ? "Cancel" : shared ? "Use shared" : "Remove",
      (cx) => {
        if (a.fresh) {
          e.skills.splice(e.skills.indexOf(a), 1);
          e.selectedSkill = null;
        } else a.remove = !a.remove;
        changed(v, cx);
      },
      a.remove ? "" : "danger",
      s.pending,
    ),
  );
  body.gap(14).child(head).child(rule());
  if (a.remove) {
    body.child(note("Removed from this draft."));
    return;
  }
  if (a.fresh && !a.fixedName) body.child(field("Skill name", a.name));
  const line = row()
    .justify_between()
    .child(
      label(
        a.worker
          ? (shared
              ? "This override applies only to "
              : "This skill applies only to ") +
              displayName(a.worker) +
              "."
          : "Shared instructions apply unless a worker has an override.",
      ),
    );
  if (shared)
    line.child(
      link(
        "view-shared",
        "View shared",
        (cx) => chooseSkill(v, cx, shared),
        null,
        s.pending,
      ),
    );
  body.child(line).child(field("Instructions", a.body, true, 100));
  if (a.worker) {
    body.child(rule()).child(
      row()
        .child(
          button(
            "add-local",
            "+ Add worker skill",
            (cx) => add(v, cx, a.worker, addSkill),
            "",
            s.pending,
          ),
        )
        .child(create()),
    );
    if (shared)
      body.child(
        notice(
          "Removing this override restores the shared instructions for " +
            displayName(a.worker) +
            ".",
        ),
      );
  } else {
    const affected = e.form.workers.filter(
      (w) =>
        !e.skills.some(
          (local) =>
            !local.remove &&
            local.worker === w.name &&
            local.name.value() === name,
        ),
    );
    body
      .child(
        notice(
          affected.length
            ? "Shared edits apply to " +
                affected.map((w) => displayName(w.name)).join(", ") +
                "."
            : "Every current worker has an override.",
        ),
      )
      .child(
        row()
          .child(create())
          .child(
            link(
              "manage-overrides",
              e.overrides ? "Hide overrides" : "Manage overrides",
              (cx) => {
                e.overrides = !e.overrides;
                cx.notify();
              },
              "worker",
              s.pending,
            ),
          ),
      )
      .child(
        note(
          "Removing a worker override restores the shared instructions for that worker.",
        ),
      );
    if (!e.overrides) return;
    for (const w of e.form.workers) {
      const local = e.skills.find(
        (item) => item.worker === w.name && item.name.value() === name,
      );
      body.child(
        row()
          .justify_between()
          .child(text(displayName(w.name)))
          .child(
            link(
              "skill-scope-" + w.name,
              local ? "View override" : "Override",
              (cx) =>
                local
                  ? chooseSkill(v, cx, local)
                  : add(v, cx, w.name, addSkill, a),
              null,
              s.pending || !name,
            ),
          ),
      );
    }
  }
}

export function removeWorkerView(v, body, createWorker) {
  const e = v.factoryEdit.visual,
    w = currentWorker(v),
    s = v.state;
  const used = e.form.stages.filter((stage) => stage.worker === w.name);
  const replacements = e.form.workers.filter(
    (other) =>
      other.name !== w.name &&
      used.every((stage) =>
        stage.kind === "build"
          ? other.role === "implement" ||
            (other.role === "custom" && other.name === "builder")
          : stage.kind === "review"
            ? other.role === "review" ||
              (other.role === "custom" && other.name === "reviewer")
            : stage.kind !== "scope",
      ),
  );
  const target = replacements.find((a) => a.name === e.replacement);
  const review = !used.length || (e.confirmDelete && target);
  const back = (cx) => showPane(v, cx, "worker");
  const usage = workerUsage(e.form, w.name);
  const t = theme();
  body
    .child(
      row()
        .flex_nowrap()
        .child(
          icon(review ? "trash" : "visual", review ? t.ansi1 : t.accent, 18),
        )
        .child(
          title(
            review
              ? "Delete " + displayName(w.name) + "?"
              : "Reassign " + usage,
            18,
          ).flex_1(),
        )
        .child(
          button("close-delete", icon("close"), back, "link", s.pending)
            .px(3)
            .accessibility_label("Close"),
        ),
    )
    .child(
      label(
        review
          ? "This removes " +
              displayName(w.name) +
              " and its instructions from the draft."
          : usage +
              " uses " +
              displayName(w.name) +
              ". Choose a compatible replacement before deleting this worker.",
      ),
    );
  const changes = stack()
    .gap(0)
    .rounded(8)
    .border_1()
    .border_color(t.border)
    .bg(t.chrome)
    .px(12);
  const change = (symbol, name, action, color) => {
    changes.child(
      row()
        .py(10)
        .child(icon(symbol))
        .child(text(name).flex_1())
        .child(text(action, color, 12)),
    );
  };
  if (v.factoryEdit.failure || s.notice)
    body.child(text(v.factoryEdit.failure || s.notice, t.blocked));
  if (review) {
    if (target)
      change(
        "visual",
        usage,
        "Reassign to " + displayName(target.name),
        t.accent,
      );
    change("worker", displayName(w.name), "Delete worker", t.ansi1);
    for (const a of e.skills.filter((a) => a.worker === w.name && !a.remove)) {
      const shared = e.skills.some(
        (other) =>
          !other.worker &&
          !other.remove &&
          other.name.value() === a.name.value(),
      );
      change(
        "skills",
        a.name.value(),
        shared ? "Delete local override" : "Delete local skill",
        t.ansi1,
      );
    }
    if (e.skills.filter((a) => a.worker === w.name && !a.remove).length > 3)
      changes.id("removed-files").max_h(190).overflow_y_scrollbar();
    body.child(changes);
    body.child(
      note("Shared skills stay available. Existing runs keep their revision."),
    );
  } else {
    if (replacements.length)
      body.child(note("Replacement worker")).child(
        selector(
          v,
          "replacement",
          displayName(target?.name) || "Replacement worker",
          "worker",
          replacements.map((a) => ({
            id: "replace-" + a.name,
            label: displayName(a.name),
            meta:
              a.role + "  ·  " + (workerUsage(e.form, a.name) || "Unassigned"),
            selected: target === a,
            pick(cx) {
              e.replacement = a.name;
              cx.notify();
            },
          })),
          { field: true, width: 390 },
        ),
      );
    body.child(
      link(
        "replacement-create",
        "+ Create worker…",
        (cx) => {
          createWorker(cx);
          e.preview.replacing = w.name;
          e.preview.role = used.some((stage) => stage.kind === "review")
            ? "review"
            : "implement";
        },
        null,
        s.pending,
      ),
    );
  }
  const actions = row();
  if (review && used.length)
    actions.child(
      button("change-replacement", "← Back", (cx) => {
        e.confirmDelete = false;
        cx.notify();
      }),
    );
  actions
    .child(row().flex_1())
    .child(button("cancel-delete", "Cancel", back, "link", s.pending));
  const confirm = button(
    "confirm-delete",
    review ? "Delete from draft" : "Continue",
    (cx) => {
      if (!review) {
        e.confirmDelete = true;
        return cx.notify();
      }
      v.factoryAction(cx, "workflow", {
        kind: "deleteWorker",
        name: w.name,
        worker: target?.name,
      });
    },
    review ? "danger" : "primary",
    s.pending || (!review && !target) || w.role === "foreman",
  );
  if (review) confirm.bg(t.ansi1).text_color(t.chrome);
  body.child(rule()).child(actions.child(confirm));
}
