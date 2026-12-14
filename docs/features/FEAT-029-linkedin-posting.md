# FEAT-029: Publish a job on the recruiter's LinkedIn profile

- Status: In progress (branch `linkedin-connect`), waiting for LinkedIn keys and a live site
- Journey: 03
- ADRs: 0003, 0009, 0016

## Problem
Publishing a role means opening LinkedIn and pasting or checking the text each time.

## Outcome
After connecting once, "Post" on the portal hub publishes the role's post to the recruiter's own profile, once confirmed.

## Scope
- In: sign-in with LinkedIn, publish to a member profile, disconnect, posting history.
- Out: company page posts, job listings, messages and invites.

## Design
- Server settings `HIRING_LI_CLIENT_ID`, `HIRING_LI_CLIENT_SECRET`; without them the screen is unchanged.
- LinkedIn app: products "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect"; redirect URL `<site>/api/linkedin/auth/callback`.
- `GET /api/linkedin/auth/status|start|callback`, `POST /api/linkedin/auth/disconnect`, `POST /api/roles/:id/linkedin-post`.
- Refuses to publish when the site address is localhost, so a dead apply link is never posted.

## Acceptance criteria
- [x] Without keys, "Post" behaves as before.
- [x] A post is published only after the recruiter confirms, and is logged on the role.
- [ ] Verified with real LinkedIn keys on the live site.

## Tests
`test/linkedin-post.test.js` (stand-in LinkedIn).
