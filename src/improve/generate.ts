import { buildIndex } from "../factory/profile.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { transaction } from "../storage/database.ts";
import { readObject } from "../storage/artifacts.ts";
import { id } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import {
  frozenSources,
  registerRevision,
  showFactory,
} from "../factory/revisions.ts";
import { resolveFactory } from "../factory/resolve.ts";
import { requireState } from "../delivery/git.ts";
import { improve } from "./project.ts";
import { runBenchmark } from "../benchmark/project.ts";

import { policy } from "./policy.ts";

export function suggestions(store: Store) {
  const review = improve(store);
  if (!review.activeRevision) return [];
  const { manifest } = showFactory(store);
  const patterns = review.patterns.filter((p) => !p.suppressed && p.automatic);
  return (manifest.benchmarks ?? []).flatMap((suite) => {
    if (suite.configurations) return [];
    const discovery = suite.config.discovery;
    const items = patterns.map((p) => ({
      source: p.patternId,
      reason: p.reason,
      support: p.support,
    }));
    if (discovery.length)
      items.push({
        source: "suite",
        reason: discovery.map((c) => c.prompt).join(" "),
        support: discovery.map((c) => c.id),
      });
    return items.map(({ source, reason, support }) => {
      const { kind, instruction } = policy(reason);
      return { suite: suite.id, source, support, kind, instruction };
    });
  });
}
export function generate(
  store: Store,
  suite: string,
  source: string,
  target: string,
) {
  return transaction(store.db, () => {
    const suggestion = suggestions(store).find(
      (s) => s.suite === suite && s.source === source,
    );
    requireState(
      suggestion,
      "Select an available discovery pattern or a suite with discovery cases.",
    );
    const { revision, manifest } = showFactory(store);
    const stage =
        manifest.blueprint.stages[buildIndex(manifest.blueprint.stages)]!,
      builder = manifest.workers[stage.worker]!;
    const file =
      target === "worker" ? builder.file : builder.skills[id(target)];
    requireState(
      file &&
        !manifest.components?.origins.some((o) => o.file === file) &&
        (target === "worker" ||
          file.startsWith("workers/" + stage.worker + "/skills/")),
      "Choose worker or an existing builder-scoped skill name.",
    );
    const directory = mkdtempSync(join(tmpdir(), "hf-instruction-"));
    try {
      for (const item of manifest.files) {
        const path = resolve(directory, item.path);
        requireState(path.startsWith(directory + sep), "Invalid pinned path.");
        mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
        let bytes = readObject(store.root, item.digest);
        if (item.path === file) {
          requireState(
            !bytes.includes(suggestion.instruction),
            "This instruction is already present.",
          );
          bytes = Buffer.concat([
            bytes,
            Buffer.from("\n" + suggestion.instruction + "\n"),
          ]);
        }
        writeFileSync(path, bytes, { flag: "wx", mode: 0o600 });
      }
      const resolved = resolveFactory(
        directory,
        frozenSources(store, revision),
      );
      registerRevision(store, resolved, new Date().toISOString());
      const record = {
        ...suggestion,
        baseline: revision,
        candidate: resolved.revision,
        file,
      };
      store.db
        .prepare("INSERT OR IGNORE INTO generated_changes VALUES(?,?,?,?,?)")
        .run(
          store.projectId,
          revision,
          resolved.revision,
          source,
          JSON.stringify(record),
        );
      return record;
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });
}
export async function experiment(store: Store, args: string[]) {
  const [key, suite, source, target = "worker"] = args;
  requireState(
    args.length >= 3 && args.length <= 4,
    "Use improve experiment ID SUITE SOURCE [worker|SKILL].",
  );
  id(key);
  const draft = generate(store, id(suite), id(source), target);
  const result = await runBenchmark(
    store,
    key!,
    suite!,
    draft.candidate,
    draft.baseline,
  );
  return { draft, experiment: result.id, report: result.report };
}
