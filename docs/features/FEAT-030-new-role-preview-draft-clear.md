# FEAT-030: Preview, saved draft and Clear on the new role form

- Status: Shipped (rebuilt app only)
- Journey: 02

## Problem
A half-filled role form was lost when the page closed, the apply page could only be seen after the role was public, and starting over meant emptying fields one by one.

## Outcome
- **Preview** shows the apply page as applicants would see it, before the role exists. Nothing can be sent from it.
- The form is **saved as a draft** in the browser as you type, one per company, and comes back when New role is opened again. Creating the role removes it.
- **Clear** empties the form and the draft, after a confirmation.

## Acceptance
- The preview never shows salary, scoring rules or other private fields.
- A draft belongs to the signed-in company and is not sent to the server.
