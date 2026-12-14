# Browser sourcing playbook

How a person, or Claude driving the company's own signed-in browser, finds and approaches candidates on job portals. The app never holds portal passwords.

## Rules (they protect the company's portal accounts and the candidates)
1. **The human signs in.** The agent never types portal passwords or solves CAPTCHAs. If a portal asks, stop and hand back.
2. **Read like a user.** Open search results and profiles one at a time at human pace. No bulk export, no scripts that crawl, no running several tabs in parallel on one portal.
3. **Capture only what the profile shows** (name, headline, skills, location, years, profile URL). Public contact details only if the profile publishes them.
4. **Never send without approval.** Captured people land as "needs approval". A hiring manager approves each draft in the Outreach tab. The agent then sends it inside the portal and marks it sent.
5. **Daily cap** (default 20, max 40) is enforced by the API. On a 429, stop for the day. Stop at once on any portal warning, restriction or "unusual activity" notice.
6. **One honest message, one opt-out line, no follow-up** to anyone who declines or doesn't reply twice.
7. **Recruiter products:** use Naukri Resdex, foundit and LinkedIn Recruiter only with the company's own paid seat, as their terms allow.

## Loop for one role
1. Role > Outreach > open the portal search links.
2. For each promising profile, collect fields and `POST /api/roles/<id>/capture` with `Authorization: Bearer <api key>`:
   ```json
   {"portal":"linkedin","profiles":[{"name":"...","headline":"...","skills":"a, b","location":"...","years":5,"profileUrl":"https://..."}]}
   ```
3. Read the score and reasons; ignore profiles scoring under 40.
4. Hiring manager approves drafts in the Outreach tab.
5. Agent sends each approved draft in the portal, then `POST /api/candidates/<id>/outreach-sent {"portal":"linkedin","by":"agent"}`.
6. Replies: move the candidate to the next journey stage. With the candidate's consent, the app then sends the stage message and assignment by email and WhatsApp.

## LinkedIn job-post applicants
Best setup: when posting the job on LinkedIn, set "Receive applicants" to the external apply URL `https://hirewith.whhoohh.com/apply/<slug>?src=linkedin`. Applicants then land in the role directly, tagged `apply-page:linkedin`, with consent captured on the apply page.

If the post uses Easy Apply, bring applicants in one of two ways (they applied for this role, so they enter the journey as applicants, tagged `linkedin-apply`, and get the Applied message):
1. **Person:** download the applicant export from the LinkedIn job's Applicants view and paste the CSV in Role > Import > LinkedIn applicants. LinkedIn's column names (First Name, Last Name, Email Address, Phone Number, Headline, Location, Profile URL) are understood.
2. **Browser agent** in the company's own signed-in LinkedIn session (same rules as above: human signs in, one applicant at a time, no bulk scraping): for each applicant read what the applicant view shows and send
   ```json
   POST /api/roles/<id>/linkedin-applicants
   {"applicants":[{"name":"...","email":"...","phone":"...","headline":"...","location":"...","profileUrl":"https://www.linkedin.com/in/...","screening":"Q: ... A: ..."}],"note":"LinkedIn job 1234, page 1"}
   ```
   Re-sending the same profile URL or email is skipped, so the agent can re-run safely.

## LinkedIn connections: invite, accept, greet (daily, with one approval)
Hirewith tracks each candidate's LinkedIn state (none → invited → accepted → greeted → replied / declined / withdrawn) and enforces the limits. It never logs in to LinkedIn. Sending happens in Ravi's own signed-in browser, only after he approves the day's batch.

- `GET /api/linkedin/plan` returns today's batch: `toInvite` (best score first, already cut to the remaining daily/weekly room), `toGreet` (accepted, with the greeting draft), `pending` invites, `toWithdraw` (older than the withdraw limit), `usage`, `limits`, `window` (weekdays 09:30-19:30 IST) and `paused`.
- `POST /api/candidates/<id>/linkedin {"event":"invited|accepted|greeted|replied|declined|withdrawn|reset","by":"agent","text":"..."}` records one change. `invited` and `greeted` are refused outside the window, when paused, or over a limit (HTTP 423/425/429): stop for the day on any of these. `greeted` logs the text sent; `replied` stores their reply as a note.
- `POST /api/candidates/<id>/linkedin {"greeting":"..."}` edits the draft.
- Limits (Role > LinkedIn tab, `PUT /api/linkedin/settings`): defaults 15 invites/day, 80 per 7 days, 20 greetings/day, withdraw after 21 days. Hard maximums 25 / 100 / 40.

Daily loop (scheduled task `hirewith-linkedin-connections`, weekdays 10:30 IST):
1. In LinkedIn, read My Network → Manage → Sent. Anyone in `pending` who is no longer listed there and now shows "Message" on their profile has accepted: mark `accepted`.
2. Show Ravi the batch: invites (name, role, score, profile) and greetings (full text). Wait for "go" or edits. No reply means nothing is sent.
3. Send at a human pace (one every 1-3 minutes, one tab): invite without a note, or send the greeting in LinkedIn messaging. After each, record the event. Stop at once on any LinkedIn warning, CAPTCHA, "invitation limit" or "unusual activity" notice, and on any 423/425/429 from Hirewith.
4. Withdraw invites listed in `toWithdraw`, mark `withdrawn`, and report the day's numbers.

## Candidate briefs (hiring desk on WhatsApp)
Applicants answer the hiring-team conversation on their page (proudest work, pushing hard, leading, team first, first 90 days). An agent turns each into a brief for the founder; Hirewith sends each brief to the desk's WhatsApp (HIRING_WA_ALERT_TO) as its own forwardable message. The agent never messages applicants.

1. `GET /api/briefs/pending` (up to 25: role needs, score and reasons, talk answers, resume text, keywords, notes).
2. Write 900-1600 characters, WhatsApp-friendly: line 1 "<Name> · <Role> (<company>)", line 2 "Score · yrs · location · notice", then *Standout work*, *Work ethic*, *Leadership*, *Team player*, *Fit for this role* (match and gaps), *Watch-outs*, *Recommendation* (Call this week / Keep warm / Not for this role, with one reason). Only facts from their answers or resume. Freshers judged on potential, ownership and learning speed. No phone numbers, emails or personal links.
3. `POST /api/candidates/<id>/brief {"text", "by":"agent", "verdict":"fit|maybe|not-fit", "verdictNote"}`.
