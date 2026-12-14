# 0006: Candidate conversations run on the owner's WhatsApp

- Status: Accepted
- Date: 2026-12-10

## Context
Candidates in India answer WhatsApp far faster than email. Meta's Cloud API only allows approved templates outside a 24-hour window, which is too rigid for scheduling chats. The owner wants all communication visible on his WhatsApp.

## Decision
- Human conversations (baseline check, scheduling, reschedules, confirmations) happen from Ravi's WhatsApp Business number via WhatsApp Web in his browser, by him or by an agent acting at human pace after reading the chat.
- Hirewith's Cloud API integration is used for desk alerts and templated stage messages.
- Every fact learned on WhatsApp is copied into Hirewith as a note (until FEAT-025 automates it).
- An agent never steps into a chat the owner is actively running.

## Consequences
Single, familiar channel for candidates; depends on the owner's phone being linked. Agents must verify the open chat's phone number before sending.
