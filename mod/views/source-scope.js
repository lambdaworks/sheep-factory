import { blueprintOffset } from "../check.js";

// A native editor owns only the visible text. The draft always owns the
// complete file, including the other section's pending changes.
export function scopeFor(file, text, section) {
  if (
    file.path !== "factory.yaml" ||
    !["Settings", "Workflow"].includes(section)
  )
    return null;
  const start = blueprintOffset(text),
    base = blueprintOffset(file.content);
  if (start === null || base === null) return null;
  const workflow = section === "Workflow";
  return {
    section,
    prefix: workflow ? text.slice(0, start) : "",
    suffix: workflow ? "" : text.slice(start),
    original: workflow ? file.content.slice(base) : file.content.slice(0, base),
    visible: workflow ? text.slice(start) : text.slice(0, start),
    offset: workflow ? text.slice(0, start).split("\n").length - 1 : 0,
  };
}

export function completeSource(file) {
  if (file.current === null) return null;
  if (!file.editor) return file.current;
  const text = file.editor.value(),
    scope = file.scope;
  if (!scope) return text;
  const separator = scope.suffix && text && !text.endsWith("\n") ? "\n" : "";
  return scope.prefix + text + separator + scope.suffix;
}
