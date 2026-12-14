# Going live with the rebuilt app

The live site still runs the old app (`server.js`). Nothing changes until you do these steps. Decision: [ADR-0018](adr/0018-going-live-with-the-rebuilt-app.md).

## 1. Before you start
- Pick a quiet hour and tell the clients. Anything typed into the old app after step 3 does not move across.
- In Neon, create a **new, empty** database for production. Do not use the one used for testing.

## 2. Make the two secrets
Run twice and save both in your password manager:

```powershell
backend\.venv\Scripts\python -c "import secrets; print(secrets.token_urlsafe(32))"
```

One is `HIRING_SECRET_KEY` (encrypts saved keys), one is `HIRING_ADMIN_KEY` (opens `/admin`).
If Render generates them instead, copy the values out of Render afterwards.

## 3. Move the live data
The live data is in the private backup repository, encrypted with `HIRING_BACKUP_KEY` (in Render).

```powershell
git clone https://github.com/whhoohh/whhoohh-hiring-data live-backup
cd backend
$env:HIRING_BACKUP_KEY = "<value from Render>"
$env:DATABASE_URL = "<production Neon connection string>"
$env:HIRING_SECRET_KEY = "<the secret from step 2>"
.\.venv\Scripts\python from_backup.py ..\live-backup ..\live-data
.\.venv\Scripts\python import_json.py ..\live-data\db.json
cd ..
Remove-Item -Recurse -Force live-backup, live-data
```

The import prints how many companies, roles, candidates and resumes it added. Compare with the old admin page.
`$env:` values are forgotten when the window closes. Variables set this way win over `backend\.env`.

## 4. Switch Render
1. Rename `render.yaml` to `render.node.yaml` and `render.python.yaml` to `render.yaml`; commit and push.
2. In Render, set `DATABASE_URL`, `HIRING_SECRET_KEY` (the same value as step 3), `HIRING_ADMIN_KEY`, and the WhatsApp, LinkedIn and CRM values you use.
3. If Render keeps the old Dockerfile, set **Dockerfile path** to `./Dockerfile.python` in the service settings.

The app refuses to start on a public address without `DATABASE_URL` and `HIRING_SECRET_KEY`.

## 5. Check
- Sign in as one client; open a role and a resume.
- Open an old candidate link (`/c/...`) and an apply link (`/apply/...`).
- Open `/admin` with the admin key.
- LinkedIn: the developer app needs `https://hirewith.whhoohh.com/api/linkedin/auth/callback`; connect again.
- Google Calendar: copy the new feed address from Interviews.
- Zoho Mail: if the test email fails, connect it again.
- Browser agent: generate a new API key (old keys do not move).

## 6. If something is wrong
Put `render.yaml` back to the old one and push. The old app and its backup are untouched.
Anything created in the new app after the switch stays in Neon and is not in the old app.

## Backups afterwards
Neon keeps a short history (how long depends on your Neon plan). Also save your own copy from time to time:

```powershell
cd backend
.\.venv\Scripts\python backup.py save backups\hirewith.bak
```

Run it with `DATABASE_URL` and `HIRING_SECRET_KEY` set as in step 3. Restore only into an empty database with `backup.py load`.

## Not moved by these steps
Role templates, and the screens not yet rebuilt (compare candidates, resume review, summary cards, new and waiting badges). Decide whether you can do without them before switching.
