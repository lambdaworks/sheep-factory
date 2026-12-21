import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function herdrMachines() {
  try {
    const binary =
      [
        join(homedir(), ".local/bin/herdr"),
        "/opt/homebrew/bin/herdr",
        "/usr/local/bin/herdr",
      ].find((path) => existsSync(path)) ?? "herdr";
    const profiles = JSON.parse(
      execFileSync(binary, ["machine", "list", "--json"], {
        encoding: "utf8",
        timeout: 3000,
        maxBuffer: 256 * 1024,
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
    if (!Array.isArray(profiles)) return [];
    return profiles.flatMap((profile: Record<string, unknown>) => {
      const id = profile?.id;
      const target = profile?.target;
      return typeof id === "string" &&
        typeof target === "string" &&
        typeof profile.label === "string" &&
        typeof profile.enabled === "boolean"
        ? [{ id, target, label: profile.label, enabled: profile.enabled }]
        : [];
    });
  } catch {
    return [];
  }
}
