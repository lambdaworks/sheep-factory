const common = ["repository", "sender"];
const subject = [...common, "action", "number", "author", "label"];

export const githubEvents = {
  pull_request: {
    fields: [...subject, "base", "head", "draft", "merged"],
    actions: [
      "assigned",
      "auto_merge_disabled",
      "auto_merge_enabled",
      "closed",
      "converted_to_draft",
      "demilestoned",
      "dequeued",
      "edited",
      "enqueued",
      "labeled",
      "locked",
      "milestoned",
      "opened",
      "ready_for_review",
      "reopened",
      "review_request_removed",
      "review_requested",
      "stacked",
      "synchronize",
      "unassigned",
      "unlabeled",
      "unlocked",
    ],
  },
  issues: {
    fields: subject,
    actions: [
      "assigned",
      "closed",
      "deleted",
      "demilestoned",
      "edited",
      "field_added",
      "field_removed",
      "labeled",
      "locked",
      "milestoned",
      "opened",
      "pinned",
      "reopened",
      "status_changed",
      "transferred",
      "typed",
      "unassigned",
      "unlabeled",
      "unlocked",
      "unpinned",
      "untyped",
    ],
  },
  push: { fields: [...common, "ref", "branch"], actions: [] },
};
export type GithubKind = keyof typeof githubEvents;

const names = new Map<string, GithubKind>();
for (const kind of Object.keys(githubEvents) as GithubKind[]) {
  const { actions } = githubEvents[kind];
  if (!actions.length) names.set(kind, kind);
  for (const action of actions) names.set(kind + "_" + action, kind);
}
export const githubEventNames = [...names.keys()];

export function githubIssue(event: string, filter: Record<string, unknown>) {
  const kind = names.get(event);
  if (!kind)
    return "Use push, pull_request_<action> or issues_<action> with a GitHub action name.";
  const { fields } = githubEvents[kind];
  if (Object.keys(filter).some((key) => !fields.includes(key)))
    return "Filter this event by " + fields.join(", ") + ".";
}
