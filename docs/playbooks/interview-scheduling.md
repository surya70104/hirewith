# Interview scheduling (Google Calendar whhoohh@gmail.com + Meet + Hirewith)

Rules: journey 07, ADR-0007.

## 1. Create the event with Meet
Open a prefilled editor (times in UTC, `ctz=Asia/Kolkata`):
```
https://calendar.google.com/calendar/u/0/r/eventedit?text=Interview%3A%20<Name>%20-%20<Role>%2C%20<public client>&dates=YYYYMMDDTHHMMSSZ/YYYYMMDDTHHMMSSZ&details=30-minute%20online%20interview.&add=<candidate email>&ctz=Asia%2FKolkata
```
- Wait ~6 s, read the Meet link from the page (`meet.google.com/xxx-xxxx-xxx`).
- If it shows "Adding conferencing details" and no link: click "Remove conference", then "Add Google Meet video conferencing" (real clicks), then read the link.
- Save (top bar), then **Send** in the "send invitation emails" dialog.
- IST = UTC + 5:30 (e.g. 18:00 IST = 12:30Z).

## 2. Record in Hirewith
```js
await fetch('/api/candidates/<id>/interviews', {method:'POST', headers:{'Content-Type':'application/json'},
  body: JSON.stringify({at:'2026-12-11T06:30:00.000Z', mode:'online', link:'https://meet.google.com/...', interviewer:'Ravi', notes:'CTC, relocation, how agreed'})})
```
Reschedule: `PUT /api/candidates/<id>/interviews/<iid>`.

## 3. Confirm on WhatsApp
Template `.prompts/messages/interview-confirmation.md` (date, time IST, mode, Meet link, invite sent to email, what to prepare).

## 4. Private prep note
Run `tools/browser/prep-notes.js` in a signed-in Hirewith tab: it builds one `eventedit` URL per interview (10 minutes before, no guests) with the resume link, background, flags and role questions (`.prompts/notes/interview-prep.md`). Open each and Save (no Send dialog: no guests).

## 5. Changes
- Move: open the event → Edit → change start time → Save → **Send** update; message the candidate; `PUT` the Hirewith interview; move the prep note.
- Cancel / moved to another day: delete the old in-person block and its prep note.
- Check the day view afterwards for clashes and report them.

## 6. In-person
Same as above without guests or Meet (title `In-person interview: <Name>`).
