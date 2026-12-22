# Connect GitHub to this Mac

[Operating guide](operations.md#github-webhooks) · [Decision](adr/0052-github-webhooks.md)

Sheep Factory verifies GitHub requests and starts authorized automations. It does not include a relay. You choose how a request travels from GitHub to this Mac, and you own its hosting and uptime. A tunnel, a cloud queue or an existing server can all work.

## Try it without GitHub

First complete steps 1–4 of [GitHub webhooks](operations.md#github-webhooks). Set `cli` as described at the top of that guide and `factory` to the Sheep Factory folder. Run the rest from the target checkout.

```sh
inbox="$HOME/.local/state/sheep-factory-inbox"
node "$factory/examples/webhook-relay/sample.mjs" --inbox "$inbox" --repository owner/name < secret.txt
node "$cli" webhook receive github --dry-run < "$inbox"/*.json
```

The dry run lists the automations that match. **The next command delivers the sample. It can start a run and incur Codex charges if a matching trigger is authorized.**

```sh
node "$factory/examples/webhook-relay/deliver.mjs" --inbox "$inbox" --once
```

`deliver.mjs` passes each file in the inbox to `webhook receive`, oldest name first. It deletes delivered files, moves refused ones to `refused/` and retries the rest with a growing delay. Without `--once` it keeps running. Your relay only needs to put files in the inbox.

## Contract

**Request file.** One JSON object per request, named `*.json`. Start the name with the arrival time so files sort in order. Write it under a name that starts with a dot, then rename it, so a partial file is never read.

```json
{ "headers": { "X-GitHub-Event": "push" }, "body": "<base64>" }
```

- Include `Content-Type`, `X-GitHub-Event`, `X-GitHub-Delivery` and `X-Hub-Signature-256`. Header names must be unique, ignoring case.
- `body` is the exact bytes GitHub sent, in padded base64. Parsing and rewriting the JSON breaks the signature.
- The body limit is 1 MiB.

**Exit status of `webhook receive`.**

| Status | Meaning | Relay action |
| --- | --- | --- |
| 0 | Accepted, already received or ignored | Remove the request |
| 65 | Refused. Resending gives the same result. | Set it aside for inspection |
| Anything else | No decision was made | Keep it and retry later |

Status 65 covers a failed signature, a malformed or oversized request, a disabled source and an automation this Mac has not authorized. A missing secret, an inactive factory or a busy database gives another status, so the request is kept.

**Delivery.** Send each request at least once. Repeats are safe. Run `event tick` regularly to start an accepted event that was waiting for a free slot. `deliver.mjs` does this on every pass.

**Privacy.** Keep the webhook secret on this Mac and in GitHub. The relay never needs it. Request bodies can contain private code and names, so encrypt the connection, require credentials to read the queue, limit retention and keep bodies out of logs.

**GitHub's side.** Answer GitHub with a 2xx status as soon as the request is stored. GitHub does not resend a failed delivery by itself. You can redeliver one from the webhook settings for three days.

## Build it with an agent in Herdr

Start an agent in the target checkout and paste this prompt. Replace the two paths.

```text
Set up a relay that brings GitHub webhook requests to this Mac.

Read /path/to/sheep-factory/docs/webhook-relay.md first and follow its contract.
The target checkout is /path/to/checkout.

1. Ask me where to host the relay and which repository to connect. Compare a
   queue that this Mac polls with a tunnel. Explain the cost, what happens while
   the Mac is asleep, and who can read the requests.
2. Show me the plan. Get my approval before you create an account or cloud
   resource, spend money, open a tunnel, or change GitHub settings.
3. Build the relay outside the Sheep Factory folder. It stores each request
   unchanged and writes it to a private inbox folder on this Mac in the
   documented format. Do not change Sheep Factory.
4. Never ask me to paste the webhook secret into this chat, and never give it to
   the relay. Tell me which command to run to save it myself.
5. Test with synthetic requests: a normal request, the same one twice, a changed
   body, and a request received while the delivery script is stopped. Use
   --dry-run until I approve a real delivery, because it can start a paid run.
6. When I approve, start the delivery script from the target checkout:
   hc run --bg --name webhook-relay --outlive-parent --cwd /path/to/checkout \
     node /path/to/sheep-factory/examples/webhook-relay/deliver.mjs --inbox INBOX
7. Tell me how to check, stop and restart each part, and what you did not test.
```

`--outlive-parent` keeps the script running after the agent exits. Herdr does not rerun a program that was lost, for example after the Mac restarts. Start it again with the same command. Requests that are already in the inbox are kept.
