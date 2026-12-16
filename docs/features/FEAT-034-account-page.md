# FEAT-034: Account page: profile, notifications, sessions, connected apps, data download

- Status: Shipped (rebuilt app only)
- Journey: 01

## Outcome
- **Edit profile:** company name, phone, website and a logo. The logo shows in the sidebar and on the job page, unless the role hides the employer (`publicName` or `onBehalfOf`).
- **Notifications:** the company chooses which news is emailed to its own address: new applicant, a candidate's question (both on by default), a candidate withdrawing, other candidate activity (off by default). Sent through Zoho or Resend when set, else through the company's connected Gmail. A test button shows whether it works.
- **Active sessions:** every browser signed in to the account, with device, address and time; sign one out, or all the others.
- **Connected apps:** one list of LinkedIn, Google, email, WhatsApp and Telegram with their state, and Disconnect where it exists.
- **Download my data:** one JSON file with the company's roles, candidates, messages, questions, activity, tasks and templates.

## Rules
- The logo is PNG, JPEG or WebP only (checked by its first bytes, never SVG), 150 KB at most, and is served with the type the server detected.
- The data file never holds passwords, keys, tokens or other companies' data. Resumes appear as names only, not files.
- Notification emails go only to the account's own address, sent a moment after the request so applying is never slowed.
- Sessions store the device name and address so the owner can recognise them. Nothing else about the browser is kept.
- Email address change and account deletion are not part of this feature.
