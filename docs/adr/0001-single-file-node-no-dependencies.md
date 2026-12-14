# 0001: One Node file, no npm dependencies

- Status: Accepted
- Date: 2026-12-02
- Decided by: Ravi (owner)

## Context
Hirewith had to go live in days for paying clients, run on a free host, and be maintainable by one person with AI help.

## Decision
The server is a single `server.js` using Node built-ins only (`http`, `crypto`, `zlib`, `fs`, global `fetch`). The UI is plain HTML/CSS/JS in `public/`. pdf.js is vendored in `public/vendor/pdfjs` (client-side PDF text). Tests use `node --test`.

## Consequences
- No supply-chain risk or dependency upgrades; boots in under a second; easy to deploy anywhere.
- `server.js` is large (~150 KB). New areas should be added as clearly commented sections; when a section exceeds ~1,500 lines or needs a database, split into modules under `src/` (still no deps) and record a new ADR.
- Feature patches are applied in place; there is no build step.

## Alternatives considered
Express/Next.js + Postgres: faster to extend later, but slower to ship and needs a paid DB on day one.

## Applies to
All code. Revisit when moving to the shared Whhoohh platform (ADR-0010).
