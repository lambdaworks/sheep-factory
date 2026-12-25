import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { workspace } from "../support/checkout.ts";
import { seed } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import { beforeWrite } from "../../src/delivery/policy.ts";

const mac = { skip: process.platform !== "darwin" };
const write = { path: "notes.md", content: "Hello", executable: false };
const remove = { path: "reminders.mjs", content: null, executable: false };

function fixture(t: TestContext) {
  const { root } = workspace(t);
  const project = join(realpathSync(root), "project");
  seed(project, { factory: true });
  const folder = join(project, ".cursor");
  mkdirSync(join(folder, "hooks"), { recursive: true });
  return {
    root,
    project,
    folder,
    run(
      list: object[],
      {
        strict = false,
        onAsk = "deny" as "deny" | "fail_run",
        edits = [write] as (typeof write | typeof remove)[],
      } = {},
    ) {
      writeFileSync(
        join(folder, "hooks.json"),
        JSON.stringify({ version: 1, hooks: { preToolUse: list } }),
      );
      git(project, "add", ".");
      git(project, "commit", "--allow-empty", "-qm", "Hooks");
      return beforeWrite(
        [
          {
            origin: "factory",
            format: "cursor",
            path: ".cursor",
            strict,
            onAsk,
            allowDeferred: false,
          },
        ],
        project,
        git(project, "rev-parse", "HEAD"),
        project,
        edits,
        { id: "run", worker: "builder", model: "example", attempt: 1 },
      );
    },
  };
}
const outcomes = (r: ReturnType<typeof beforeWrite>) =>
  r.events.map((e) => e.outcome);

test("a hook script reads the proposed change and can deny it", mac, (t) => {
  const { folder, run } = fixture(t);
  writeFileSync(
    join(folder, "hooks/guard.mjs"),
    `import { readFileSync } from "node:fs";
import { relative } from "node:path";
const input = JSON.parse(readFileSync(0, "utf8"));
const path = relative(input.cwd, input.tool_input.file_path);
const deny =
  input.hook_event_name !== "preToolUse" ||
  input.user_email !== null ||
  input.workspace_roots[0] !== process.cwd() ||
  input.tool_input.content === "blocked" ||
  path === "reminders.mjs";
console.log(JSON.stringify({ permission: deny ? "deny" : "allow", user_message: input.tool_name + " " + path }));
`,
  );
  const guard = { command: "node .cursor/hooks/guard.mjs" };
  const allowed = run([guard]);
  assert.equal(allowed.reason, undefined);
  assert.deepEqual(outcomes(allowed), ["allowed"]);
  const content = run([guard], { edits: [{ ...write, content: "blocked" }] });
  assert.match(content.reason!, /denied.*Write notes\.md/);
  assert.equal(content.fail, false);
  const deleted = run([guard], { edits: [write, remove] });
  assert.deepEqual(outcomes(deleted), ["allowed", "denied"]);
  assert.match(deleted.reason!, /Delete reminders\.mjs/);
  const matched = run([{ ...guard, matcher: "Write" }], { edits: [remove] });
  assert.deepEqual(outcomes(matched), []);
});

test(
  "exit codes, bad output and timeouts follow strict and failClosed",
  mac,
  (t) => {
    const { run } = fixture(t);
    const cases: [object, string][] = [
      [{ command: "exit 1" }, "error"],
      [{ command: "echo nope" }, "error"],
      [{ command: 'echo \'{"permission":"maybe"}\'' }, "error"],
      [{ command: "sleep 5 & sleep 5", timeout: 0.3 }, "timeout"],
    ];
    for (const [entry, outcome] of cases) {
      const next = { command: "exit 0" };
      const loose = run([entry, next]);
      assert.deepEqual(outcomes(loose), [outcome, "allowed"]);
      assert.equal(loose.reason, undefined);
      assert.ok(run([entry, next], { strict: true }).reason);
      assert.ok(run([{ ...entry, failClosed: true }, next]).reason);
    }
    assert.deepEqual(
      outcomes(run([{ command: "exit 0" }, { command: "exit 2" }])),
      ["allowed", "denied"],
    );
    assert.ok(run([{ command: "exit 0", failClosed: true }]).reason);
    assert.match(
      run([{ command: "echo '{\"updated_input\":{}}'" }]).reason!,
      /cannot apply/,
    );
    const ask = [{ command: 'echo \'{"permission":"ask"}\'' }];
    assert.equal(run(ask).fail, false);
    assert.equal(run(ask, { onAsk: "fail_run" }).fail, true);
  },
);

test(
  "hooks cannot reach private files, the network or the checkout",
  mac,
  (t) => {
    const { root, project, folder, run } = fixture(t);
    const secret = join(root, "private.txt");
    writeFileSync(secret, "private");
    const escaped = join(root, "escaped");
    writeFileSync(
      join(folder, "hooks/probe.sh"),
      `cat > /dev/null
cat "${secret}" 2>/dev/null && exit 2
ls "${homedir()}" >/dev/null 2>&1 && exit 2
echo x 2>/dev/null > "${escaped}" && exit 2
echo x 2>/dev/null > .cursor/hooks.json && exit 2
/usr/bin/nc -z -w 1 127.0.0.1 ${"$"}PORT 2>/dev/null && exit 2
[ -n "${"$"}SHEEP_HOOK_SECRET" ] && exit 2
cat <<END > "${"$"}TMPDIR/note" || exit 2
temporary
END
exit 0
`,
    );
    process.env.SHEEP_HOOK_SECRET = "private";
    t.after(() => delete process.env.SHEEP_HOOK_SECRET);
    const result = run([
      {
        command: "PORT=22 /bin/bash .cursor/hooks/probe.sh",
        failClosed: false,
      },
    ]);
    assert.deepEqual(outcomes(result), ["allowed"], result.reason);
    assert.equal(existsSync(escaped), false);
    assert.equal(git(project, "status", "--porcelain"), "");
    assert.match(readFileSync(join(folder, "hooks.json"), "utf8"), /probe/);
  },
);
