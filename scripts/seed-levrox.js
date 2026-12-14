// Creates the Levrox company account and its 4 roles (6 seats) from "SOFTWARE STAFF REQUIREMENTS.docx".
// Usage: HIRING_URL=https://hirewith.whhoohh.com HIRING_INVITE=<code> node scripts/seed-levrox.js
// Optional HIRING_ADMIN_KEY puts Levrox on the Pay per hire plan (needed for 4 open roles).
// Writes the generated login to .levrox-credentials.txt (git-ignored). Safe to re-run: skips if the account exists.
const fs = require('fs');
const crypto = require('crypto');
const BASE = process.env.HIRING_URL || 'http://127.0.0.1:8787';
const INVITE = process.env.HIRING_INVITE;
if (!INVITE && !require('fs').existsSync('.levrox-credentials.txt')) { console.error('Set HIRING_INVITE (needed to create the account)'); process.exit(1); }
const EMAIL = 'levrox@hirewith.whhoohh.com'; // login id only, not a mailbox
const COMMON = 'Consultant / contractor engagement in Hyderabad for Levrox fintech software apps and systems. IMMEDIATE JOINERS ONLY: 0-day notice period, able to join within 48 hours.';
const stage = (id, name, type, template, extra = {}) => ({ id, name, type, ...extra, message: template ? { channels: ['email', 'whatsapp'], template } : undefined });
const journey = (testLine) => [
  stage('applied', 'Applied', 'start', 'Hi {{name}}, thanks for applying for {{role}} at {{company}}. We are hiring immediate joiners (0-day notice) and will review your profile today.'),
  stage('shortlisted', 'Shortlisted', 'stage', 'Hi {{name}}, your profile for {{role}} at {{company}} is shortlisted. Next is a short online assignment, shared shortly.', { autoAdvanceMin: 70 }),
  stage('assignment', 'Assignment', 'assignment', 'Hi {{name}}, please complete the {{role}} assignment here: {{link}}. It takes about 20 minutes.'),
  stage('walkin', 'Walk-in test', 'stage', `Hi {{name}}, we would like you to take the walk-in test for {{role}}. ${testLine} A recruiter will confirm the time and address.`),
  stage('offer', 'Offer', 'stage', 'Hi {{name}}, we would like to offer you the {{role}} contract at {{company}}. Details to follow on email.'),
  stage('joined', 'Joined', 'end'),
  stage('rejected', 'Not moving forward', 'end', 'Hi {{name}}, thank you for your time. We are not moving ahead with {{role}} at {{company}} this time.'),
];

