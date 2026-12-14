# Whhoohh Hiring (Hirewith)

Multi-company hiring workspace at https://hirewith.whhoohh.com. No dependencies, Node 18+.

**New here? Start with [CLAUDE.md](CLAUDE.md)**: operating rules, the 9 user journeys, ADRs, FEATs, playbooks, prompts and agent commands. Before formatting a machine, see [docs/HANDOVER.md](docs/HANDOVER.md).

| Folder | What |
|---|---|
| `docs/journeys/` | Onboard client → onboard JD → post → collect → communicate → shortlist → schedule → feedback → finalize |
| `docs/adr/` | Architecture Decision Records |
| `docs/features/` | FEATs: shipped catalog and planned specs (incl. HRMS integration) |
| `docs/playbooks/`, `docs/AGENT.md` | Runbooks for LinkedIn, WhatsApp, interviews, portals |
| `docs/clients/` | Per-client hiring bars and history |
| `.prompts/` | Message, JD, assignment, post and note templates |
| `.claude/` | Agent slash commands and scheduled-task instructions |
| `tools/` | Helper scripts |

```powershell
npm start        # http://localhost:8787 ; prints the invite code for new company accounts
npm test
```

Env: `PORT`, `HOST` (default 127.0.0.1), `HIRING_BASE_URL` (public URL used in candidate links), `HIRING_INVITE` (fixes the invite code). Data lives in `data/db.json` (back it up; it holds candidate personal data).

## What it does
- **Company logins**: Whhoohh Path gives each partner the invite code; each company only ever sees its own roles, candidates and messages.
- **Hiring-manager form** per role (skills, experience, locations, assignment questions, partner company) drives scoring and the assignment.
- **Configurable journey**: stages, per-stage email/WhatsApp templates, assignment stages, auto-advance score.
- **Public apply page** `/apply/<slug>` with consent; **candidate page** `/c/<token>` with assignment submission and self-delete.
- **Sourcing agent**: loops over enabled sources in rounds until N candidates reach the minimum score. Sources: GitHub public profiles, and a JSON-feed connector for any partner/ATS/portal API you are licensed to use. Also CSV import.
- **Messaging**: dry-run outbox by default. Add Resend (email) and WhatsApp Cloud API keys in Messaging settings to send for real.

## Portal sourcing
See [docs/AGENT.md](docs/AGENT.md) and [docs/playbooks/](docs/playbooks/README.md): capture API, approval queue, daily cap, LinkedIn, WhatsApp and interview runbooks.

## Deliberate limits
- No headless scraping or bulk export. Portals are used like a user in the company's own signed-in browser, at human pace, under a daily cap. Portal terms still apply to the company's account: automation can get accounts restricted.
- Sourced and imported profiles are never messaged until the hiring manager approves outreach (or confirms consent at import). Applicants consent on the apply form.
- WhatsApp business-initiated messages require Meta-approved templates; plain text only reaches people who wrote to you in the last 24h.
- Scoring is keyword-based and explainable ("must-have 3/3"), meant to rank, not to reject. Nothing is auto-rejected.
- Local-first: serve it behind HTTPS (reverse proxy) before exposing to partner companies.

## Pricing and plans
Defined in `PLANS` in `server.js`, shown at `/pricing`. Free (1 role, inbound only) → Pay per hire (Rs 4,999 per joined hire, no monthly fee) / Growth (Rs 2,999 per month) / Agency (Rs 9,999 per month). A hire is logged when a candidate is moved to the Joined/Hired stage; `GET /api/admin/summary` (header `X-Admin-Key`) lists what each company owes this month. Plans are set with `POST /api/admin/plan {email, plan}`. Billing is manual (UPI/bank invoice) until volume justifies Razorpay.

## Free hosting
`render.yaml` deploys on Render's free tier (sleeps after 15 minutes, no disk). The database is AES-256-GCM encrypted and backed up to a private GitHub repo (`HIRING_BACKUP_*`), restored on wake-up, and flushed on SIGTERM. Move to a paid always-on host once there is revenue.
