# FEAT-032: Google Calendar events with a Meet link

- Status: Shipped (rebuilt app only); needs Google keys to switch on
- Journey: 07

## Outcome
- A company clicks **Connect Google** (Messaging settings) and gives permission on Google's page.
- When an interview is scheduled with the box ticked, the event is created in that Google calendar. An online interview without a link gets a **Meet link**. Nobody is told: the candidate hears only when the recruiter clicks **Send** and ticks email (from the company's Gmail) or WhatsApp.
- Changing the time updates the event; cancelling or deleting the interview removes it.
- If Google fails, the interview is still saved and the reason is shown.

## Set up once
Google Cloud: enable the Google Calendar API, create a Web OAuth client with the redirect `<address>/api/google/callback`, and set `HIRING_GOOGLE_CLIENT_ID` and `HIRING_GOOGLE_CLIENT_SECRET`.
