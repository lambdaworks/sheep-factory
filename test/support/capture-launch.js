import { frame as work } from "./capture-work.js";

export const prefix = "U",
  count = 4;

export function frame(v, cx, i) {
  work(v, cx, i === 4 ? 3 : 2);
  const { data: d } = v.state,
    f = v.draft;
  f.task.set_value(
    "Prevent duplicate reminders when a client retries a request.",
  );
  f.acceptance.set_value(
    "Retrying a request with the same ID creates just one reminder.",
  );
  d.graph.entryOptions = { workers: [], stages: [] };
  if (i === 1)
    d.committed = {
      status: "review",
      commit: "d8b1c01c3b",
      revision: "revision",
      changes: ["write permissions and hooks"],
    };
  if (i === 2)
    d.graph.compatibility = [
      {
        worker: "foreman",
        hookPath: "rules",
        reason:
          "This workflow uses a hook that Sheep Factory can’t run. Remove it or change it to the cursor format.",
      },
    ];
  if (i === 3)
    d.repository = {
      ...d.repository,
      uncommitted: ["factory.yaml"],
      activeChanges: ["factory.yaml"],
      activeCommitted: true,
    };
}
