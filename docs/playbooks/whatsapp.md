# WhatsApp (owner's WhatsApp Business, web.whatsapp.com)

Rules: ADR-0006, OPERATING-RULES. Read the whole recent chat before writing. If Ravi is mid-conversation (his messages in the last hour), don't step in; leave it to him.

## Find and open a chat
- Search box at the top of the chat list: click it, type the number in the format WhatsApp displays (e.g. `76740 95951`) or the name. Script clicks on chat rows don't open chats reliably; use a real click on the first result.
- No chat yet: open `https://web.whatsapp.com/send?phone=91XXXXXXXXXX` (country code, no +). If WhatsApp says the number isn't on WhatsApp, use email or LinkedIn instead.
- **Verify the chat header shows the expected number before sending** (`tools/browser/whatsapp-send.js` refuses to send otherwise).

## Send
Focus `#main footer [contenteditable=true]`, `document.execCommand('insertText', false, text)`, click the Send button. Check the compose box is empty afterwards.

## Message types (templates in `.prompts/messages/`)
| When | Template |
|---|---|
| First contact / baseline check | `baseline-check.md` |
| Interview confirmation | `interview-confirmation.md` |
| Reschedule | `interview-reschedule.md` |
| Propose a slot when the owner asks for a call | `interview-proposal.md` |
| Interviewer feedback request (interim, journey 08) | `feedback-request.md` |
| Polite close | `not-moving-forward.md` |

## After each conversation
Copy facts into Hirewith as a note (CTC, notice, city, relocation, contract OK, links, availability). Over-budget or won't relocate: thank them, record why, don't schedule.
