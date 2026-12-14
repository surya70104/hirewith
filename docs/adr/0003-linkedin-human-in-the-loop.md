# 0003: LinkedIn runs in the owner's browser, with human approval and enforced limits

- Status: Accepted
- Date: 2026-12-05 (updated 2026-12-10)

## Context
LinkedIn's User Agreement bans automated invites and messages. Ravi's profile (15k+ connections and followers) is a core business asset. Free accounts also have a monthly people-search cap and a limited number of personalised invite notes.

## Decision
- Hirewith never logs in to LinkedIn. It tracks each candidate's LinkedIn state (none, invited, accepted, greeted, replied, declined, withdrawn) and enforces limits: weekdays 09:30-19:30 IST, 15 invites a day, 80 a week, 20 greetings a day, withdraw after 21 days (hard maximums 25 / 100 / 40).
- Sending happens in the owner's own signed-in browser, at human pace (30 s to 3 min apart), one tab, after the owner approves the batch.
- Invite **only the profile owner**: on a profile page, click Connect from the profile's own top card (it may be under "More"); never the first "Connect" on the page (sidebar suggestions). Check the dialog says "invitation to <Name>" before sending.
- When the people-search cap is reached, find profiles with Google X-ray searches (`site:linkedin.com/in ...`).
- When the free note allowance is used up, send without a note and message after acceptance.

## Consequences
Slower than automation tools, but the account stays safe. Incident 2026-12-10: an invite went to a sidebar suggestion and was withdrawn at once; the owner-name check above prevents a repeat.

## Alternatives considered
LinkedIn automation tools (Expandi, Dux-Soup): against the terms, risk of restriction. LinkedIn Recruiter: paid; only with the client's own seat.
