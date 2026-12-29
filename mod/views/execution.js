import { harnessFields } from "./harnesses.js";
import { platformName } from "../model.js";
import { button, note, row, section, stack, text } from "./shared.js";
import { fact, tab } from "./work-ui.js";
import { rule, title, link } from "./workflow-ui.js";
import { selector } from "./selector.js";
import { mcpSection } from "./mcp.js";
import { displayName, factoryDestination } from "./factory-navigation.js";

function details(v, body, r) {
  body.child(fact(v, "Platform", platformName(r)));
  if (r.vcpus)
    body.child(fact(v, "Compute", r.vcpus + " vCPUs · " + r.memoryGb + " GB"));
  if (r.image) body.child(fact(v, "Container image", r.image));
  body.child(
    fact(
      v,
      "Setup commands",
      r.setupCount ? r.setupCount + " · Disabled" : "None",
    ),
  );
  if (r.registry) body.child(note("Registry credentials unavailable"));
  if (r.computerUse) body.child(note("Computer use requested · Unavailable"));
}

function hookRows(body, hooks) {
  if (!hooks?.length) return body.child(note("No hooks configured."));
  for (const [i, h] of hooks.entries()) {
    const origin = {
      defaults: "Worker defaults",
      factory: "Factory · Required",
      worker: "Worker",
    }[h.origin];
    body
      .child(rule())
      .child(
        row()
          .justify_between()
          .child(
            text(
              i +
                1 +
                ".  " +
                h.path +
                (h.format === "cursor" ? "/hooks.json" : ""),
            ).font_family("Menlo"),
          )
          .child(note(origin)),
      )
      .child(
        note(
          "Before file writes  ·  " +
            (h.strict ? "Strict  ·  " : "") +
            (h.onAsk === "fail_run"
              ? "Fail if unanswered"
              : "Deny if unanswered"),
        ),
      );
  }
}

export function runnerSettings(v, body) {
  const s = v.state,
    e = v.factoryEdit.visual,
    policy = e.form.execution;
  body.gap(16).child(
    row()
      .justify_between()
      .child(title("Runner definitions", 17))
      .child(
        link("runner-machines", "Check machines  ↗", (cx) =>
          v.navigate(cx, "Machines"),
        ),
      ),
  );
  const list = section("ONE MACHINE PER RUN");
  for (const [index, r] of [null, ...(policy?.runners ?? [])].entries()) {
    const names = e.form.workers.filter(
      (w) =>
        (e.inputs[w.prefix + "runner"]?.value() ||
          policy?.defaultRunner ||
          null) === (r?.name ?? null),
    );
    const open = r && s.runnerDefinition === r.file;
    const heading = row().justify_between();
    if (r)
      heading.child(
        link(
          "runner-definition-" + index,
          r.name,
          (cx) => {
            s.runnerDefinition = open ? null : r.file;
            cx.notify();
          },
          open ? "down" : "right",
        ),
      );
    else heading.child(text("Runtime default").font_semibold());
    heading.child(
      note(
        names.length === 1
          ? displayName(names[0].name)
          : names.length + " workers",
      ),
    );
    list.child(rule()).child(heading);
    if (!r) list.child(note("Use the environment on the selected machine."));
    if (!open) continue;
    details(v, list, r);
    const links = row()
      .justify_between()
      .child(
        link("runner-source-" + index, r.file, (cx) =>
          v.editFactory(cx, r.file),
        ),
      );
    for (const w of names)
      links.child(
        link("runner-worker-" + w.name, "View " + displayName(w.name), (cx) => {
          s.worker = w.name;
          s.workerExecution = true;
          factoryDestination(v, cx, "Workers");
        }),
      );
    list.child(links);
  }
  body.child(list);
  const hooks = section("FACTORY HOOKS").child(
    row()
      .justify_between()
      .child(note("Factory hooks run last and apply to every worker."))
      .child(
        link("factory-hooks-source", "Open source", (cx) =>
          v.editFactory(cx, "factory.yaml"),
        ),
      ),
  );
  hookRows(hooks, policy?.mandatory);
  body.child(hooks);
}

