# Journey 06: Shortlist applicants

**Goal:** a short list of people worth an interview, chosen on evidence (skills, knowledge, real work samples, budget fit), not titles.

## Steps
1. Open the role, sort by score. Read the reasons on each card ("must-have 4/5", "knowledge below the bar", "more senior than the role").
2. Apply the client bar from `docs/clients/<client>/` (example: Levrox content writers need published writing on stocks/options and NISM VIII knowledge; budget under 8 LPA; Hyderabad office).
3. Check the facts from journey 05 (CTC, city, notice, contract openness). Over budget or won't relocate → not now, with a polite note.
4. Mark verdicts: fit (+10) / not a fit (−40) with a one-line note (`/brief` or verdict in UI). Move fits to **Shortlisted** (`POST /api/candidates/:id/move`).
5. For roles with an assignment, move shortlisted people to **Assignment**; Hirewith sends the task (e.g. the 30-minute auto square-off writing task) and grades it against `assignmentKeywords`.
6. Re-check the pipeline: the Roles list flags applicants waiting 3+ days in the first stage.

## Benchmarks
Keep named benchmark profiles in the client file (e.g. Kunal Bhattacharyya for Levrox content: 350+ published financial articles). Compare against them, not against the average applicant.

## Decisions that apply
ADR-0004, ADR-0005, ADR-0008, ADR-0011.

## Agent command
`/shortlist`
</content>
</invoke>
