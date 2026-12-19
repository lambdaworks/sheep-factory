// Types for the generated mod/check.js. See src/panel/schema-check.ts.
import type { Issue } from "../src/panel/schema-check.ts";

export function checkFile(path: string, text: string): Issue[];
export function blueprintOffset(text: string): number | null;
export { completeYaml } from "../src/panel/completion.ts";