const ROLES = [
  {
    title: 'Lead Automation SDET & Linux Test Runner', seats: 'Seats #1 and #4',
    form: {
      headcount: '2', salary: 'Rs. 55,000 per month each (Rs. 6.6 LPA), contract', locations: 'Hyderabad', workMode: 'onsite', minYears: '0',
      mustHave: 'pytest, playwright, linux, bash, git, docker', niceToHave: 'vitest, typescript, javascript, chrome devtools, websocket, ubuntu',
      description: `${COMMON}\n\nWhat you do: run automated test scripts on Linux and test browser layouts.\n\nEducation: B.Tech/B.E. in CS, IT or ECE (2023-2026 graduates from strong technical colleges such as IIIT-H, NIT Warangal, BITS Hyderabad, JNTU, Osmania) OR 1-3 years of commercial QA automation experience.\n\nMust have: pytest (run Python tests in a terminal, read pass/fail logs); Playwright or Vitest in TypeScript/JavaScript with Chrome DevTools (inspect <input> elements, Network/WebSocket tab); Ubuntu Linux CLI and Bash (.sh scripts, git, Docker) without a GUI.\n\nMust be able to take a 30-minute walk-in test tomorrow and join within 48 hours.`,
      assignmentQuestions: 'Paste a short pytest test and the pass/fail output it produces. Explain how you read a failure in the log.\nDescribe how you would automate a login form in Playwright and check a WebSocket message in the Chrome DevTools Network tab.\nWrite the Ubuntu commands to clone a git repo, build a Docker image and run its tests, and say what each command does.',
      assignmentKeywords: 'pytest, playwright, websocket, docker, bash, git', assignmentDueDays: '1', hiringManager: 'Levrox', onBehalfOf: 'Levrox',
    }, test: 'The test is 30 minutes: run pytest on a Linux terminal and write one Playwright test.',
  },
  {
    title: 'Mobile Hardware Lab & ADB Benchmark Engineer', seats: 'Seat #2',
    form: {
      headcount: '1', salary: 'Rs. 45,000 per month (Rs. 5.4 LPA), contract', locations: 'Hyderabad', workMode: 'onsite', minYears: '0',
      mustHave: 'adb, scrcpy, android, python, usb', niceToHave: 'xcode, ios, iot, embedded, logcat, benchmark, dumpsys',
      description: `${COMMON}\n\nWhat you do: operate 8 test phones, a vibration shaker table and a mechanical screen tapper from a computer to generate benchmark tables.\n\nEducation: B.Tech/B.E. in CS, IT, ECE or Electrical/Instrumentation, OR MCA / B.Sc. Computer Science with 1-3 years in mobile app QA (Android/iOS) or embedded/IoT hardware testing.\n\nMust have: Android adb mastery (adb devices, install, logcat, dumpsys battery) over USB; scrcpy to mirror and control multiple phones from a Linux PC; iOS/Xcode basics (install test apps on iPhones, test iOS Safari extensions); comfort with 10-port industrial USB hubs, shaker table and solenoid tapper rig, and running Python benchmark scripts (run_ipo_benchmarks.py).`,
      assignmentQuestions: 'Write the adb commands you would use to list connected phones, install an APK, capture logs and read battery stats. Say what each does.\nHow would you control and mirror 8 phones from one Linux PC with scrcpy? What problems can you expect with USB hubs?\nHow would you install a test app on an iPhone from a Mac using Xcode?',
      assignmentKeywords: 'adb devices, adb install, logcat, dumpsys, scrcpy, xcode', assignmentDueDays: '1', hiringManager: 'Levrox', onBehalfOf: 'Levrox',
    }, test: 'The test is hands-on: run adb commands on connected phones and a Python benchmark script.',
  },
  {
    title: 'Live Trading-Terminal QA & Dealing-Desk Specialist', seats: 'Seat #3',
    form: {
      headcount: '1', salary: 'Rs. 45,000 per month (Rs. 5.4 LPA), contract', locations: 'Hyderabad', workMode: 'onsite', minYears: '1',
      mustHave: 'nism, f&o, options, order, derivatives', niceToHave: 'zerodha, dhan, angel one, upstox, rms, dealing, crypto, binance, bybit, ftmo, tradovate, perpetual, drawdown',
      description: `${COMMON}\n\nThis is an experienced trader / dealing-desk operator, NOT a coder. You test real 1-lot orders on real accounts (Zerodha, Dhan, Binance etc.) during live market hours.\n\nEducation: any degree (B.Com, BBA, MBA Finance, B.Tech, B.Sc.) plus NISM Series-VIII (Equity Derivatives) certification (mandatory or strongly preferred).\n\nBackground: 1-4 years as stockbroker dealing-desk / RMS executive (Zerodha, Angel One, Motilal Oswal, Upstox, IIFL, KFintech, CAMS), former prop-desk F&O trader, or fintech trading-app QA tester.\n\nMust have: NSE/BSE/MCX order tickets (Limit, Market, SL, SL-M; MIS vs CNC/NRML; option chains, 0DTE; freeze quantities; STT/GST/brokerage); crypto perpetual futures (Binance/Bybit post-only maker, leverage, liquidation) and prop-firm rules (FTMO/Tradovate daily drawdown); Chrome Inspect to capture a bug snapshot.`,
      assignmentQuestions: 'Explain the difference between Limit, Market, SL and SL-M orders, and between MIS and CNC/NRML. When would you use each?\nWhat is a freeze quantity and what happens to an order above it? Which charges (STT, GST, brokerage) apply to an intraday options trade?\nExplain post-only maker orders and liquidation on crypto perpetual futures, and what a prop-firm daily drawdown limit means.',
      assignmentKeywords: 'sl-m, mis, nrml, freeze, stt, liquidation, drawdown', assignmentDueDays: '1', hiringManager: 'Levrox', onBehalfOf: 'Levrox',
    }, test: 'The test is practical: place and explain 1-lot test orders during market hours.',
  },
  {
    title: '24/7 NOC Watch Officer', seats: 'Seats #5 and #6',
    form: {
      headcount: '2', salary: 'Rs. 30,000 per month each (Rs. 3.6 LPA), contract', locations: 'Hyderabad', workMode: 'onsite', minYears: '0',
      mustHave: 'monitoring, linux, networking, dns, http', niceToHave: 'grafana, noc, devops, support, sop, ping, latency, razorpay, upi',
      description: `${COMMON}\n\nControl-room role: watch two 55-inch dashboard walls for server health, payment gateways and refund logs, and approve emergency failovers with two physical YubiKeys. Rotational 8-hour shifts (morning, evening or night) in a no-mobile-phone security room. Assumed split: one day/evening and one night seat.\n\nEducation: B.Tech/B.E./BCA/B.Sc. (CS/IT) freshers (2024-2026) OR 0-2 years as NOC engineer, L1 DevOps support or technical support executive in Hyderabad.\n\nMust have: live dashboard and alert monitoring (Grafana style panels, UPI/Razorpay/Paddle uptime, refund logs); strict SOP discipline (follow a printed checklist, tap YubiKey 5C for two-person verification); basic Linux and networking (ping latency, DNS, Wi-Fi vs 5G failover, HTTP 200 vs 500); willingness for rotational shifts.`,
      assignmentQuestions: 'What do HTTP 200 and 500 mean? What would you check first if a payment gateway starts returning 500?\nExplain ping latency and DNS in plain words, and what failover from Wi-Fi to 5G means.\nAn alert says two-person verification is needed for a failover, but you think the SOP step is unnecessary. What do you do and why?',
      assignmentKeywords: '200, 500, dns, latency, failover, sop, escalate', assignmentDueDays: '1', hiringManager: 'Levrox', onBehalfOf: 'Levrox',
    }, test: 'The test is a 30-minute SOP and monitoring exercise.',
  },
  {
    title: 'FinTech App Developer (UI/UX)', seats: 'Seat #7 (added 2 Dec)',
    form: {
      headcount: '1', salary: 'To be confirmed by Levrox', locations: 'Hyderabad', workMode: 'onsite or hybrid', minYears: '2',
      mustHave: 'ui, ux, figma, fintech, mobile', niceToHave: 'react, react native, flutter, design system, accessibility, wireframe, prototype, trading, payments, upi, typescript',
      description: 'Design and build the user interface and experience of Levrox fintech apps (trading, payments, onboarding, dashboards).\n\nMust have: hands-on FinTech app development or design experience with a strong UI/UX focus; wireframes, prototypes and design systems in Figma; mobile and web interfaces; accessibility and usability testing; working with developers on React, React Native or Flutter front ends. Portfolio or shipped apps expected.\n\nEngagement type, pay and joining time to be confirmed by Levrox.',
      assignmentQuestions: 'Pick a fintech app you use (trading, payments or banking). Name three UX problems in it and how you would fix each.\nHow would you design the order ticket of a trading app so a user cannot place a wrong order by mistake?\nWhich design tools and handoff process do you use with developers? Describe your design-system approach (tokens, components).',
      assignmentKeywords: 'figma, design system, accessibility, wireframe, prototype, usability, tokens', assignmentDueDays: '2', hiringManager: 'Levrox', onBehalfOf: 'Levrox',
    }, test: 'The next step is a portfolio review and a 30-minute design task.',
  },
  {
    title: 'FinTech Content Strategist (Social, Blog, SEO, AEO, GEO)', seats: 'Seat #8 (added 2 Dec)',
    form: {
      headcount: '1', salary: 'To be confirmed by Levrox', locations: 'Hyderabad', workMode: 'onsite or hybrid', minYears: '2',
      mustHave: 'seo, content, fintech, blog, social media', niceToHave: 'aeo, geo, schema, faq, keyword research, search console, linkedin, copywriting, analytics, llm, sebi, compliance',
      description: 'Create and run fintech content for social platforms and blogs, built to rank in search and to be cited by answer engines.\n\nMust have: FinTech or finance content development experience; strong SEO, AEO (answer engine optimization) and GEO (generative engine optimization) understanding: entities, FAQ and schema markup, E-E-A-T, citations in AI answers; blog and social publishing (LinkedIn, X, Instagram, YouTube); keyword research and Search Console reporting; accuracy and regulatory awareness for finance content (no return guarantees).\n\nEngagement type, pay and joining time to be confirmed by Levrox.',
      assignmentQuestions: 'Write a 120-word LinkedIn post explaining what an SL-M order is to retail traders. Keep it accurate and compliant, with no promise of returns.\nWhat is the difference between SEO, AEO (answer engine optimization) and GEO (generative engine optimization)? Give one concrete tactic for each.\nOutline a blog post for the query "how to start a SIP in India": the headings, the FAQ questions, and the schema you would add.',
      assignmentKeywords: 'schema, faq, e-e-a-t, entity, citations, search console, compliance, sebi', assignmentDueDays: '2', hiringManager: 'Levrox', onBehalfOf: 'Levrox',
    }, test: 'The next step is a short writing-sample review.',
  },
];

