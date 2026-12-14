---
description: Journey 02 - create a role whose JD, hiring bar and scoring agree
argument-hint: <client> <role title>
---
Create or update the role "$ARGUMENTS" following docs/journeys/02-onboard-role.md.
1. Read docs/clients/<client>/README.md and the ADRs it cites. Apply them without re-asking (ADR-0005 foundation, ADR-0008 budget internal, ADR-0011 writing samples for content).
2. Draft the JD in .prompts/jd/<client>-<role>.md (public text: no salary, no address, publicName if confidential), and the form fields (mustHave, hardRequirements with `|` alternatives, minYears/maxYears, knowledgeMin, screeningQuestion + rubric, last question on city/notice/CTC/contract, assignment).
3. Show the owner the JD and the hard requirements. On go, `POST /api/roles` or `PUT /api/roles/:id` (PUT rescores everyone).
4. Check the top 10 ranked candidates still make sense; adjust the form, not code.
5. Update the client file with the role id and slug.
