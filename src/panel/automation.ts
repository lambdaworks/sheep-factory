import { formatEdit } from "../factory/format-edit.ts";
import { isMap, parseDocument } from "yaml";
export { runOverrides } from "../factory/automation.ts";

const front = /^(---[ \t]*\r?\n)([\s\S]*?)(^---[ \t]*\r?\n)([\s\S]*)$/m;

function parts(text: string) {
  const match = front.exec(text);
  if (!match || match.index !== 0)
    throw Error("Repair the frontmatter in Source.");
  const doc = parseDocument(match[2]!, {
    stringKeys: true,
    logLevel: "silent",
  });
  if (!isMap(doc.contents) || doc.errors.length || doc.warnings.length)
    throw Error("Repair the YAML in Source.");
  return { doc, match };
}
export function automationData(text: string) {
  const { doc, match } = parts(text);
  return { meta: doc.toJS({ maxAliasCount: 0 }), prompt: match[4]!.trim() };
}

// Edit the original YAML nodes, retaining comments and extension fields.
// Only a deliberate prompt change rewrites the Markdown below the fence.
export function updateAutomation(
  text: string,
  patch: Record<string, unknown>,
  prompt?: string,
) {
  const { doc, match } = parts(text);
  const eol = match[1]!.endsWith("\r\n") ? "\r\n" : "\n";
  let changed = false;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      changed = doc.delete(key) || changed;
      continue;
    }
    if (JSON.stringify(doc.get(key, true)) === JSON.stringify(value)) continue;
    doc.set(key, doc.createNode(value));
    changed = true;
  }
  const yaml = changed
    ? formatEdit(match[2]!, doc.toString({ lineWidth: 0 }))
    : match[2]!;
  return (
    match[1] +
    yaml +
    match[3] +
    (prompt === undefined || prompt === match[4]!.trim()
      ? match[4]
      : eol + prompt.replace(/\r?\n/g, eol) + eol)
  );
}
