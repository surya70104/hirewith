# FEAT-036: Public privacy policy

- Status: Shipped (rebuilt app only)
- Journey: 01

## Outcome
`/privacy` is a plain public page (no sign-in, no scripts) that says what Hirewith collects and why, how Google data is used (calendar events, send-only Gmail, a new Sheet on export), and how data is deleted. It carries the Google API Services User Data Policy and Limited Use statement.

## Why
Google will not let an app out of Testing mode (so any account can connect) without a home page and a privacy policy link on a domain the app owns. The footer's Privacy link points here.

## Notes
- It names no email address: contact is the Request access form on the home page. Add a real contact address when the operator chooses one.
- The wording describes what the code does. Re-read it whenever a scope or a data use changes.
