import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    inbox: { type: "string" },
    repository: { type: "string", default: "example/reminders" },
    base: { type: "string", default: "main" },
  },
});
if (!values.inbox) {
  console.error(
    "Use --inbox DIR [--repository OWNER/NAME] [--base BRANCH] with the secret on stdin.",
  );
  process.exit(2);
}
const secret = readFileSync(0, "utf8").replace(/\r?\n$/, "");
const id = randomUUID();
const body = Buffer.from(
  JSON.stringify({
    action: "opened",
    number: 1,
    pull_request: {
      number: 1,
      node_id: id,
      user: { login: "sample" },
      base: { ref: values.base },
      head: { ref: "sample" },
      draft: false,
      merged: false,
    },
    repository: { full_name: values.repository },
    sender: { login: "sample" },
  }),
);
const request = {
  headers: {
    "Content-Type": "application/json",
    "X-GitHub-Event": "pull_request",
    "X-GitHub-Delivery": id,
    "X-Hub-Signature-256":
      "sha256=" + createHmac("sha256", secret).update(body).digest("hex"),
  },
  body: body.toString("base64"),
};
const inbox = resolve(values.inbox);
mkdirSync(inbox, { recursive: true, mode: 0o700 });
const name = Date.now() + "-" + id + ".json";
const staged = join(inbox, "." + name);
writeFileSync(staged, JSON.stringify(request), { flag: "wx", mode: 0o600 });
renameSync(staged, join(inbox, name));
console.log(name);
