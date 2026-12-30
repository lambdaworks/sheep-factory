import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { seed } from "../../src/delivery/demo.ts";
import { currentArtifacts } from "../../src/delivery/artifacts.ts";
import { create, decide } from "../../src/delivery/engine.ts";
import { freeze, git } from "../../src/delivery/git.ts";
import {
  load,
  openGate,
  save,
  verifyEvidence,
} from "../../src/delivery/records.ts";
import { consume, prepare } from "../../src/delivery/stages.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { panelArtifact } from "../../src/panel/artifact.ts";
import { marker, signature } from "../../src/panel/install.ts";
import { detail } from "../../src/panel/snapshot.ts";
import { localCore } from "../support/core.ts";
import { workspace } from "../support/checkout.ts";
import { screenshot, samplePng } from "../support/screenshot.ts";

const card =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#123456"/></svg>';
const artifact = (name: string, type: string, source: string) => ({
  name,
  type,
  source,
  description: "How " + name + " looks",
});

test("patch previews read only changed PNGs from the reviewed tree", (t) => {
  const { root, open } = workspace(t);
  const project = join(root, "project");
  seed(project, { factory: true });
  const image = Buffer.from(samplePng, "base64");
  writeFileSync(join(project, "unchanged.png"), image);
  git(project, "add", "unchanged.png");
  git(project, "commit", "-qm", "Base image");
  const store = open(project);
  importFactory(store, resolveFactory(join(project, ".factory")), true);
  create(store, "card");
  const r = load(store, "card");
  const name = "Final card.png";
  writeFileSync(join(r.work, name), image);
  writeFileSync(join(r.work, "bad.png"), "not a PNG");
  r.candidate = freeze(r.work, r.base, 1, [name, "bad.png"]);
  save(store, r, "build_completed");
  writeFileSync(join(r.work, name), "later edit");
  const home = join(root, "home");
  const panel = join(home, "mods/sheep-factory");
  mkdirSync(panel, { recursive: true });
  writeFileSync(join(panel, marker), signature);
  const read = (path: string, digest = r.candidate!.digest) =>
    panelArtifact(
      store,
      JSON.stringify({
        runId: r.runId,
        home,
        id: "patch:" + digest + ":" + path,
      }),
    ) as { path: string; width: number; height: number };
  const preview = read(name);
  assert.deepEqual([preview.width, preview.height], [2, 3]);
  assert.deepEqual(readFileSync(join(home, preview.path)), image);
  assert.throws(() => read(name, "0".repeat(64)));
  for (const path of [
    "bad.png",
    "unchanged.png",
    "../" + name,
    "reminders.mjs",
  ])
    assert.throws(() => read(path));
});

