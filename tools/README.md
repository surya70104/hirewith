# Tools

| Tool | Run | Purpose |
|---|---|---|
| `upload-resumes.js` | `node tools/upload-resumes.js "C:\Users\<you>\Downloads"` | Uploads resumes saved from LinkedIn into Hirewith. Files must be named `hw_<candidateToken>_<anything>.pdf|doc|docx`. Uploaded files move to `<dir>/hirewith-resumes-uploaded`. Handles the 8-per-15-min rate limit. |
| `classify-connections.js` | `node tools/classify-connections.js Connections.csv out.csv` | Shortlists a LinkedIn "Connections.csv" data export by role (Content / Marketing / UI/UX / Dealing). Note: since late 2026 the export often lacks Position/Company, which makes this weak; use searches instead. |
| `browser/` | paste in console | See [browser/README.md](browser/README.md) |
| `../scripts/seed-*.js` | `node scripts/seed-levrox.js` | Example: create a client's roles in bulk through the API (idempotent) |

- `make-jd-templates.py`: rebuilds the example templates behind the "File format" button (FEAT-027).
