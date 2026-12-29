export const names = {
  codex: "Codex",
  "claude-code": "Claude Code",
  pi: "Pi",
  opencode: "OpenCode",
} as const;
export type HarnessType = keyof typeof names;
export const types = Object.keys(names) as HarnessType[];
export function supported(value: unknown): value is HarnessType {
  return typeof value === "string" && Object.hasOwn(names, value);
}
export const levels = {
  codex: ["minimal", "low", "medium", "high", "xhigh"],
  "claude-code": ["low", "medium", "high", "xhigh", "max"],
  pi: ["minimal", "low", "medium", "high", "xhigh", "max"],
  opencode: ["minimal", "low", "medium", "high", "xhigh"],
};
export function validModel(type: HarnessType, model: string) {
  if (type === "codex") return true;
  return (
    /^(?:openai\/)?[a-zA-Z0-9][\w.-]{0,159}$/.test(model) &&
    (!model.includes("/") || type !== "claude-code")
  );
}

export const signIn = {
  codex: "codex login",
  "claude-code": "claude auth login",
  pi: "pi auth login openai",
  opencode: "opencode auth login --provider openai",
};
const openai = ["gpt-5.4", "gpt-5.4-mini", "gpt-5.3-codex"];
export const suggestions = {
  codex: openai,
  "claude-code": ["claude-sonnet-4-6", "claude-opus-4-6", "claude-haiku-4-5"],
  pi: openai,
  opencode: openai,
};
