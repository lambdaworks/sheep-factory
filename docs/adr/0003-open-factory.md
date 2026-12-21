# ADR 0003. Implement a versioned Open Factory profile

Accepted in [iteration 03](../plans/03-import.md) on 2026-12-16.

## Context

Teams need portable workflows. The upstream format describes more capabilities than a local adapter can guarantee.

## Decision

Pin Open Factory 0.2.0 schemas and validate the resolved tree before dispatch. Document a positive support list. Put portable metadata under x-herdr and keep machine permissions outside the tree.

## Alternatives considered

A private workflow language duplicates upstream work. Pretending to support every valid declaration risks silently dropping required controls.

## Consequences

A valid upstream tree can be ineligible locally. Add capabilities only with conformance fixtures. Review this record before changing the supported version.

[ADR 0039](0039-factory-compatibility.md) extends this profile with source inspection and separate execution checks.

## Affected specifications

[Factory configuration and compatibility](../specs/04-factory.md)
