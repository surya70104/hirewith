# FEAT-035: Interview reminders and the duplicate finder

- Status: Shipped (rebuilt app only)
- Journey: 07, 05

## Interview reminders
- A day before and an hour before an interview, the candidate gets a reminder (email, and WhatsApp when the automatic WhatsApp template is set up) and the company gets an email.
- Only for interviews whose details the recruiter already sent with **Send** (rule from FEAT-032: nobody is told until Send is clicked). A reminder is never the first contact.
- The day-before reminder goes only if the details were sent at least a day ahead; the hour-before one only if they were sent at least two hours ahead. A missed reminder is skipped, never sent late. If both are due at once (the app was off), only the later one goes.
- Changing the interview time clears this, so reminders pause until Send is clicked again with the new time.
- Candidates must have consented and been approved for outreach. A company can switch candidate reminders and its own reminders off in Account, Notifications.
- A background loop checks every five minutes while the app is running. It starts with the app; `HIRING_NO_SCHEDULER=1` turns it off. One running copy of the app is assumed.

## Stage-change messages (already built, FEAT-004)
Moving a candidate to a stage sends that stage's message over the channels set on the stage, when the candidate consented and outreach is approved. WhatsApp goes automatically only with an approved template (FEAT-031).

## Duplicate finder
- A candidate is flagged when another candidate of the same company has the same email or the same phone, in this role or any other.
- Emails are compared without dots and `+tags` (a.b+x@gmail.com is ab@gmail.com), phones by their last ten digits.
- It only flags. Nothing is merged or blocked, because two people can share a family phone. The panel lists the other applications with their role, stage and verdict, and why they matched.
