# FEAT-031: WhatsApp templates and a connection test for a company's own number

- Status: Shipped (rebuilt app only)
- Journey: 05

## Problem
Automatic stage messages went as ordinary text, which WhatsApp delivers only to people who wrote to the business in the last 24 hours. There was no way to check the keys.

## Outcome
- Messaging settings takes the name and language of one approved template. When set, automatic stage messages on WhatsApp use it, with the candidate's first name, the role title and the link to their page.
- **Send test** sends Meta's `hello_world` template to a number and shows Meta's answer.
- Text typed by a recruiter is still sent as typed.
- **Send** on a scheduled interview tells the candidate the time and link by email and WhatsApp: for real where connected (an optional interview template with the first name, role, details and link), otherwise by a link that opens the recruiter's own app with the message ready.

## Template to create in Meta (category Utility)
    Hi {{1}}, there is an update on your application for {{2}}. You can see it here: {{3}} . Reply to this message if you have any questions.

## Not included
Replies are not received in Hirewith.
