# 0002: Free Render hosting with an encrypted GitHub backup

- Status: Accepted
- Date: 2026-12-04

## Context
No revenue yet; Render's free plan has no persistent disk and sleeps after 15 minutes.

## Decision
- Run on Render free (Docker, `render.yaml`), domain hirewith.whhoohh.com.
- The JSON DB and each resume are AES-256-GCM encrypted (key `HIRING_BACKUP_KEY`) and pushed to the private repo `whhoohh/whhoohh-hiring-data` after writes (debounced), restored on boot, flushed on SIGTERM. The newest instance owns the data (handover window).
- `.github/workflows/keepalive.yml` pings every 14 minutes, 08:30-21:30 IST.

## Consequences
- The backup key is the only way to read the data: keep it in the password manager and Render. Losing it means losing all data.
- Cold start ~1 minute outside the keep-alive window.
- Move to a paid always-on host with a real database once revenue justifies it; remove keepalive then.

## Alternatives considered
Paid Postgres from day one (cost); SQLite on a disk (no disk on free plan).
