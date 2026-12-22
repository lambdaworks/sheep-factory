import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { isScalar, parseDocument } from "yaml";
import { readObject } from "../storage/artifacts.ts";
import { requireState } from "../delivery/git.ts";
import { canonical } from "../factory/profile.ts";
import { resolveFactory } from "../factory/resolve.ts";
import { frozenSources, showFactory } from "../factory/revisions.ts";
import type { Store } from "../storage/store.ts";

export const nextThreshold = (base: number) =>
  Math.min(10, Number((base + 0.3).toFixed(10)));

export function thresholdCandidate(store: Store, revision: string) {
  return resolveThreshold(store, revision).change;
}

export function resolveThreshold(store: Store, revision: string) {
  const { manifest: base } = showFactory(store, revision);
  const threshold = base.settings.shadowThreshold;
  requireState(
    threshold !== undefined && threshold < 10,
    "The pinned threshold cannot be raised.",
  );
  const target = nextThreshold(threshold);
  requireState(target > threshold, "Choose a baseline below 10.");
  const dir = mkdtempSync(join(tmpdir(), "herdr-proposal-"));
  try {
    let patch = "";
    for (const file of base.files) {
      const path = resolve(dir, file.path);
      requireState(path.startsWith(dir + sep), "Invalid pinned factory path.");
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      let bytes = readObject(store.root, file.digest);
      if (file.path === "factory.yaml") {
        const text = bytes.toString("utf8");
        const scalar = parseDocument(text).getIn(
          ["x-herdr", "shadowThreshold"],
          true,
        );
        requireState(
          isScalar(scalar) && scalar.value === threshold && scalar.range,
          "Expected one pinned numeric shadow threshold.",
        );
        const [start, end] = scalar.range;
        const line = text.slice(0, start).split("\n").length;
        const replacement = text.slice(0, start) + target + text.slice(end);
        const getLine = (s: string) => s.split("\n")[line - 1]!.trimEnd();
        patch = [
          "--- a/factory.yaml",
          "+++ b/factory.yaml",
          `@@ -${line} +${line} @@`,
          "-" + getLine(text),
          "+" + getLine(replacement),
          "",
        ].join("\n");
        bytes = Buffer.from(replacement);
      }
      writeFileSync(path, bytes, { mode: 0o600, flag: "wx" });
    }
    const resolved = resolveFactory(dir, frozenSources(store, revision));
    const { manifest, revision: candidate } = resolved;
    const expected = {
      ...base,
      sourceDigest: manifest.sourceDigest,
      files: manifest.files,
      ...(base.components
        ? {
            components: {
              ...base.components,
              effective: base.components.effective.map((file) =>
                file.path === "factory.yaml"
                  ? manifest.components?.effective.find(
                      (f) => f.path === file.path,
                    )
                  : file,
              ),
            },
          }
        : {}),
      settings: { ...base.settings, shadowThreshold: target },
    };
    requireState(
      patch && canonical(expected) === canonical(manifest),
      "Candidate changed more than the threshold.",
    );
    return { resolved, change: { base: threshold, target, patch, candidate } };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
