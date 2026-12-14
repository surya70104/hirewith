# Journey 09: Finalize the selected candidates

**Goal:** turn "yes" into a signed joiner, onboarded in the HRMS, and billed, with every other candidate closed politely.

## Steps
1. **Decide**: founder reviews scorecards (journey 08) and the writing task / assignment result. Decision recorded as a verdict + note.
2. **Offer**: move to **Offer** stage. Offer terms (CTC, contract vs permanent, contract length and conversion criteria, joining date, office) agreed on a call, then sent in writing by the client. Hirewith stores the agreed terms as a note.
3. **Contract-first rule**: candidates without directly relevant experience start on a contract, in office, with a clear review date (ADR-0005 / Levrox client file).
4. **Joined**: when the person joins, move to **Hired / Joined**. This logs the hire for billing (Pay per hire Rs 4,999) in `GET /api/admin/summary`.
5. **HRMS handover (FEAT-021)**: on Joined (or on offer accepted, configurable), Hirewith sends `candidate.hired` to the Whhoohh HRMS: name, email, phone, role title, department, joining date, CTC, employment type (contract/permanent), work location, resume file. HRMS creates a pre-joiner/employee in the matched company. Idempotent on the Hirewith candidate id.
6. **Close the loop**: everyone else in the role gets the "Not moving forward" message (or "keep warm" for strong runners-up); the role is closed or paused; LinkedIn job listing closed.

## Decisions that apply
ADR-0010 (HRMS integration), ADR-0008 (budget), plan pricing in README.

## Gaps
FEAT-026 (offer letter and acceptance tracking), FEAT-021 (HRMS handover).

## Agent command
`/finalize-hire`
</content>
</invoke>
