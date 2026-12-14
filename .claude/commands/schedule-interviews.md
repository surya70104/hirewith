---
description: Journey 07 - book agreed interview slots with Meet, WhatsApp confirmation, Hirewith record and private prep note
argument-hint: <candidate names or "all agreed today">
---
Schedule "$ARGUMENTS" following docs/journeys/07-schedule-interviews.md and docs/playbooks/interview-scheduling.md.
For each candidate with an agreed time: Calendar event with Meet + invite (Send), `POST /api/candidates/:id/interviews`, WhatsApp confirmation (.prompts/messages/interview-confirmation.md), private prep note (tools/browser/prep-notes.js, ADR-0007). Check the day for clashes and report them. Finish with a table: time, candidate, role, mode, Meet link, notes.
