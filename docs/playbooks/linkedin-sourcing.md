# LinkedIn sourcing (owner's browser)

Rules: ADR-0003, OPERATING-RULES. One tab, human pace, owner's go for each batch.

## 1. Where to look, best first
1. **Own network (1st degree)**: free to message. LinkedIn people search with `network=["F"]` and the hard requirement in quotes, e.g. `"NISM" content writer`. Hirewith generates these links per role (Role > Outreach, `portalSearches()`).
2. **Accepted invites**: My Network > Connections, newest first. Message relevant ones (template `.prompts/messages/linkedin-on-accept.md`).
3. **People at preferred companies** (2nd degree): `"Zerodha" content writer` etc.
4. **When LinkedIn says "You've reached the monthly limit for profile searches"**: use Google X-ray:
   - `site:linkedin.com/in ("financial content writer" OR "stock market content writer" OR "financial writer") (NISM OR "equity derivatives") India`
   - `site:linkedin.com/in ("content writer" OR "financial writer") ("options trading" OR "F&O" OR derivatives) (Zerodha OR Groww OR Upstox OR "Angel One" OR Dhan OR Sensibull OR Moneycontrol OR "5paisa" OR StockEdge)`
   - City variant: add `(Hyderabad OR Secunderabad)`.
   If Google shows a CAPTCHA, stop (never solve it).

## 2. Screen from the headline before contacting
- Current title only (text before the first "|"). Mutual connections' titles don't count.
- Skip heads, directors, VPs, founders, "senior manager", CA AIR-rankers etc. for foundation roles (ADR-0005).
- For content roles the person must write for a living (ADR-0011): content writer, financial writer, editor, journalist, blogger, script writer. Market-only profiles go to dealing-desk roles.

## 3. Connect safely
- Open the profile. Use the Connect in the profile's **own top card**. If it isn't visible, open that card's "More" menu → Connect. Never click the first "Connect" on the page; sidebar suggestions also have Connect buttons.
- In the dialog, confirm the text says `invitation to <Profile Name>` before "Send without a note".
- Free accounts run out of personalised notes: "Add a note" then leads to a Premium upsell. Send without a note and message after acceptance.
- Mistake? Click the person's "Pending" → Withdraw immediately, and tell the owner. You can't re-invite them for 3 weeks.
- `tools/browser/linkedin-connect.js` implements the owner-name check.

## 4. On acceptance
Message once with the role, why them, and the questions (samples, CTC, relocation, a time). Add them to Hirewith (capture or apply link). One follow-up after 3 working days, then stop.

## 5. Log
Keep the batch list (name, headline, date, status) in the role's outreach log in Hirewith (`/capture` or notes), not in local files.
