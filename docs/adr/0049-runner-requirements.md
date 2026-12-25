# 0049 Check one machine for the entire delivery

Accepted 2026-12-22 for [Phase 44](../plans/44-runners.md). [0060](0060-cursor-hooks.md) replaces its before-write policies and the refusal to run hook programs. Extends [the trust boundary](0005-trust.md) and [routing and sessions](0046-blueprint-routing.md).

## Context

A worker can declare a runner or inherit the factory default. Different branches can require different capabilities. Moving a live delivery would require transferring its worktree, session identity, evidence and local grants. A machine name alone says little about its ability to enforce a policy.

## Decision

Use the existing Herdr inventory, checkout enrollment and delivery queue. The origin checks the complete reachable worker set against each destination. A direct report checks its selected worker. The destination repeats admission against the pinned revision and commit before creating work. It checks again at each stage. The original machine owns checks, review, recovery and rework.

Pin the execution adapter in revisions that declare runners or use hooks. Keep the original digest for revisions without these features. A compatible busy host remains eligible for queueing. An owner-selected host stays selected until the owner changes it. Existing reconciliation rules apply to ambiguous launches.

Start with the [native capability table](../specs/02-runtime.md#runner-and-hook-requirements). Trust the owner-selected factory and base commit for declarative restrictions. Read bounded Git blobs and evaluate them in the coordinator before applying a proposed patch. Hook declarations can only restrict an existing permission. Refuse setup scripts, arbitrary hook programs and unsupported grants.

## Consequences

A portable runner can validate on a machine that cannot launch it. Machines report ordered results for the same pinned worker set. Older bridges without the checks cannot receive a policy-bound placement. The bridge needs no hook text, setup commands or registry credentials. Enabling another platform or event requires isolation and delivery tests for that adapter.
