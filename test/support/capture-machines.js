import data from "./data.js";
import { destinationKey } from "./views/project-model.js";
export const prefix = "B",
  count = 3;
export function frame(v, cx, i) {
  const refreshed = "2026-06-01T09:54:00Z";
  const runs = ["await_owner", "accepted", "discarded"].map((state, j) => ({
    state,
    runId: ["prevent-duplicates", "retain-timezone", "fix-snooze"][j],
    updated: "2026-06-01T" + ["09:42", "09:14", "08:52"][j] + ":00Z",
  }));
  const destinations = ["studio", "travel"].map((name, j) => ({
    name,
    linked: !j,
    target: name,
    projectId: "checkout-" + name,
    snapshot: {
      machine: j ? "MacBook Pro" : "Mac mini",
      identity: name,
      capabilities: ["read"],
      at: runs[0].updated,
      capabilities: ["status"],
      runs,
    },
  }));
  const d = {
    ...data,
    root: "/Users/example/Projects/reminders",
    activeRevision: "78abc",
    refreshed,
    runs: [],
    changes: [],
  };
  const picker = {
    machines: true,
    data: { refreshed, directory: { limit: 2, used: 1, destinations } },
    choice: destinationKey(destinations[1]),
    remote: i === 2 ? destinationKey(destinations[0]) : null,
  };
  if (i === 3) {
    d.refreshed = runs[0].updated;
    d.runs = [
      {
        ...runs[0],
        title: "Prevent duplicate reminders",
        attempt: 1,
        fileCount: 2,
      },
      {
        runId: "timezone",
        state: "running",
        title: "Normalize timezone offsets",
        stage: "review",
      },
    ];
  }
  Object.assign(v.state, {
    page: "Work",
    data: d,
    justBound: i !== 3,
    online: i !== 3,
    loading: false,
    picker: i === 3 ? null : picker,
    error: i === 3 ? "Retrying connection" : "",
  });
  v.prepareRows(cx);
  cx.notify();
}
