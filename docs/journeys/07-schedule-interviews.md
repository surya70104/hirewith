# Journey 07: Schedule interviews

**Goal:** every agreed slot becomes a calendar invite with a Meet link, a WhatsApp confirmation, a Hirewith interview record, and a private prep note for the interviewer.

## Steps (per candidate)
1. **Agree the time** with the candidate (journey 05). Don't book times nobody agreed to, except proposing a specific free slot when the owner asks for a call to be set.
2. **Calendar event** on whhoohh@gmail.com: title `Interview: <Name> - <Role>, <public client name>`, 30 min, guest = candidate email, Google Meet added, "Send" invites. If Meet sticks on "Adding conferencing details", remove the conference and add it again.
3. **Hirewith record**: `POST /api/candidates/:id/interviews {at (UTC ISO), mode, link, interviewer, notes}`; reschedule with `PUT /api/candidates/:id/interviews/:iid`. Interviews show in the week calendar and the `.ics` feed.
4. **WhatsApp confirmation** from the owner's number: date, time IST, mode, Meet link, what to keep handy (e.g. writing samples, trading basics).
5. **Private prep note** (ADR-0007): a separate 10-minute event before the interview, no guests, title `Prep (private): <Name> at HH:MM`, containing resume link (Hirewith, login needed), background, flags (CTC, relocation, notice), and role-specific questions (`.prompts/notes/interview-prep.md`). `tools/browser/prep-notes.js` generates these from Hirewith data.
6. **In-person interviews**: a calendar block (no Meet), same prep note.
7. **Changes**: move the event (send update), message the candidate, update the Hirewith record, delete stale blocks and prep notes.

Avoid double-booking: check the day view first; flag clashes (e.g. an online call and an in-person visit at the same time) to the owner.

## Decisions that apply
ADR-0006, ADR-0007.

## Gaps
FEAT-023: Hirewith creates the Meet event, sends the WhatsApp confirmation and writes the prep note itself (Google Calendar API with the company's consent), so this becomes one click.

## Agent command
`/schedule-interviews`. Detailed browser steps: [playbooks/interview-scheduling.md](../playbooks/interview-scheduling.md).
</content>
</invoke>
