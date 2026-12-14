# FEAT-027: Paste a JD to create a role

- Status: Proposed
- Journey: 02, 01

## Outcome
Paste a JD (or upload PDF/DOCX) and get a role draft with title, description, must-haves, nice-to-haves, hard requirements (certificates and licences detected, e.g. NISM/CFA), experience band, location, work mode, and a draft screening question, in under a minute; the hiring manager edits and publishes.

## Design
- Rules first (sections, bullet lists, `CERT_RX`, years pattern, city list), optional LLM pass behind a company setting.
- `POST /api/roles/from-jd {text}` → draft role (status draft).
- Runs the existing JD check (no salary in public text, anonymity) before publish.
