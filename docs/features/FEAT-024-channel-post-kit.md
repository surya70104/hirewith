# FEAT-024: Channel post kit and posted-where log

- Status: In progress (branch `post-buttons`: copy-and-open buttons and posted log built; per-channel texts still to do)
- Journey: 03
- ADRs: 0009

## Outcome
From a role, generate ready-to-paste texts for: Ravi's LinkedIn post, Whhoohh page post, LinkedIn free job listing description, WhatsApp group message, portal summary; each with its own `?src=` apply link. Log where and when each was posted (with URL) so nobody posts twice and attribution is visible per channel.

## Design
- Extend `POST /api/roles/:id/sharekit` to return all variants (templates from `.prompts/posts/`), respecting `publicName` and never including salary or address.
- `POST /api/roles/:id/postings {channel, url, postedAt, by}`; `GET` lists them; role stats show applications by `src`.

## Acceptance criteria
- [ ] Texts pass the JD check (no budget, no address, anonymous when confidential).
- [x] Applications per channel visible on the role (portal hub).

## Built so far
Portal hub: "Post" copies the share text with that site's `?src=` link and opens the site; "Mark as posted" logs it in Activity; a clock button lists each posting with date and time. Nothing is published automatically.
