# FEAT-027: Fill a new role from a job description

- Status: In progress (branch `jd-autofill`)
- Journey: 02, 01
- ADRs: 0001, 0008, 0014

## Problem
A hiring manager already has the job description as a document or sheet, and retypes it field by field into the New role form.

## Outcome
Click Upload beside "Role details", choose a PDF, DOCX, XLSX, CSV or TXT file, and the New role form is filled. "File format" downloads a blank template in Word, Excel or PDF with every New role field except salary. The manager checks it and creates the role.

## Scope
- In: New role form; title, description, skills, experience, location, work mode, openings, hard requirements, screening questions and other fields the document labels.
- Out: salary and budget (ADR-0008), old `.doc` / `.xls` files, scanned PDFs with no text, AI extraction, creating the role without review.

## Design
- `POST /api/roles/from-jd` with `{text}` or `{name, data}` (base64, 5 MB at most) returns `{title, form, filled, notes}`. It saves nothing.
- PDF text is read in the browser with pdf.js, as for resumes. DOCX, XLSX, CSV and TXT are read on the server.
- Rules only: known labels and headings, then patterns for years, city, work mode, openings and certificates.

## Acceptance criteria
- [x] Given a labelled document, when it is uploaded, then the matching fields are filled.
- [x] Given a salary or budget line, then no filled field contains it and the manager is told.
- [x] Given an unreadable file, then a clear message says what to upload instead.

## Tests
`test/jd.test.js`.
