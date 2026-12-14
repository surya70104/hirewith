# FEAT-023: One-click interview scheduling

- Status: Proposed
- Journey: 07
- ADRs: 0006, 0007

## Problem
Each interview takes ~8 manual steps across Calendar, WhatsApp and Hirewith (playbooks/interview-scheduling.md).

## Outcome
"Schedule" on a candidate with a time creates the Meet event and invite, the private prep note, the Hirewith record, and a ready-to-send WhatsApp confirmation, in one action.

## Design
- Google Calendar API via OAuth per company (scopes: calendar.events). Store refresh token encrypted like Zoho's.
- `POST /api/candidates/:id/schedule {at, mode, interviewers[]}` → create event with `conferenceData.createRequest` (Meet), attendees = candidate; create prep event (no attendees) with the generated prep note (`.prompts/notes/interview-prep.md` logic, see `tools/browser/prep-notes.js`); store ids; return WhatsApp text + `wa.me` link.
- Reschedule/cancel updates or deletes both events.
- Clash check against existing interviews.

## Acceptance criteria
- [ ] Candidate receives the invite with a Meet link; prep note has no guests.
- [ ] Reschedule moves both events and sends an update.
- [ ] Works without Google connected: falls back to today's flow (record + .ics feed).
