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
4. Qualify each runner profile with the same protocol and the [execution and recovery contract](../specs/02-runtime.md). The Linux offline profile passed on Debian Bookworm ARM64. The model profile and additional platform configurations remain open.

## Acceptance checks

- [ ] Register a macOS host and a Linux host once in Herdr. Configure the same project at distinct checkout paths on both. Renaming a machine preserves the mapping. Replacing its identity invalidates the mapping until verified again.
- [ ] With one available project slot on each runner, submit two independent runs and observe one on each. If all compatible slots are occupied, queue the next run. A manual choice stays on its chosen machine. An incompatible factory revision, disabled mapping, unsupported platform or failed isolation probe is ineligible.
- [ ] The dedicated key reaches only the fixed bridge. Revoked credentials and revoked project capabilities fail on the next request.
- [ ] Start on each host, close the Mac client, reconnect and find one delivery on the original host. Lose a reply after commit while another runner is available and prove that the run stays assigned to its original host. Retry and verify one job, decision and branch.
- [ ] Review a patch from the Mac, request rework, and accept the updated evidence. Reject an approval against the previous candidate. Verify that the branch exists on the selected runner and that its original checkout remains clean.
- [ ] Disconnect during review. Show stale status and disable writes. Replace an enrollment or switch projects while a reply is in flight and verify that it cannot populate the new selection.
- [ ] Exercise private host files, owner and control sockets, forbidden subprocesses, and outbound connections from the offline worker profile. Verify that the designated model profile has only its required filesystem, credential and network access.
- [x] Run the local suite, then demonstrate Mac-to-Mac and Mac-to-Linux delivery with disposable projects and separate stores. Record the platform, runtime and isolation configuration used for each demonstration.

## Verified on 2026-12-19

- `npm run verify` passed 197 offline tests. `npm run test:live` passed six checks, including placement across two isolated macOS runner processes, lost start and approval replies, stale-gate rejection and remote rework.
- The existing isolated Desktop delivery test passed from setup through rework and acceptance.
- The updated SSH exercise passed from macOS to an ARM64 Debian Bookworm runner with Node 26.8.1, Herdr Core 0.1.23 and Bubblewrap. It used an isolated Herdr inventory, distinct checkout paths, a pinned SSH host key and automatic placement. The client recovered one run following a lost reply, observed the same terminal twice, reviewed test evidence and accepted the branch on Linux.
- A second key restricted to the bridge exercised the same endpoint. SSH rejected an arbitrary command and the revoked project grant denied further requests.
- The SSH exercise also passed from macOS to a separate physical Apple Silicon MacBook with Node 26.8.1, a temporary Herdr Core 0.1.23 session and Apple Git 2.50.1. The destination recorded one delivery through scope, build, regression, check and review, then accepted the patch. The regression failed on the original code and the checks passed on the candidate. SSH latency closed the live observation window, so the MacBook rerun verified the same recorded check terminal and execution ID across two independent connections.
- Both SSH exercises used the offline reminders fixture. The Linux model profile remains open.
