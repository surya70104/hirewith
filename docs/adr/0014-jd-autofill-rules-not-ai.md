# 0014: Fill the role form from a job description with rules, not AI

- Status: Accepted
- Date: 2026-12-14
- Decided by: team

## Context
Managers have job descriptions as PDF, Word or Excel files. The app has no dependencies (ADR-0001), no AI key, and runs on a free plan.

## Decision
Read the file and map it to the form with fixed rules. Fill the form only; a person reviews and creates the role. Never fill the salary field, and drop salary or budget lines from the description (ADR-0008).

## Consequences
No cost and no data leaves the app. Documents with clear headings fill well; free-form prose fills only partly, so the form says which fields to check.

## Alternatives considered
An AI model: better on messy text, but needs a paid key and sends client documents outside. It can be added later as an optional company setting.

## Applies to
Journey 02, FEAT-027, `POST /api/roles/from-jd`.
