# FEAT-025: WhatsApp conversation capture into candidate fields

- Status: Proposed
- Journey: 05
- ADRs: 0006

## Problem
Facts collected on the owner's WhatsApp (CTC, notice, city, availability, writing links) are copied into Hirewith by hand or not at all.

## Design options (decide in an ADR before building)
1. Move candidate chats to the business number on the WhatsApp Cloud API (webhook `messages` → match by phone → store as `candidate.messages`), keep the owner's phone as a linked device (Meta coexistence), so the owner still sees everything.
2. Keep WhatsApp Web; an agent pastes the latest replies via `POST /api/candidates/:id/note` (current interim).

Parsing: extract `expectedCtcLpa`, `currentCtcLpa`, `noticeDays`, `city`, `relocate`, `contractOk`, `links[]` from replies (rules + optional LLM), shown as suggestions the recruiter confirms.

## Acceptance criteria
- [ ] A candidate reply appears on the candidate within a minute (option 1).
- [ ] Parsed fields are suggestions, never silently overwrite.
