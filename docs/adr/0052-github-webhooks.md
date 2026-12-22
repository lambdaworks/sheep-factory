# 0052 Verify GitHub webhooks and leave the relay to the owner

Accepted on 2026-12-22 for [Phase 41](../plans/41-events.md). Extends [ADR 0045](0045-local-events.md).

## Context

A GitHub webhook can reach a Mac through a relay, a tunnel or another service. Each of these can read, delay, repeat or alter a request. GitHub signs the body with a shared secret. It does not sign the event name or the delivery ID, which arrive as headers. A redelivery reuses the original delivery ID.

## Decision

Keep the transport outside the trusted boundary. `webhook receive` takes one request envelope on stdin and performs every check locally. The owner chooses, builds and hosts the relay, for example with an agent in Herdr. Publish a [relay contract](../webhook-relay.md), a setup prompt and a local delivery script instead of a hosted service.

Return status 65 only when resending the same request cannot help. Return 75 when no decision was made. A relay keeps the request for every status other than 0 and 65, because Node also exits with 1 when it crashes.

Accept only `authMode: signature` with `signatureScheme: github`. Compare the SHA-256 signature in constant time over the exact bytes before parsing. Report one message for every authentication failure.

Derive the event identity from signed bytes. Require the body to have the shape of the event in the header, and use the body digest as the delivery ID. Record the sender's ID to trace a delivery and to refuse its reuse with another body.

Support pull requests, issues and pushes. Name events `<event>_<action>`, which matches the existing editor preset. Expose a fixed set of top-level scalar filters for each event. An unknown event or filter is a warning on the file and blocks authorization of that trigger.

Store secrets as owner-only files outside the database, because backups copy the database. Worker sandboxes cannot read the private store. Use the event ledger, grants and coordinator from ADR 0045.

## Consequences

A compromised transport can drop or delay events. It cannot forge one, change its type or start a second run. Two separate GitHub events with byte-identical bodies count as one.

The owner is responsible for the relay's uptime, cost and privacy. Events are lost if the relay loses them.

A restored store or a new Mac needs the secret again. A factory with a GitHub trigger but no GitHub source keeps its earlier revision digest and warning. Other authentication modes stay blocked at import.
