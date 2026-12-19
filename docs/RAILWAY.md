# Deploying on Railway

Railway builds the app from `Dockerfile.python` (set in `railway.json`), reads the `PORT` it gives, and checks `/` to see the app is up.

## 1. Put the code on GitHub
Push the new app as `main` of a private repository. Never commit `backend/.env` (it is ignored by git).

## 2. Create the service
1. railway.com, sign in with GitHub, **New Project, Deploy from GitHub repo**.
2. Allow Railway to see the repository (for a private repo, grant it in the GitHub window that opens).
3. Pick the repository. The first build starts by itself; it will not work until step 3.

## 3. Variables (Service, Variables, Raw Editor)
Open `backend/.env` in Notepad, copy every line into the Raw Editor, then add these two lines at the end:

```
HIRING_TRUST_PROXY=1
HIRING_BASE_URL=https://<your-domain>.up.railway.app
```

What matters:

| Name | Value |
|---|---|
| `DATABASE_URL` | the same Neon connection string as in `backend/.env` |
| `HIRING_SECRET_KEY` | **the same value as in `backend/.env`.** Saved keys and Google tokens in the database were locked with it, and a different value makes them unreadable. |
| `HIRING_INVITE` | the invite code new companies type when they sign up |
| `HIRING_GOOGLE_CLIENT_ID`, `HIRING_GOOGLE_CLIENT_SECRET` | from Google Cloud |
| `HIRING_LI_CLIENT_ID`, `HIRING_LI_CLIENT_SECRET` | from the LinkedIn developer app |
| `HIRING_ADMIN_KEY` | optional: opens `/admin` |
| `HIRING_TRUST_PROXY` | `1`, so rate limits see each visitor, not Railway's proxy |
| `HIRING_BASE_URL` | the public address, with `https://`, set after step 4 |

The app refuses to start on a public address without `DATABASE_URL` and `HIRING_SECRET_KEY`.

## 4. Get the address
Service, **Settings, Networking, Generate Domain**. Copy the `https://....up.railway.app` address into `HIRING_BASE_URL`; Railway redeploys.

## 5. Check
- The address opens the front page; `/privacy` opens the privacy page.
- Sign in with the same email and password as before.

## 6. Let Google and LinkedIn know the new address
- Google Cloud, Clients: add `https://<your-domain>.up.railway.app/api/google/callback` to **Authorized redirect URIs**. In Branding, change the home page to the new address, the privacy link to `<address>/privacy`, and the authorized domain to `up.railway.app`.
- LinkedIn developer app, Auth: add `https://<your-domain>.up.railway.app/api/linkedin/auth/callback`.

## 7. Run only one copy
The app checks interview reminders every five minutes while it runs. If the copy on your laptop and the one on Railway both run on the same database, candidates get every reminder twice. Stop the laptop copy (or start it with `HIRING_NO_SCHEDULER=1`) once Railway is live, and stop ngrok.
