import { automationData, updateAutomation, checkFile } from "../check.js";
import { completeSource } from "./source-scope.js";

export const definitionPath = (name) =>
  "automations/" + name + "/automation.md";
export const automationSection = (v) =>
  v.state.factorySection === "Automations" &&
  !v.state.fullSource &&
  !!v.state.data?.activeRevision &&
  !v.factoryEdit?.visual;

export function visualAutomation(v) {
  const a = v.factoryEdit?.automation;
  if (!automationSection(v) || !a?.path || a.source || a.panel) return null;
  return definitions(v.factoryEdit).find((item) => item.file.path === a.path);
}

export const missingTrigger = (item) =>
  !!item &&
  !item.events.length &&
  item.issues.some((issue) => issue.field === "/triggers");

export function definitions(d) {
  const files = [];
  for (const file of d.files) {
    const name = /^automations\/([^/]+)\/automation\.md$/.exec(file.path)?.[1];
    if (!name || file.current === null) continue;
    const raw = completeSource(file);
    if (file.parsedAutomation?.raw !== raw) {
      let data;
      try {
        data = automationData(raw);
      } catch {
        data = null;
      }
      const issues = checkFile(file.path, raw);
      const editable =
        data &&
        (issues.length === 0 ||
          (issues.every((i) => i.field === "/triggers") &&
            checkFile(
              file.path,
              updateAutomation(raw, {
                triggers: [{ provider: "custom", event: "draft" }],
              }),
            ).length === 0)) &&
        (!data.meta.triggers || Array.isArray(data.meta.triggers));
      file.parsedAutomation = {
        raw,
        name,
        label: String(data?.meta.displayName || name),
        meta: data?.meta ?? {},
        prompt: data?.prompt ?? "",
        issues,
        editable,
        events: Array.isArray(data?.meta.triggers)
          ? data.meta.triggers.filter((t) => t && typeof t === "object")
          : [],
      };
    }
    const inherited = d.form?.components?.origins.some(
      (o) => o.file === file.path,
    );
    const effective =
      inherited && d.form.automations.find((a) => a.file === file.path);
    files.push({
      ...file.parsedAutomation,
      file,
      ...(effective
        ? {
            editable: false,
            events: effective.triggers,
            meta: { ...file.parsedAutomation.meta, enabled: effective.enabled },
          }
        : {}),
    });
  }
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

function put(d, path, content) {
  let file = d.files.find((f) => f.path === path);
  if (!file) {
    file = { path, content: null };
    d.files.push(file);
  }
  file.pendingCheck?.cancel();
  file.suggestTimer?.cancel();
  Object.assign(file, {
    current: content,
    editor: null,
    checkedText: undefined,
    issues: [],
    pendingCheck: null,
    completion: null,
    parsedAutomation: null,
  });
  d.diagnostic = null;
  d.confirm = false;
  return file;
}

export function editDefinition(d, item, changes, prompt) {
  if (completeSource(item.file) !== item.raw)
    throw Error("Reopen the changed automation.");
  const next = updateAutomation(item.raw, changes, prompt);
  if (next !== item.raw) put(d, item.file.path, next);
}

export function nameIssue(d, item, name) {
  if (item?.name === name) return;
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name))
    return "Use 1–64 lowercase letters, numbers, dashes or underscores. Start with a letter or number.";
  const path = definitionPath(name);
  if (d.files.some((f) => f.current !== null && f.path.toLowerCase() === path))
    return "This folder name is already in use.";
}

export function saveIdentity(d, item, name, label, enabled) {
  const error = nameIssue(d, item, name);
  if (error) throw Error(error);
  const path = definitionPath(name);
  const raw = item?.raw ?? "---\nenabled: true\ntriggers: []\n---\n\n";
  const content = updateAutomation(raw, {
    displayName: label || undefined,
    ...(!item ? { enabled } : {}),
  });
  if (item && item.file.path !== path) put(d, item.file.path, null);
  return put(d, path, content);
}

export function removeDefinition(d, item) {
  put(d, item.file.path, null);
}

export function triggerText(t) {
  if (!t.schedule) return String(t.provider) + " · " + String(t.event);
  const cron = String(t.schedule.cron ?? "");
  const match = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|[0-6])$/.exec(cron.trim());
  if (!match || Number(match[1]) > 59 || Number(match[2]) > 23)
    return cron + " UTC";
  const days = [
    "Sundays",
    "Mondays",
    "Tuesdays",
    "Wednesdays",
    "Thursdays",
    "Fridays",
    "Saturdays",
  ];
  const when =
    match[3] === "*"
      ? "Daily"
      : match[3] === "1-5"
        ? "Weekdays"
        : days[Number(match[3])];
  return (
    when +
    " at " +
    match[2].padStart(2, "0") +
    ":" +
    match[1].padStart(2, "0") +
    " UTC"
  );
}
