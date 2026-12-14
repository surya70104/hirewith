# FEAT-024: Channel post kit and posted-where log

- Status: Proposed
- Journey: 03
- ADRs: 0009

## Outcome
From a role, generate ready-to-paste texts for: Ravi's LinkedIn post, Whhoohh page post, LinkedIn free job listing description, WhatsApp group message, portal summary; each with its own `?src=` apply link. Log where and when each was posted (with URL) so nobody posts twice and attribution is visible per channel.

## Design
- Extend `POST /api/roles/:id/sharekit` to return all variants (templates from `.prompts/posts/`), respecting `publicName` and never including salary or address.
- `POST /api/roles/:id/postings {channel, url, postedAt, by}`; `GET` lists them; role stats show applications by `src`.

## Acceptance criteria
- [ ] Texts pass the JD check (no budget, no address, anonymous when confidential).
- [ ] Applications per channel visible on the role.
