# ADR 0039. Dispatch project runs across Herdr machines

Extends [ADR 0012](0012-machine.md) and [ADR 0038](0038-project-machines.md).
The implementation stages and remaining platform work are in [Iteration 36](../plans/36-remote-control.md).

## Context

An owner registers machines in Herdr and configures where each project is checked out. Herdr Desktop on the owner's Mac should distribute independent deliveries across those machines and provide one place to monitor and review them. The current SSH bridge exposes status and start for separately enrolled destinations. The panel reads cached summaries. The worker isolation code uses macOS facilities, so a reachable SSH server is insufficient to qualify as a Linux execution host.

## Proposed decision

Use the Desktop Core machine registry for machine discovery. Pin the permanent Core ID and SSH target so a rename preserves project mappings and a target change requires verification. Exclude temporary, custom transport and Herdr network entries. Each project lists its eligible runners, with an explicit remote checkout path and an enrollment for that checkout on each host. Verify the path on the destination during setup and pin the remote project ID and enrollment identity. Registering a machine in Herdr grants connectivity. Project enrollment grants Sheep Factory access. A registered host can show its readiness even when its platform, runtime or isolation is unsupported for execution.

Offer automatic placement and explicit machine selection in New run. Automatic placement uses only enabled project mappings that can start the requested base commit, factory revision, and task, with available capacity. The destination rechecks admission. When every compatible runner is busy, keep the run queued. Record the selected machine, project and request ID durably before sending the start. Move across runners only before submission or after a definitive destination response that nothing started. Reconcile an ambiguous start on its original host. All stages and rework for a dispatched delivery stay on that host.

Keep each remote checkout, jobs, credentials, artifacts and approval ledger on its execution host. The Mac presents one Work view with the machine and project on every remote run and decision. The destination checks that the configured factory revision and base are ready to run. A stale checkout or factory binding is visible and ineligible until brought up to date.

Use SSH for the first version on owner-administered machines, including cloud instances the owner administers. Verify the SSH host key and use a dedicated client key restricted on the server to a fixed Sheep Factory entry point. Disable terminal allocation and forwarding for that key. Run the endpoint under an unprivileged service account with access to explicitly enrolled project roots and its own Factory store. Use bounded, structured requests and validate them at the destination. Keep enrollment and revocation under destination administration. An enrollment identifier scopes requests and SSH authenticates the client.

Extend version 1 with advertised capabilities for optional run detail, decisions and control. The destination grants these together through a separate manage grant. A legacy enrollment grants only its original capabilities. Authenticate and recheck the grant on every request. The destination records the run, attempts and owner decisions in its existing delivery ledger.

Return a bounded projection of the selected run, its patch, checks and review findings. Fetch evidence on demand, render it as data and keep the canonical evidence on the execution host. Bind every decision to the host, project, run, attempt version, gate and both evidence digests. The destination reuses the delivery engine and validates that the reviewed evidence is current. Acceptance retains a branch on that host. Reconcile a lost reply using the original request and receipt on the same host. Disable mutations while disconnected and show the last known status with its age.

The worker runs separately from the service account's controller authority. Restrict filesystem, process, IPC and network access through an enforced platform profile. Keep destination credentials out of offline checks and expose only the credential required by an authorized model stage. macOS uses the existing adapter. Linux uses a non-setuid Bubblewrap profile for offline execution. A Linux model worker needs a separate credential and egress profile. Qualify additional platforms individually.

## Trust boundary

The owner trusts the execution host administrator with project code, run evidence and the destination's worker credentials. A host administrator can alter execution or fabricate evidence. Third-party shared workers, unattended provisioning, inbound agent connections and access across user accounts need a separate trust design.

[Implementation plan](../plans/36-remote-control.md) · [Remote execution specification](../specs/09-expansion.md)
