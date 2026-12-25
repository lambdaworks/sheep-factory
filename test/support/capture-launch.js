import { frame as work } from "./capture-work.js";

export const prefix = "U",
  count = 5;

export function frame(v, cx, i) {
  work(v, cx, i === 5 ? 3 : 2);
  const { data: d } = v.state,
    f = v.draft;
  f.task.set_value(
    "Prevent duplicate reminders when a client retries a request.",
  );
  f.acceptance.set_value(
    "Retrying a request with the same ID creates just one reminder.",
  );
  d.graph.entryOptions = { workers: [], stages: [] };
  if (i !== 4)
    Object.assign(d, {
      dirty: true,
      dirtyCount: 40,
      dirtyFiles: ["AGENTS.md", "package.json", "src/reminders.js"],
    });
  if (i === 2)
    d.committed = {
      status: "review",
      commit: "d8b1c01c3b",
      revision: "revision",
      changes: ["write permissions and hooks"],
    };
  if (i === 3)
    d.graph.compatibility = [
      {
        worker: "foreman",
        hookPath: "rules",
        reason:
          "This workflow uses a hook that Sheep Factory can’t run. Remove it or change it to the cursor format.",
      },
    ];
  if (i === 4)
    d.repository = {
      ...d.repository,
      uncommitted: ["factory.yaml"],
      activeChanges: ["factory.yaml"],
      activeCommitted: true,
    };
}
