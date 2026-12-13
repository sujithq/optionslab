# ADR-004: Versioned JSON backups

**Status:** Accepted

## Decision

Use a complete, application-independent, schema-versioned JSON format. The MVP
supports full replacement after strict Zod validation and explicit confirmation.

## Rationale

A simple portable file supports user-controlled storage, cross-browser restore,
and future migrations without a cloud dependency.

## Consequences

Imports are untrusted. Inconsistent data must fail atomically, and downloaded
files cannot be treated as proof of external retention.
