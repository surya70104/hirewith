# Private interviewer prep note (calendar event, no guests, 10 min before)

Title: `Prep (private): {{name}} at {{HH:MM}}`

```
PRIVATE interviewer notes (candidate is not invited to this event)
Interview: {{date}} {{timeIst}} IST, {{mode}} {{meetLink}}
Role: {{roleTitle}}
Resume (log in to Hirewith): https://hirewith.whhoohh.com/api/candidates/{{candidateId}}/resume

{{name}}: {{currentTitle}}, {{location}}, {{years}}y, notice {{notice}}. Score {{score}}.
{{nismStatus}}; {{knowledgeReason}}
{{flags}}   (e.g. FLAG: expects 18-20 LPA; not in Hyderabad: confirm relocation; prefers permanent)
Summary: {{first 200 chars of their application text}}

{{questions}}
```

Questions by role type:
- **UI/UX:** 1) Design an order ticket: market vs limit vs SL-M, show margin needed and F&O expiry. 2) What does an option chain show, what are Greeks? 3) NISM VIII/Series I passed? If not, clear in 60 days? 4) Contract first, in office Hyderabad? Expected CTC?
- **Content:** 1) Walk through 2 published pieces: research, sources, edits, results. 2) Explain delta and theta to a beginner in 3 lines. 3) NISM VIII/Series I passed? 4) Contract first, in office Hyderabad? Expected CTC? Next: 30-min writing task.
- **Dealing desk:** 1) Pre-trade RMS checks before an order goes out. 2) Square-off timings, MTM loss handling, freak trade. 3) NISM VIII passed? 4) Contract first, in office Hyderabad? Expected CTC?

Generator: `tools/browser/prep-notes.js`.
