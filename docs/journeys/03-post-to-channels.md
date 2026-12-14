# Journey 03: Post across recruitment channels

**Goal:** get the role in front of the right people quickly, on channels the owner approves, without risking his accounts.

## Channels and how each is used
| Channel | How | Playbook |
|---|---|---|
| Hirewith apply page | `/apply/<slug>?src=<channel>`. Every link carries `src` so applications are attributed | – |
| Google Jobs | Apply page carries JobPosting structured data automatically | – |
| LinkedIn post: Ravi's profile | First-person post: what the work is, who fits, how we hire, apply link, hashtags | [linkedin-job-posting.md](../playbooks/linkedin-job-posting.md) |
| LinkedIn post: Whhoohh [who-ooh] page | Company-voice version of the same post | same |
| LinkedIn free job listing (Whhoohh page) | Free listing, "limited reach". Description = our JD + apply link. Screening: commute only. #Hiring frame off. Never pay | same |
| Team Bhimavaram page | Only for community-style job posts or when the owner names it | ADR-0009 |
| LinkedIn direct outreach | Search (own network first), Google X-ray when the search cap is hit, invite without note, message on accept | [linkedin-sourcing.md](../playbooks/linkedin-sourcing.md), [AGENT.md](../AGENT.md) |
| WhatsApp | Share kit per role (`POST /api/roles/:id/sharekit`): message + link to forward in groups | [whatsapp.md](../playbooks/whatsapp.md) |
| Portals (Naukri Resdex, foundit, Indeed) | Only with the client's own paid seat, at human pace, daily cap | [AGENT.md](../AGENT.md) |

**Never:** Autodit or DIG-IOT-AI pages; paid promotion without the owner's approval and payment; salary or office address in any post.

## Steps
1. Confirm the role's apply slug and that the JD is final.
2. Draft the posts from `.prompts/posts/` (profile + page versions). Show the owner.
3. On "post it": publish profile post, page post, free job listing. Verify each is live ("Post successful", job "Active").
4. Start outreach (journey 04 sources) and share the WhatsApp kit.
5. Record what was posted where in the client file (`docs/clients/<client>/`) with the date.

## Decisions that apply
ADR-0003 (LinkedIn human-in-the-loop), ADR-0009 (channel policy).

## Gaps
FEAT-024: a "Post kit" screen that generates the profile post, page post, job listing text and WhatsApp message from the role, with per-channel `src` links and a posted-where log.

## Agent command
`/post-role`
</content>
</invoke>
