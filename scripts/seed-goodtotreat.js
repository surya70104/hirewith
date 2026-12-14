// Creates the Good To Treat company account and its 6 Delhi NCR roles (from the "WE ARE HIRING | GOOD TO TREAT" poster, 3 Dec 2026).
// Usage: HIRING_URL=https://hirewith.whhoohh.com HIRING_INVITE=<code> node scripts/seed-goodtotreat.js
// ONLY="<part of a title>" opens just the matching role(s). Use a Pay per hire invite (6 open roles; Free allows 1), or set HIRING_ADMIN_KEY to move the account to Pay per hire.
// Writes the generated login to .goodtotreat-credentials.txt (git-ignored). Safe to re-run: adds only missing roles.
const fs = require('fs');
const crypto = require('crypto');
const BASE = process.env.HIRING_URL || 'http://127.0.0.1:8787';
const INVITE = process.env.HIRING_INVITE;
const CRED = '.goodtotreat-credentials.txt';
const EMAIL = 'goodtotreat@hirewith.whhoohh.com'; // login id only, not a mailbox
const CO = 'Good To Treat';
const COMMON = 'Good To Treat is a food-waste marketplace: restaurants, bakeries and stores sell their unsold good food as Surprise Bags at a lower price, so less food is wasted. We are growing in Delhi NCR and hiring people who care about food, technology and marketing and want to build something from the ground up.';
const PORTFOLIO = 'Please add a link to your portfolio (Drive, Behance, Instagram or YouTube) in your application.';
const stage = (id, name, type, template, extra = {}) => ({ id, name, type, ...extra, message: template ? { channels: ['email', 'whatsapp'], template } : undefined });
const journey = (next) => [
  stage('applied', 'Applied', 'start', 'Hi {{name}}, thanks for applying for {{role}} at {{company}}. We will review your profile and portfolio this week.'),
  stage('shortlisted', 'Shortlisted', 'stage', 'Hi {{name}}, your profile for {{role}} at {{company}} is shortlisted. Next is a short assignment, shared shortly.', { autoAdvanceMin: 120 }),
  stage('assignment', 'Assignment', 'assignment', 'Hi {{name}}, please complete the {{role}} assignment here: {{link}}.'),
  stage('interview', 'Interview', 'stage', `Hi {{name}}, we would like to meet you for {{role}}. ${next} A recruiter will confirm the time.`),
  stage('offer', 'Offer', 'stage', 'Hi {{name}}, we would like to offer you the {{role}} position at {{company}}. Details to follow on email.'),
  stage('joined', 'Joined', 'end'),
  stage('rejected', 'Not moving forward', 'end', 'Hi {{name}}, thank you for your time. We are not moving ahead with {{role}} at {{company}} this time.'),
];
const base = { headcount: '1', salary: 'To be confirmed by Good To Treat', locations: 'Delhi NCR', workMode: 'onsite', hiringManager: CO, onBehalfOf: CO };

