# 0016: Publish to LinkedIn through its official API, only on a confirmed click

- Status: Proposed (needs the owner's approval)
- Date: 2026-12-14
- Decided by: team

## Context
Recruiters want "Post" to publish the job. ADR-0003 says Hirewith never logs in to LinkedIn; it was written about automated invites and messages, which LinkedIn's terms ban. LinkedIn does offer an official way to share a post on a member's own profile.

## Decision
Allow LinkedIn's sign-in (OAuth) and the Share on LinkedIn API, only to publish a post the recruiter has just confirmed. The access token stays on the server with the company's data. Invites and messages stay exactly as in ADR-0003.

## Consequences
Needs a LinkedIn developer app, a company page and a live site. Access ends after about two months and the recruiter connects again. Until keys are set, nothing changes.

## Alternatives considered
Opening LinkedIn's post box with the text filled in (kept as the default without keys). Browser automation: against LinkedIn's terms.

## Applies to
Journey 03, FEAT-029, `server.js` LinkedIn posting routes.
