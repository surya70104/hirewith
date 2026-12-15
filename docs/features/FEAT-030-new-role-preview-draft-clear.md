# FEAT-030: Preview, saved draft and Clear on the new role form

- Status: Shipped (rebuilt app only)
- Journey: 02

## Problem
A half-filled role form was lost when the page closed, the apply page could only be seen after the role was public, and starting over meant emptying fields one by one.

## Outcome
- **Preview** (new role form and Requirements tab) shows the job as a job seeker sees it: role at a glance, description, skills, mandatory requirements and hiring process, without the application form.
- A new role is **saved as a draft** in the browser as you type, one per company, and comes back when New role is opened again. Creating the role removes it.
- **Clear** (both places) empties the form after a confirmation. On an existing role nothing is saved until Save changes, and a role cannot be saved without a title.

## Acceptance
- The preview never shows salary, scoring rules or other private fields.
- A draft belongs to the signed-in company and is not sent to the server.
