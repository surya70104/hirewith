"""The privacy policy, a page anyone can read without signing in (FEAT-036). Google needs a public link to it to let any account connect."""
from fastapi import APIRouter
from fastapi.responses import HTMLResponse

router = APIRouter()

PRIVACY = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hirewith privacy policy</title>
<style>
  body{margin:0;background:#F8FAFC;color:#0B1220;font:16px/1.7 -apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
  main{max-width:760px;margin:0 auto;padding:40px 22px 64px}
  .brand{display:inline-block;margin-bottom:24px;font-weight:700;font-size:20px;color:#0B1220;text-decoration:none}
  h1{font-size:32px;line-height:1.2;margin:0 0 6px;letter-spacing:-.02em}
  h2{font-size:19px;margin:34px 0 6px}
  p,li{color:#344054}
  ul{padding-left:22px}
  .when{color:#667085;font-size:14px;margin:0 0 24px}
  .box{background:#EFF6FF;border:1px solid #DBEAFE;border-radius:12px;padding:14px 18px;margin:22px 0}
  a{color:#1D4ED8}
</style>
</head>
<body>
<main>
<a class="brand" href="/">Hirewith</a>
<h1>Privacy policy</h1>
<p class="when">Last updated: 16 December 2026</p>
<p>Hirewith is a hiring workspace. Companies use it to publish jobs, receive applications, score and message applicants, and book interviews. This page explains what information the service handles and why.</p>

<h2>1. What we collect</h2>
<ul>
<li><b>Company account:</b> the company name, a work email address and a password. The password is stored only as a one-way hash.</li>
<li><b>Applicant details:</b> what a company enters about a candidate, or what a candidate submits when applying with their consent: name, email, phone, location, work history, resume, and answers to questions.</li>
<li><b>Messages:</b> the emails and WhatsApp messages sent through the service, kept so the company can see what was sent.</li>
<li><b>Connected accounts</b>, only if a company chooses to connect them: Google, LinkedIn, Telegram, WhatsApp and email services. See sections 3 and 4.</li>
</ul>

<h2>2. How we use it</h2>
<p>Only to provide the features a company asks for: showing applicants, scoring them, sending the messages the company chooses to send, scheduling interviews, and exporting the company's own data. We do not sell personal information and we do not use it for advertising.</p>

<h2>3. Google user data</h2>
<p>A company can connect its Google account. Hirewith then asks Google for these permissions, and uses each one only for the action named:</p>
<ul>
<li><b>Calendar:</b> to create, change and delete the interview events that Hirewith adds, with a Google Meet link, when the company schedules an interview.</li>
<li><b>Gmail, send only:</b> to send an email from the company's own address, such as interview details, only when the company clicks Send. Hirewith cannot read, list or delete anything in the mailbox.</li>
<li><b>Google Sheets:</b> to create a new spreadsheet and write a role's candidate list into it, only when the company clicks Export to Google Sheets.</li>
</ul>
<p>We store the permission token on our server, encrypted. A company can disconnect Google at any time in Messaging settings, or remove access at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>.</p>
<div class="box">Hirewith's use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements. We do not use Google user data to train artificial intelligence or machine learning models, and we do not use it for advertising.</div>

<h2>4. LinkedIn and Telegram</h2>
<p>If a company connects LinkedIn, Hirewith receives the member's name and the permission to publish a post, and publishes only a post the company has seen and confirmed. If a company enters a Telegram bot token, it is used only to post the company's own jobs to the channel the company names.</p>

<h2>5. Who else receives information</h2>
<p>Only the services needed to do what the company asked: the hosting and database that run Hirewith, and the providers the company connects itself (Google, LinkedIn, Telegram, Meta WhatsApp, and email services). They receive only what is needed for that action.</p>

<h2>6. Security</h2>
<p>The service is used over an encrypted connection. Passwords are hashed. Keys and tokens that companies save are stored encrypted. Each company can see only its own data.</p>

<h2>7. Keeping and deleting data</h2>
<ul>
<li>A company can download all of its data from the Account page, and can delete any candidate together with their messages, resume and questions.</li>
<li>A candidate can withdraw and delete their own data from their personal application page.</li>
<li>Information is kept while the company's account is active. To close a company account, contact us as described below.</li>
</ul>

<h2>8. Candidates</h2>
<p>The hiring company decides what to do with an applicant's information and is responsible for it. A candidate with a question about their data should contact the company they applied to.</p>

<h2>9. Changes and contact</h2>
<p>We may update this page, and the date at the top will change. For questions, or to ask us to delete a company account, use the Request access form on the <a href="/">home page</a> and describe your request.</p>
</main>
</body>
</html>
"""


@router.get("/privacy", response_class=HTMLResponse, include_in_schema=False)
def privacy():
    return PRIVACY
