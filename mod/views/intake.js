import { theme } from "herdr";
import { active } from "../model.js";
import {
  row,
  text,
  note,
  heading,
  section,
  button,
  field,
  path,
  controls,
} from "./shared.js";

export function intake(v, body) {
  const s = v.state,
    d = s.data,
    b = d.graph,
    f = v.draft;
  if (!b || b.revision !== d.activeRevision || !b.ready || !f) {
    body.child(text("Select and validate the active revision in Blueprint."));
    return;
  }
  const demo = f.adapter === "demo",
    busy = d.runs.find(active);
  body.child(heading("New run"));
  const mode = row();
  for (const [id, name, enabled] of [
    ["demo", "Reminders demo", d.demo],
    ["codex", "Codex", d.codex],
  ]) {
    mode.child(
      button(
        "mode-" + id,
        name,
        (cx) => {
          if (f.adapter !== id) v.newDraft(id);
          cx.notify();
        },
        f.adapter === id ? "selected" : "",
        !enabled || s.pending,
      ),
    );
  }
  body.child(mode);
  if (demo && d.demo) {
    body.child(
      section("BUG FIX   /   DETERMINISTIC WORKERS")
        .child(text(d.demo.task))
        .child(note(d.demo.acceptance))
        .child(path(d.demo.files.join(", "), v.narrow))
        .child(note("No model request. Each stage has a 30 second limit.")),
    );
  } else {
    if (!d.codex)
      body.child(
        text(
          "Set HERDR_FACTORY_CODEX in the Desktop environment to enable model runs.",
          theme().blocked,
        ),
      );
    body
      .child(field("Task type", f.type))
      .child(
        field(
          "Bug ID · Optional, use the same ID for related variants",
          f.bugId,
        ),
      )
      .child(field("Task", f.task, true))
      .child(field("Acceptance case", f.acceptance, true))
      .child(
        field(
          "Allowed writes   ·   Comma-separated files including a new test like retry.test.mjs",
          f.files,
        ),
      )
      .child(field("Seconds per stage   ·   1–300", f.seconds))
      .child(
        note(
          "Codex receives the task, approved file contents and review evidence. API usage can incur charges.",
        ),
      );
  }
  body.child(
    section("LAUNCH SETTINGS")
      .child(path("Base " + d.base, v.narrow))
      .child(text(b.stages.map((st) => st.worker).join("  →  ")))
      .child(
        note(
          b.settings.checks.map((c) => c.argv.join(" ")).join(", ") +
            "   ·   " +
            b.settings.maxAttempts +
            " attempts   ·   Local branch only",
        ),
      ),
  );
  if (busy)
    body.child(
      text(
        "Finish " + busy.runId + " before launching another delivery.",
        theme().blocked,
      ),
    );
  body.child(
    row().child(
      button(
        "launch",
        s.pending ? "Starting…" : "Start delivery",
        (cx) => v.launch(cx),
        "primary",
        !controls(v) || !!busy || !(demo ? d.demo : d.codex),
      ),
    ),
  );
  body.child(
    section("DAILY SCHEDULE")
      .child(
        note(
          "Save this task paused. Review upcoming times in Projects before enabling. Automatic dispatch requires the local launch agent.",
        ),
      )
      .child(field("Schedule ID", f.scheduleName))
      .child(field("Daily time · HH:MM", f.time))
      .child(field("Time zone · e.g. Europe/Belgrade", f.zone))
      .child(
        button(
          "save-schedule",
          "Save paused schedule",
          (cx) => v.launch(cx, true),
          "",
          !controls(v),
        ),
      ),
  );
}
