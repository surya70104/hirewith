# Journey 02: Onboard a JD (role)

**Goal:** turn the client's need into a role whose JD, hiring bar and scoring all say the same thing, so the right people rank first.

## Steps
1. **Capture the bar from the client** (one conversation, then written in `docs/clients/<client>/`): must-haves, hard requirements, experience band, location and work mode, budget (internal only), contract-first or permanent, benchmark candidates.
2. **Create the role** in the UI (Roles → New) or `POST /api/roles {title, form}`. Role templates: `/api/role-templates`.
3. **Fill the requirements form** (it drives everything):
   | Field | Use |
   |---|---|
   | `description` | Public JD. Say what the work is, who fits, how we hire. No salary, no address, client anonymous if asked. |
   | `mustHave`, `niceToHave` | Comma lists, scored |
   | `hardRequirements` | One line per requirement, alternatives with `|` (e.g. `NISM Series VIII \| NISM Series I`). Missing → score capped at 30 |
   | `minYears`, `maxYears` | Band. Over `maxYears` reduces the score (ADR-0005) |
   | `knowledgeMin` | Pass mark % on graded knowledge answers |
   | `screeningQuestion` + `screeningRubric` | One knowledge question per line + rubric line per question (ideas `;`, alternatives `|`) |
   | `preferredCompanies`, `excludeTerms` | Domain boost; deal-breakers (−40) |
   | `assignmentQuestions`, `assignmentKeywords`, `assignmentDueDays` | The take-home task and what a good answer mentions |
   | `publicName`, `onBehalfOf` | How the client appears publicly |
   | `scoreWeights` | Optional per-role weights |
4. **Last screening question always asks:** city / relocation, notice period, current and expected CTC, and (when relevant) openness to a contract start in office.
5. **Saving rescores every candidate** (`PUT /api/roles/:id`). Check the top 10 still make sense; if not, adjust the form, not the code.
6. **Publish**: status open → apply page `/apply/<slug>` live and listed for Google Jobs.

## Worked example
Levrox Financial Content Writer: [docs/clients/levrox/README.md](../clients/levrox/README.md). The JD text, hard requirements, rubric and the writing task are in `.prompts/jd/` and `.prompts/assignments/`.

## Decisions that apply
ADR-0004 (explainable scoring), ADR-0005 (foundation roles), ADR-0008 (budget internal), ADR-0011 (writing samples mandatory for content roles).

## Gaps
FEAT-027 (in progress): in Roles → New, click Upload beside "Role details" and choose the JD (PDF, DOCX, XLSX, CSV, TXT) to pre-fill the form, then check every filled field.

## Agent command
`/onboard-role`
</content>
</invoke>
