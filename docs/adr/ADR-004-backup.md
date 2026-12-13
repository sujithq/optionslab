# ADR-004: Versioned JSON backups

**Status:** Accepted

## Decision

Use a complete, application-independent, schema-versioned JSON format. The MVP
supports full replacement after strict Zod validation and explicit confirmation.
Current exports use schema v2; supported v0 and v1 files migrate forward before
validation. Backup structure is independent from the Dexie database version.

## Rationale

A simple portable file supports user-controlled storage, cross-browser restore,
and future migrations without a cloud dependency.

## Consequences

Imports are untrusted. Inconsistent data must fail atomically, and downloaded
files cannot be treated as proof of external retention. Currency and quote
provenance are validated alongside the ledger, references, and derived
projections so manual observation history survives restore without becoming
market-data authority or crossing portfolio boundaries.
