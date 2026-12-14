# Browser helpers

Small scripts an operator (or an AI agent's page-script tool) pastes into the console of the owner's own signed-in browser tab. They never log in, never loop over many people, and refuse when the page isn't what they expect. Rules: docs/OPERATING-RULES.md.

| Script | Page | Does |
|---|---|---|
| `linkedin-connect.js` | A LinkedIn profile | Sends one invite to the profile owner only, without a note; refuses on mismatch |
| `whatsapp-send.js` | web.whatsapp.com with a chat open | `waSend(digits, text)` sends only if the open chat is that number |
| `prep-notes.js` | hirewith.whhoohh.com (signed in) | `prepNotes([candidateIds])` → Google Calendar URLs for private prep notes |
