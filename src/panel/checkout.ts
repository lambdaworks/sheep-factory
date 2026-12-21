import { Store } from "../storage/store.ts";
import { projectRoot } from "../projects/identity.ts";
import { git } from "../delivery/git.ts";
import { CommandError } from "../contract.ts";
import { active } from "../factory/revisions.ts";
import { scheduleRows } from "../machine/schedule-list.ts";

export function openPanelStore(home: string) {
  const root = projectRoot();
  try {
    // One process checks both. It fails when HEAD has no commit.
    const [top] = git(root, "rev-parse", "--show-toplevel", "HEAD").split("\n");
    if (top !== root) throw Error();
  } catch {
    throw new CommandError(
      "invalid",
      "Open a local Git checkout with a commit.",
    );
  }
  return new Store(home, Date.now, root);
}

// This route is imported directly by the CLI. Keep delivery, editor and model
// dependencies out of the schedule read path.
export function panelSchedules(home: string) {
  try {
    const store = openPanelStore(home);
    try {
      store.db.exec("BEGIN");
      const schedules = scheduleRows(store);
      const result = {
        projectId: store.projectId,
        root: store.projectRoot,
        ...active(store),
        schedules,
        ...(schedules.some(
          (s) =>
            "target" in s.spec && s.spec.target && "stage" in s.spec.target,
        )
          ? {
              runs: store.db
                .prepare(
                  "SELECT run_id AS runId,state FROM deliveries WHERE project_id=? AND state='accepted' ORDER BY updated DESC",
                )
                .all(store.projectId),
            }
          : {}),
        refreshed: new Date(store.now()).toISOString(),
      };
      store.db.exec("COMMIT");
      return { ok: true, requestId: null, result };
    } finally {
      store.close();
    }
  } catch (error) {
    return {
      ok: false,
      requestId: null,
      error:
        error instanceof CommandError
          ? { code: error.code, message: error.message }
          : {
              code: "unavailable",
              message: "Could not read the schedules for this checkout.",
            },
    };
  }
}