const ROLES = [
  {
    title: 'Business Development Manager (BDM)',
    form: { ...base, minYears: '2', assignmentDueDays: '2',
      mustHave: 'business development, sales, merchant acquisition, negotiation, field sales', niceToHave: 'restaurant, food, f&b, qsr, zomato, swiggy, magicpin, eazydiner, crm, b2b, partnerships, hyperlocal',
      description: `${COMMON}\n\nWhat you do: sign up restaurants, bakeries, cafes, cloud kitchens and grocery stores across Delhi NCR as Good To Treat merchant partners; own a territory pipeline from first visit to first live Surprise Bag; build partnerships with chains and malls.\n\nMust have: 2+ years in B2B or field sales, ideally merchant acquisition for a food, delivery or hyperlocal platform; strong local network with restaurant owners; confident in Hindi and English; own two-wheeler preferred.`,
      assignmentQuestions: 'A busy bakery owner in Lajpat Nagar says "I do not have leftover food, and I do not want my brand sold cheap." How do you respond and close the sign-up?\nPlan your first 30 days in one Delhi NCR area: which merchants you target, how many visits a day, and the numbers you would track.\nTell us about one merchant or B2B deal you closed: who decided, what objection you handled, and the result.',
      assignmentKeywords: 'objection, pipeline, visits, conversion, territory, follow-up, target' },
    next: 'The interview is with the founders and includes a short role-play of a merchant pitch.',
  },
  {
    title: 'Digital Growth & Performance Marketing Manager',
    form: { ...base, minYears: '3', assignmentDueDays: '2',
      mustHave: 'performance marketing, meta ads, google ads, analytics, growth', niceToHave: 'app install, cac, ltv, roas, firebase, appsflyer, branch, ga4, a/b testing, referral, crm, retention, d2c, food',
      description: `${COMMON}\n\nWhat you do: own customer growth for the app in Delhi NCR: paid campaigns on Meta and Google (app installs and orders), referral and retention loops, landing pages, and weekly reporting on CAC, conversion and repeat orders.\n\nMust have: 3+ years running performance campaigns with your own budget responsibility; hands-on Meta Ads Manager and Google Ads; GA4 or an attribution tool (AppsFlyer, Branch, Firebase); comfort with spreadsheets and A/B tests. Consumer app or D2C food experience is a plus.`,
      assignmentQuestions: 'You have Rs 1,00,000 for the first month to get first orders in Delhi NCR. How do you split it across channels, and what CAC and conversion targets do you set?\nInstalls are cheap but only 8% of new users place an order. List the causes you would check and the experiments you would run.\nShare a campaign you ran: the goal, the numbers before and after, and what you learned.',
      assignmentKeywords: 'cac, roas, conversion, retention, a/b, attribution, funnel, budget' },
    next: 'The interview includes a walk-through of a campaign you ran.',
  },
  {
    title: 'Social Media & Content Manager',
    form: { ...base, minYears: '2', assignmentDueDays: '2',
      mustHave: 'social media, instagram, content, copywriting, content calendar', niceToHave: 'reels, linkedin, youtube shorts, influencer, community, canva, meta business suite, food, hindi, analytics',
      description: `${COMMON}\n\nWhat you do: run Good To Treat's Instagram, LinkedIn and YouTube Shorts; plan the monthly content calendar; write captions and scripts in English and Hinglish; work with the designer and video editor; manage influencer and creator collaborations and community replies.\n\nMust have: 2+ years managing brand social accounts with growth you can show; strong writing; trend sense for food and Delhi culture. ${PORTFOLIO}`,
      assignmentQuestions: 'Write three Instagram captions (English or Hinglish) for a Surprise Bag from a Delhi bakery: one fun, one about saving food, one about the price.\nPlan one week of posts across Instagram and LinkedIn for the Delhi NCR launch: format, topic and goal of each post.\nShare links to two accounts or campaigns you ran and the results (reach, followers, saves or sales).',
      assignmentKeywords: 'calendar, reels, caption, engagement, reach, influencer, community' },
    next: 'The interview includes a review of your portfolio.',
  },
  {
    title: 'Graphic Designer',
    form: { ...base, minYears: '1', assignmentDueDays: '2',
      mustHave: 'graphic design, photoshop, illustrator, social media creatives, branding', niceToHave: 'figma, canva, after effects, packaging, typography, motion, food, ui, print',
      description: `${COMMON}\n\nWhat you do: design social media posts, carousels and stories, ad creatives, merchant posters and in-store standees, and app banners, while keeping the brand consistent.\n\nMust have: 1+ years of design work (freshers with a strong portfolio are welcome); Photoshop and Illustrator, Figma or Canva; good typography and layout; fast turnarounds. ${PORTFOLIO}`,
      assignmentQuestions: 'Share your portfolio link and point to the two pieces you are proudest of. Say what the brief was and what you decided.\nDescribe how you would design a poster for a restaurant counter that tells customers they can buy unsold food as a Surprise Bag. What goes on it, in what order?\nWhich tools do you use for social creatives and for print, and how do you prepare files for a printer?',
      assignmentKeywords: 'portfolio, brief, hierarchy, typography, brand, print, cmyk' },
    next: 'The next step is a portfolio review and a short design task.',
  },
  {
    title: 'Video Editor / Reels Editor',
    form: { ...base, minYears: '1', assignmentDueDays: '2',
      mustHave: 'video editing, reels, premiere pro, capcut, short-form video', niceToHave: 'after effects, davinci resolve, final cut, motion graphics, color grading, sound design, shooting, food, youtube shorts',
      description: `${COMMON}\n\nWhat you do: edit Instagram Reels and YouTube Shorts (food stories, merchant features, customer reactions, trends); add captions, music, motion text and sound; sometimes shoot on a phone at partner restaurants.\n\nMust have: 1+ years editing short-form video (freshers with a strong reel portfolio are welcome); Premiere Pro, CapCut, DaVinci Resolve or Final Cut; a sense of hooks, pacing and trends. ${PORTFOLIO}`,
      assignmentQuestions: 'Share links to three reels or shorts you edited and say what you did on each (edit, captions, motion, sound).\nHow would you hook viewers in the first two seconds of a reel about opening a Good To Treat Surprise Bag?\nWhich editing tools and workflow do you use, and how fast can you turn around a 30-second reel from raw footage?',
      assignmentKeywords: 'hook, pacing, captions, transitions, sound, premiere, capcut' },
    next: 'The next step is a review of your reels and a short editing task.',
  },
  {
    title: 'Customer & Merchant Success Executive',
    form: { ...base, minYears: '0', assignmentDueDays: '1',
      mustHave: 'customer support, communication, hindi, english, problem solving', niceToHave: 'merchant onboarding, freshdesk, zendesk, whatsapp business, crm, excel, food delivery, e-commerce, escalation',
      description: `${COMMON}\n\nWhat you do: help customers with orders, pickups and refunds on chat, WhatsApp and phone; onboard new merchants and train them to list Surprise Bags; check in with merchants to keep them active and solve issues; log feedback for the product team.\n\nMust have: clear spoken and written Hindi and English; patience and ownership; basic Excel or Google Sheets. Freshers are welcome; 0-2 years in support for a food delivery, e-commerce or app company is a plus.`,
      assignmentQuestions: 'A customer reached the store at closing time and the Surprise Bag was already gone. They are angry on WhatsApp. Write your reply.\nA new cafe partner has not listed any bags in a week. What do you do, step by step?\nHow would you track customer and merchant issues so the same problem does not keep coming back?',
      assignmentKeywords: 'apologise, refund, follow-up, escalate, onboarding, track, feedback' },
    next: 'The interview is a short call with a support scenario.',
  },
];

