# User journeys

The nine journeys below cover a hire end to end. Each file says: who is involved, the steps today (UI, API, agent playbook), the decisions that apply, and the gaps with the FEAT that closes them.

| # | Journey | Main actor | Status | Closes gaps |
|---|---|---|---|---|
| 01 | [Onboard a client](01-onboard-client.md) | Client admin, Whhoohh | Works with invite code; simple sign-up + HRMS planned | FEAT-020 |
| 02 | [Onboard a JD (role)](02-onboard-role.md) | Hiring manager, Whhoohh | Shipped | FEAT-027 (paste-a-JD import) |
| 03 | [Post across channels](03-post-to-channels.md) | Whhoohh (agent + owner approval) | Manual with playbooks | FEAT-024 |
| 04 | [Collect applications](04-collect-applications.md) | Candidates, agent | Shipped | – |
| 05 | [Communicate with applicants](05-communicate.md) | Owner on WhatsApp, Hirewith templates | Shipped + manual WhatsApp | FEAT-025 |
| 06 | [Shortlist](06-shortlist.md) | Hiring manager, agent | Shipped | – |
| 07 | [Schedule interviews](07-schedule-interviews.md) | Owner / agent | Shipped (record) + manual Calendar | FEAT-023 |
| 08 | [Interviewer feedback](08-interviewer-feedback.md) | Interviewers | Gap | FEAT-022 |
| 09 | [Finalize and hand over](09-finalize-and-handover.md) | Client founder, Whhoohh | Stages exist; HRMS handover planned | FEAT-026, FEAT-021 |

## The whole flow
```mermaid
flowchart LR
  J1[01 Client signs up\n(+ HRMS workspace)] --> J2[02 Role + JD + hiring bar]
  J2 --> J3[03 Post: apply page, LinkedIn post + free job, WhatsApp, portals, outreach]
  J3 --> J4[04 Applications land in Hirewith\nscored with reasons]
  J4 --> J5[05 Baseline check on WhatsApp\nCTC, city, contract, availability]
  J5 --> J6[06 Shortlist: hard reqs, knowledge,\nwriting samples, budget]
  J6 --> J7[07 Interview: Meet invite + WhatsApp\n+ private prep note]
  J7 --> J8[08 Feedback scorecard\nper interviewer]
  J8 --> J9[09 Offer → Joined → HRMS pre-joiner\n+ invoice per hire]
```

## Principles that apply to every journey
- Rules in [../OPERATING-RULES.md](../OPERATING-RULES.md) always apply.
- Each journey has a slash command in [.claude/commands](../../.claude/commands) so an agent can run it with the same decisions every time.
- When a journey needs a new decision, record it as an ADR and link it from the journey.
</content>
</invoke>
