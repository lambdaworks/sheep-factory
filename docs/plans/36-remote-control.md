# Iteration 36. Run projects across Herdr machines

[Documentation](../README.md) · Requires [12 Reconnect to a remote run](12-remote.md) and [34 Setup and projects](34-setup-projects.md)

See [ADR 0039](../adr/0039-remote-control.md) for the trust model.

## Scope

An owner registers machines in Herdr. In Sheep Factory, the owner selects machines for a project and configures its checkout path on each. When starting work, the owner can pick a machine or let Sheep Factory place each run on a compatible machine with capacity. The panel shows work from all of the project's runners and supports inspection, cancellation, rework, acceptance and discard. Each action identifies the destination. A dispatched run keeps going if the Mac closes Desktop or loses its connection.

Start with existing checkouts prepared to run the project's requested commit and factory revision. The runner retains the accepted branch. Provisioning remote checkouts, synchronizing source and factory revisions, and managing schedules across machines are separate milestones.

## Implementation order

1. Verify the Herdr machine inventory interface available to Desktop. Reference its stable machine identifiers and preserve existing Sheep Factory enrollments. Add explicit project mappings and report checkout, factory and runner readiness through the restricted endpoint.
2. Add project queueing and placement. Record assignments before dispatch and use destination admission and receipts. Overlay fresh capacity on the project mappings so a busy machine does not block work on other eligible machines.
3. Add remote run detail and control through the existing delivery engine. Reuse receipt and gate validation. Show all mapped machines' runs in Desktop Work and identify the destination in the review footer. Ignore late responses for a deselected destination.
4. Qualify each runner profile with the same protocol and the [execution and recovery contract](../specs/02-runtime.md). The Linux offline profile passed on Debian Bookworm ARM64. The model profile runs on macOS only. Codex on Linux and additional platform configurations remain unsupported.

## Acceptance checks

- [x] Register a macOS host and a Linux host once in Herdr. Configure the same project at distinct checkout paths on both. Renaming a machine preserves the mapping. Replacing its identity invalidates the mapping until verified again.
- [x] With one available project slot on each runner, submit two independent runs and observe one on each. If all compatible slots are occupied, queue the next run. A manual choice stays on its chosen machine. An incompatible factory revision, disabled mapping, unsupported platform or failed isolation probe is ineligible.
- [x] The dedicated key reaches only the fixed bridge. Revoked credentials and revoked project capabilities fail on the next request.
- [x] Start on each host, close the Mac client, reconnect and find one delivery on the original host. Lose a reply after commit while another runner is available and prove that the run stays assigned to its original host. Retry and verify one job, decision and branch.
- [x] Review a patch from the Mac, request rework, and accept the updated evidence. Reject an approval against the previous candidate. Verify that the branch exists on the selected runner and that its original checkout remains clean.
- [x] Disconnect during review. Show stale status and disable writes. Replace an enrollment or switch projects while a reply is in flight and verify that it cannot populate the new selection.
- [x] Exercise private host files, owner and control sockets, forbidden subprocesses, and outbound connections from the offline worker profile. Verify that the designated model profile has only its required filesystem, credential and network access.
- [x] Run the local suite, then demonstrate Mac-to-Mac and Mac-to-Linux delivery with disposable projects and separate stores. Record the platform, runtime and isolation configuration used for each demonstration.

## Verified on 2026-12-19

- `npm run verify` passed 197 offline tests. `npm run test:live` passed six checks, including placement across two isolated macOS runner processes, lost start and approval replies, stale-gate rejection and remote rework.
- The existing isolated Desktop delivery test passed from setup through rework and acceptance.
- The updated SSH exercise passed from macOS to an ARM64 Debian Bookworm runner with Node 26.8.1, Herdr Core 0.1.23 and Bubblewrap. It used an isolated Herdr inventory, distinct checkout paths, a pinned SSH host key and automatic placement. The client recovered one run following a lost reply, observed the same terminal twice, reviewed test evidence and accepted the branch on Linux.
- A second key restricted to the bridge exercised the same endpoint. SSH rejected an arbitrary command and the revoked project grant denied further requests.
- The SSH exercise also passed from macOS to a separate physical Apple Silicon MacBook with Node 26.8.1, a temporary Herdr Core 0.1.23 session and Apple Git 2.50.1. The destination recorded one delivery through scope, build, regression, check and review, then accepted the patch. The regression failed on the original code and the checks passed on the candidate. SSH latency closed the live observation window, so the MacBook rerun verified the same recorded check terminal and execution ID across two independent connections.
- Both SSH exercises used the offline reminders fixture. The Linux model profile remains open.

## Verified on 2026-12-22

One client controlled a physical Apple Silicon Mac and a Linux container in the same run. `test/live/runners-live.ts` covers every check below and passed 10 of 10.

| Host | Platform | Runtime | Isolation |
| --- | --- | --- | --- |
| Mac mini | macOS, Darwin 25.5.0, ARM64 | Node 25.8.1, Herdr Core 0.1.16 | `sandbox-exec` |
| Container on the client Mac | Debian Bookworm, ARM64 | Node 26.15.1, Herdr Core 0.1.23 | Non-setuid Bubblewrap |

- **Mapping:** both hosts used different checkout paths. A renamed machine kept its mapping. A replaced machine identity was ineligible until configured again.
- **Placement:** two runs went to different hosts and a third waited for capacity. A manual choice waited for its own machine. A different commit, a different factory revision, a disabled machine and a Codex run on Linux were never sent. Making Bubblewrap setuid on Linux removed the `demo` adapter from the runner's status until it was restored. That probe was a separate manual check.
- **Key:** a temporary key restricted to the bridge could not run a command, open a terminal or forward a port. Revoking the grant and removing the key each blocked the next request.
- **Recovery:** the client lost a start reply while the other host was free. After the client reopened its store, the run was still on its original host. Lost start and approval replies left one delivery, one decision and one branch.
- **Review:** each host completed rework and acceptance and rejected an approval for the previous candidate. The branch existed only on the runner and its checkout stayed clean.
- **Disconnects:** an outage during review gave a stale status with no write capabilities. A late reply did not fill a replaced enrollment. `test/integration/remote-review-panel.test.ts` covers the panel, including a project switch while a reply is in flight.
- **Isolation:** offline workers on both hosts could not read SSH keys, the store or the checkout, write to the store, start a process, or reach the Core socket, local SSH or the internet. The macOS model profile could reach port 443 only. Its access to the login folder is covered by `test/integration/isolation.test.ts`.

The test used a private copy of the Herdr machine list, so it did not edit the owner's list. The Linux host was a container, not a separate computer. No model was called.