async function call(m, u, b, ck) {
  const r = await fetch(BASE + '/api' + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}
async function addRole(R, ck) {
  const r = await call('POST', '/roles', { title: R.title, form: R.form }, ck);
  if (r.s !== 201) throw new Error(`${R.title}: ${JSON.stringify(r.j)}`);
  const u = await call('PUT', '/roles/' + r.j.id, { journey: journey(R.next), agent: { target: R.form.headcount * 5, minScore: 60, maxRounds: 5 } }, ck);
  if (u.s !== 200) throw new Error('journey failed: ' + JSON.stringify(u.j));
  console.log(`${R.title} -> ${BASE}/apply/${r.j.slug}`);
}
(async () => {
  const saved = fs.existsSync(CRED) && /password: (\S+)/.exec(fs.readFileSync(CRED, 'utf8'));
  let a;
  if (saved) {
    a = await call('POST', '/login', { email: EMAIL, password: saved[1] });
    if (a.s !== 200) throw new Error('login with saved credentials failed (password changed?)');
  } else {
    if (!INVITE) throw new Error('Set HIRING_INVITE (needed to create the account)');
    const password = crypto.randomBytes(9).toString('base64url');
    a = await call('POST', '/register', { name: CO, email: EMAIL, password, invite: INVITE });
    if (a.s !== 200) throw new Error('register failed: ' + JSON.stringify(a.j));
    fs.writeFileSync(CRED, `${BASE}\nlogin: ${EMAIL}\npassword: ${password}\n`);
    console.log('Login saved to ' + CRED);
  }
  if (process.env.HIRING_ADMIN_KEY) {
    const pr = await fetch(BASE + '/api/admin/plan', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': process.env.HIRING_ADMIN_KEY }, body: JSON.stringify({ email: EMAIL, plan: 'perhire' }) });
    if (!pr.ok) throw new Error('could not set plan');
  }
  const have = new Set((await call('GET', '/roles', null, a.ck)).j.map((r) => r.title));
  const only = (process.env.ONLY || '').toLowerCase(); // e.g. ONLY="business development" to open just that role
  for (const R of ROLES.filter((x) => !have.has(x.title) && (!only || x.title.toLowerCase().includes(only)))) await addRole(R, a.ck);
  console.log('Done.');
})().catch((e) => { console.error(e.message); process.exit(1); });
