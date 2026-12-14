# Posting a role on LinkedIn

Rules: ADR-0009. Needs the owner's go ("post it"). Text from `.prompts/posts/`.

## A. Post on Ravi's profile
1. Feed → "Start a post". Check the composer header shows **Ravi RS Nadimpalli**, "Post to Anyone".
2. Paste the profile version (first person). The editor is a contenteditable; insert text with `document.execCommand('insertText', ...)` (it lives inside the `#interop-outlet` shadow root in some layouts).
3. Post. Confirm the toast "Post successful".

## B. Post on the Whhoohh page
1. Open https://www.linkedin.com/company/whhoohh/ (redirects to admin `/company/112416542/admin/dashboard/`). Never use Autodit or DIG-IOT-AI pages.
2. Create → Start a post. Confirm the header says **Whhoohh [who-ooh]**.
3. Paste the company-voice version. Post. If LinkedIn offers "Invite 25 qualified candidates... turn your post into a job", choose **No thanks** (it's a paid trial) unless the owner asked for a job listing.

## C. Free job listing (Whhoohh page)
1. Whhoohh admin → Create → **Post a free job**.
2. Title: replace any prefilled old title (e.g. "Content & SEO Lead") with the role's title. Continue.
3. Replace LinkedIn's generated description entirely with our JD (`.prompts/jd/`), ending with the Hirewith apply link `?src=linkedin-jobs`.
4. Job settings:
   - Screening questions: keep "comfortable commuting to this job's location"; **remove** "Can you start immediately?" (rejects people serving notice) and the degree question unless the role needs it.
   - Rejection emails: fine (only essential questions trigger them).
   - Applicant emails: should go to **rs@whhoohh.com** (change if LinkedIn prefilled the personal Gmail; needs that address verified on the account).
   - **#Hiring frame: choose "No, don't add the photo frame"** unless asked.
5. Continue → "Promote your job" page: **do not enter card details**. Click **Continue with limited reach** (free).
6. Confirm the hiring dashboard shows the job **Active**. Free jobs pause after 14 days or 8 applicants; re-open or ask the owner about promotion then.
7. Applicants land in LinkedIn's Applicants tab: bring them into Hirewith (journey 04).

## D. Record
Add each post/listing URL and date to the client file (`docs/clients/<client>/`) and, once FEAT-024 ships, to the role's postings log.
