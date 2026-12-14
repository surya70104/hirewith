# CLAUDE.md: start here

Hirewith (https://hirewith.whhoohh.com) is Whhoohh's hiring workspace (ATS) for client companies. This file is the entry point for developers and AI agents (Claude Code and others). Read it fully before changing code or operating live hiring.

## 1. What to read, in order
| Need | File |
|---|---|
| Rules for operating LinkedIn, WhatsApp, Calendar on the owner's behalf | [docs/OPERATING-RULES.md](docs/OPERATING-RULES.md) |
| How the system is built | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| The 9 user journeys, from client onboarding to final selection | [docs/journeys/](docs/journeys/README.md) |
| Why things are the way they are | [docs/adr/](docs/adr/README.md) (Architecture Decision Records) |
| What is shipped and what is planned | [docs/features/](docs/features/README.md) (FEATs) |
| Step-by-step runbooks for agents (sourcing, WhatsApp, interviews, job posts) | [docs/playbooks/](docs/playbooks/README.md) and [docs/AGENT.md](docs/AGENT.md) |
| Client-specific hiring bars (Levrox, Good To Treat) | [docs/clients/](docs/clients/README.md) |
| Reusable prompts and message templates | [.prompts/](.prompts/README.md) |
| Slash commands that run a journey end to end | [.claude/commands/](.claude/commands/) |
| Helper scripts (resume upload, connection classifier, in-browser helpers) | [tools/](tools/README.md) |

## 2. Run, test, deploy
```powershell
npm start      # http://localhost:8787, prints the invite code
npm test       # node --test (runs test/*.test.js; must stay green; CI runs it on every push)
```
- No dependencies. Node 18+. Everything server-side is in `server.js`; UI is plain HTML/JS in `public/`.
- Deploy: push to `main` → Render (Docker, free plan) → https://hirewith.whhoohh.com. Data is restored from the encrypted backup repo `whhoohh/whhoohh-hiring-data` on boot (ADR-0002).
- Secrets live only in Render env vars (`render.yaml` lists them, values are `sync: false`). Never commit `.env`, `*-credentials.txt`, `data/`, `outreach/` (all gitignored).

## 3. How we work (SOP)
1. **Every change starts from a journey or a FEAT.** Find the journey step it serves (docs/journeys). New capability → add `docs/features/FEAT-NNN-*.md` from the template before coding.
2. **Every non-obvious decision gets an ADR.** If you choose between options, or the owner states a rule ("never post on Autodit", "budget stays internal"), write `docs/adr/NNNN-*.md` from the template. Rules that govern live operations also go into OPERATING-RULES.md.
3. **Repeat decisions, don't re-ask.** Before asking the owner something, check ADRs, client files and OPERATING-RULES. If it is decided there, apply it and cite it.
4. **Client-specific rules go in `docs/clients/<client>/`**, not in code. Code takes them through the role form (hard requirements, knowledge pass mark, max years, screening questions).
5. **Tests with every server change.** Add or extend a file in `test/`. Keep `npm test` green before pushing.
6. **Branches and pushes.** Work on a branch, open a PR to `main`. Commit messages in plain English, present tense, what and why. Never commit secrets or candidate personal data.
7. **Prompts are code.** Any message or prompt used more than once lives in `.prompts/` and is reviewed like code.
8. **Leave nothing on a laptop.** Scripts, notes, prompts, decisions: commit them. Local folders (`data/`, `outreach/`, scratch files) are disposable by design.

## 4. Glossary
- **Client / company:** a business hiring through Hirewith (e.g. Levrox, Good To Treat). Each has its own login and sees only its own data.
- **Role:** a job opening with a requirements form (the JD and the scoring rules).
- **Journey:** the stages a candidate moves through (Applied → Shortlisted → Assignment → Interview → Offer → Joined).
- **Hard requirement:** must be present (e.g. "NISM Series VIII | NISM Series I"); missing caps the score at 30.
- **Knowledge pass mark (`knowledgeMin`):** minimum % on graded knowledge answers; below it caps the score at 30.
- **Owner / Ravi:** Ravi RS Nadimpalli, founder of Whhoohh, who runs hiring for clients.
- **Whhoohh HRMS:** https://hrms.whhoohh.com (attendance, leave, payroll), separate repo `whhoohh/HRMS-whoohhpath`. Integration: FEAT-020 and FEAT-021.
</content>
</invoke>