export function executionTabs(v, body, w, modelSettings) {
  const s = v.state,
    e = v.factoryEdit.visual;
  const select = (cx, value) => {
    s.workerExecution = value;
    cx.notify();
  };
  body.child(
    row()
      .gap(4)
      .child(
        tab(
          "worker-instructions",
          "Instructions & skills",
          (cx) => select(cx, false),
          !s.workerExecution,
        ),
      )
      .child(
        tab(
          "worker-execution",
          "Execution",
          (cx) => select(cx, true),
          !!s.workerExecution,
        ),
      ),
  );
  if (!s.workerExecution) return false;
  body.child(harnessFields(v, w.prefix, modelSettings)).child(rule());
  const policy = e.form.execution,
    worker = policy?.workers[w.name];
  const input = e.inputs[w.prefix + "runner"],
    value = input?.value() ?? "";
  const assigned = value || policy?.defaultRunner;
  const runner = policy?.runners.find((r) => r.name === assigned);
  const pick = (cx, name) => {
    input.set_value(name);
    cx.notify();
  };
  body.gap(9);
  const head = row().justify_between().child(title("Runner", 16));
  const panel = stack().gap(6);
  if (input && policy.runners.length) {
    const choices = [{ name: "", label: "Use default" }, ...policy.runners];
    const controls = row().child(
      selector(
        v,
        "worker-runner",
        value || "Use default",
        "monitor",
        choices.map((r, i) => ({
          id: "assign-runner-" + i,
          label: r.label ?? r.name,
          meta: r.os,
          selected: r.name === value,
          pick: (cx) => pick(cx, r.name),
        })),
        { field: true, disabled: s.pending },
      ),
    );
    if (value)
      controls.child(
        button("reset-runner", "Use default", (cx) => pick(cx, "")),
      );
    panel.child(controls);
  }
  panel.child(
    note(
      (value
        ? "Worker override"
        : assigned
          ? "Inherited · " + assigned
          : "Runtime default") +
        (runner ? " · " + platformName(runner) : "") +
        "  ·  All stages stay on one machine.",
    ),
  );
  if (runner) {
    head.child(
      link("view-runner", "View definition", (cx) => {
        s.runnerDefinition = runner.file;
        s.importSettings = false;
        s.runnerSettings = true;
        s.scoring = false;
        factoryDestination(v, cx, "Settings");
      }),
    );
  }
  body.child(head).child(panel);
  const repo = e.form.repositories[0];
  body.child(
    section("EFFECTIVE ACCESS")
      .child(
        fact(
          v,
          "Repository",
          repo.name +
            " · " +
            (e.form.stages.some(
              (stage) => stage.kind === "build" && stage.worker === w.name,
            )
              ? "Scoped patch proposals"
              : "Read only"),
        ),
      )
      .child(fact(v, "Network", "Demo offline · Workers use HTTPS"))
      .child(fact(v, "Computer use", "Off"))
      .child(
        fact(
          v,
          "Secrets and MCP",
          w.mcp?.length
            ? w.mcp.length +
                (w.mcp.length === 1 ? " MCP server" : " MCP servers") +
                " through Sheep Factory"
            : "None",
        ),
      ),
  );
  body.child(mcpSection(v, w));
  const hooks = section("HOOKS IN EXECUTION ORDER").gap(5);
  const edit = link("worker-hooks-source", "Edit worker hooks", (cx) =>
    v.editFactory(cx, w.file),
  );
  if (worker?.clearsHooks)
    hooks.child(note("This worker clears the default hook list."));
  hookRows(hooks, worker?.hooks);
  body.child(hooks.child(row().child(edit)));
  return true;
}
