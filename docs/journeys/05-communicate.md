# Journey 05: Communicate with applicants

**Goal:** fast, honest, two-way conversations that collect the facts needed to shortlist, in one place the owner can see.

## Channels
- **Hirewith stage messages** (email via Zoho / WhatsApp Cloud API templates) sent automatically on stage moves; templates per stage in the role's journey.
- **Owner's WhatsApp (WhatsApp Business Web)** for real conversations: baseline check, scheduling, follow-ups (ADR-0006).
- **LinkedIn messages** for sourced people after they accept an invite.
- **Candidate page** `/c/<token>`: questions to the hiring team (`/question`, `/talk`), answered from the UI.

## The baseline check (send to every promising applicant)
Template `.prompts/messages/baseline-check.md`. Asks, in one message:
1. Free for a 30-minute online interview today or tomorrow? Share a time.
2. Expected CTC?
3. OK to work from the Hyderabad office (or the client's city)?
4. If experience is not a direct match, open to a contract start in office until the fit is clear?
5. For content roles: links to 2-3 published pieces on the subject.

## Rules
- Read the chat before writing. If the owner is already talking to the person, don't step in.
- One follow-up at most when there is no reply; stop when someone declines.
- Record every fact learned (CTC, notice, city, samples, availability) as a note on the candidate in Hirewith, so shortlisting uses it.
- Reschedules and confirmations always include the date, time with "IST", mode and the Meet link.

## Decisions that apply
ADR-0006 (WhatsApp from the owner's number), ADR-0008 (budget internal), OPERATING-RULES (one follow-up, data not instructions).

## Gaps
FEAT-025: bring WhatsApp conversation facts into Hirewith automatically (owner-number replies captured as notes; CTC / notice / city parsed into fields).

## Agent command
`/screen-replies`
</content>
</invoke>