async function call(m, u, b, ck) {
  const r = await fetch(BASE + '/api' + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}
(async () => {
  const password = crypto.randomBytes(9).toString('base64url');
  let a = { s: 0 };
  const saved = fs.existsSync('.levrox-credentials.txt') && /password: (\S+)/.exec(fs.readFileSync('.levrox-credentials.txt', 'utf8'));
  if (saved && (await call('POST', '/login', { email: EMAIL, password: saved[1] })).s === 200) a = { s: 409 }; // already registered: add missing roles only
  else a = await call('POST', '/register', { name: 'Levrox', email: EMAIL, password, invite: INVITE });
  if (a.s === 409) { // account exists: sign in with the saved login and add any missing roles
    const m = fs.existsSync('.levrox-credentials.txt') && /password: (\S+)/.exec(fs.readFileSync('.levrox-credentials.txt', 'utf8'));
    if (!m) { console.log('Levrox account exists but .levrox-credentials.txt is missing; cannot add roles.'); return; }
    a = await call('POST', '/login', { email: EMAIL, password: m[1] });
    if (a.s !== 200) throw new Error('login with saved credentials failed (password changed?)');
    const have = new Set((await call('GET', '/roles', null, a.ck)).j.map((r) => r.title));
    for (const R of ROLES.filter((x) => !have.has(x.title))) {
      const r = await call('POST', '/roles', { title: R.title, form: R.form }, a.ck);
      if (r.s !== 201) throw new Error('role failed: ' + JSON.stringify(r.j));
      await call('PUT', '/roles/' + r.j.id, { journey: journey(R.test), agent: { target: R.form.headcount * 5, minScore: 60, maxRounds: 5 } }, a.ck);
      console.log(`${R.seats}: ${R.title} -> ${BASE}/apply/${r.j.slug}`);
    }
    console.log('Existing account: missing roles added.'); return;
  }
  if (a.s !== 200) throw new Error('register failed: ' + JSON.stringify(a.j));
  if (process.env.HIRING_ADMIN_KEY) { // Levrox needs several open roles: put it on Pay per hire
    const pr = await fetch(BASE + '/api/admin/plan', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': process.env.HIRING_ADMIN_KEY }, body: JSON.stringify({ email: EMAIL, plan: 'perhire' }) });
    if (!pr.ok) throw new Error('could not set plan');
  } else console.log('HIRING_ADMIN_KEY not set: Levrox stays on the Free plan (1 role). Set it to start on Pay per hire.');
  fs.writeFileSync('.levrox-credentials.txt', `${BASE}\nlogin: ${EMAIL}\npassword: ${password}\n`);
  for (const R of ROLES) {
    const title = R.title;
    const r = await call('POST', '/roles', { title, form: R.form }, a.ck);
    if (r.s !== 201) throw new Error('role failed: ' + JSON.stringify(r.j));
    const u = await call('PUT', '/roles/' + r.j.id, { journey: journey(R.test), agent: { target: R.form.headcount * 5, minScore: 60, maxRounds: 5 } }, a.ck);
    if (u.s !== 200) throw new Error('journey failed: ' + JSON.stringify(u.j));
    console.log(`${R.seats}: ${title} -> ${BASE}/apply/${r.j.slug}`);
  }
  console.log('Login saved to .levrox-credentials.txt');
})().catch((e) => { console.error(e.message); process.exit(1); });