test("artifacts stay with the run, reach review and are bound to its evidence", (t) => {
  const { root: base, open } = workspace(t);
  const root = join(base, "project");
  seed(root, { factory: true });
  const store = open(root);
  importFactory(store, resolveFactory(join(root, ".factory")), true);
  const { core } = localCore();
  create(store, "fix");
  const step = (
    change?: (payload: Record<string, unknown>, directory: string) => void,
  ) => {
    const run = load(store, "fix");
    const job = prepare(store, run);
    const context = JSON.parse(
      readFileSync(join(job.directory, "input.json"), "utf8"),
    ).context;
    core.launch(job);
    const path = join(job.directory, "result.json");
    const output = JSON.parse(readFileSync(path, "utf8"));
    change?.(output.payload, job.directory);
    writeFileSync(path, JSON.stringify(output));
    consume(store, run, job);
    return context;
  };
  while (load(store, "fix").stage !== "build") step();
  step((payload, directory) => {
    payload.artifacts = [
      artifact("Card", "svg", card),
      artifact("Flow", "mermaid", "flowchart LR\n  A --> B"),
      artifact("Plan", "mermaid", "gantt\n  title Rollout"),
      screenshot(directory),
    ];
  });
  let context: Record<string, any> = {};
  while (load(store, "fix").state === "running") context = step();
  assert.deepEqual(
    context.artifacts.map((item: { name: string }) => item.name),
    ["Card", "Flow", "Plan", "Card"],
  );
  assert.equal(context.artifacts[0].source, card);

  const run = load(store, "fix");
  assert.equal(run.state, "await_owner");
  verifyEvidence(store, run);
  assert.doesNotMatch(run.candidate!.diff, /#123456/);
  assert.equal(detail(store, "fix").coordinated, false);
  const shown = detail(store, "fix").artifacts;
  assert.equal(shown.length, 4);
  assert.ok(shown.every((item) => !item.asked && !("source" in item)));

  const home = join(base, "home");
  const panel = join(home, "mods/sheep-factory");
  const read = (id: string, extra = {}) =>
    panelArtifact(
      store,
      JSON.stringify({ runId: "fix", id, home, ...extra }),
    ) as Record<string, any>;
  mkdirSync(panel, { recursive: true });
  assert.throws(() => read(shown[0]!.id));
  assert.ok(!existsSync(join(home, "data")));
  writeFileSync(join(panel, marker), signature);
  const drawn = read(shown[0]!.id);
  assert.deepEqual([drawn.width, drawn.height, drawn.source], [40, 20, card]);
  assert.match(readFileSync(join(home, drawn.path), "utf8"), /#123456/);
  assert.equal(read(shown[0]!.id).path, drawn.path);
  assert.match(read(shown[1]!.id).path, /\.svg$/);
  const unsupported = read(shown[2]!.id);
  assert.match(unsupported.reason, /not supported/);
  assert.equal(unsupported.source, "gantt\n  title Rollout");
  assert.throws(() => read("build:9"), /no longer available/);

  const target = join(base, "copies");
  mkdirSync(target);
  const png = read(shown[3]!.id);
  assert.equal(png.source, undefined);
  assert.match(png.path, /\.png$/);
  assert.equal(read(shown[3]!.id, { target }).saved, "Card.png");
  assert.equal(
    readFileSync(join(target, "Card.png")).toString("base64"),
    samplePng,
  );
  for (const [i, name] of ["Card.svg", "Card 2.svg"].entries()) {
    assert.equal(read(shown[0]!.id, { target }).saved, name, String(i));
  }
  assert.equal(read(shown[2]!.id, { target }).saved, "Plan.mmd");
  assert.deepEqual(readdirSync(target).sort(), [
    "Card 2.svg",
    "Card.png",
    "Card.svg",
    "Plan.mmd",
  ]);

  const changed = structuredClone(run);
  changed.evidence.build = run.evidence.review!;
  assert.throws(() => verifyEvidence(store, changed), /Stale evidence/);
  openGate(changed);
  assert.notEqual(changed.gate!.evidenceDigest, run.gate!.evidenceDigest);

  decide(
    store,
    "fix",
    run.gate!,
    "rework",
    "Try again",
    run.version,
    undefined,
    "defect",
  );
  assert.deepEqual(currentArtifacts(load(store, "fix")), []);
  while (load(store, "fix").state === "running") step();
  const second = load(store, "fix");
  assert.equal(detail(store, "fix").artifacts.length, 0);
  const done = decide(store, "fix", second.gate!, "accept", "");
  assert.equal(done.state, "accepted");
  assert.doesNotMatch(
    git(root, "ls-tree", "-r", "--name-only", done.branch!),
    /Card|Flow|\.svg/,
  );
});

test("a stage result over the artifact limit is refused", (t) => {
  const { root: base, open } = workspace(t);
  const root = join(base, "project");
  seed(root, { factory: true });
  const store = open(root);
  importFactory(store, resolveFactory(join(root, ".factory")), true);
  const { core } = localCore();
  create(store, "fix");
  while (load(store, "fix").stage !== "build") {
    const run = load(store, "fix");
    const job = prepare(store, run);
    core.launch(job);
    consume(store, run, job);
  }
  const run = load(store, "fix");
  const job = prepare(store, run);
  core.launch(job);
  const path = join(job.directory, "result.json");
  const output = JSON.parse(readFileSync(path, "utf8"));
  output.payload.artifacts = Array.from({ length: 5 }, () =>
    artifact("Card", "svg", card),
  );
  writeFileSync(path, JSON.stringify(output));
  assert.throws(() => consume(store, run, job), /Invalid stage output/);
  output.payload.artifacts = [artifact("Fake", "png", "image-1")];
  writeFileSync(path, JSON.stringify(output));
  assert.throws(() => consume(store, run, job), /tool response/);
});
