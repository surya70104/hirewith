// Hard requirements cap the score of anyone missing them; a required screening question gates the apply page.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 9150 + Math.floor(Math.random() * 50);
const B = `http://127.0.0.1:${PORT}`;
let proc, dir;
async function call(m, u, b, ck) {
  const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whr-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_DATA: dir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('hard requirements and the screening question', async () => {
  const A = (await call('POST', '/api/register', { name: 'Levrox', email: 'l@lx.com', password: 'password1', invite: 'inv' })).ck;
  const form = { mustHave: 'growth, investor', hardRequirements: 'NISM Series VIII | NISM Series I | CFA\nZerodha | Dhan | Upstox', screeningQuestion: 'Which NISM certifications do you hold? Give the certificate number.' };
  const role = (await call('POST', '/api/roles', { title: 'Investor Growth Lead', form }, A)).j;
  assert.equal(role.form.hardRequirements, form.hardRequirements);
  const people = [
    { name: 'Has Both', skills: 'growth, investor', headline: 'Investor relations at Zerodha', text: 'Certified: NISM-Series-VIII Equity Derivatives' },
    { name: 'Roman One', skills: 'growth, investor', headline: 'Dealer at Dhan', text: 'NISM 1 (currency derivatives)' },
    { name: 'No Cert', skills: 'growth, investor', headline: 'Growth at Upstox' },
    { name: 'No Broker', skills: 'growth, investor', headline: 'Growth at Swiggy', text: 'CFA Level 2' },
    { name: 'Series Two', skills: 'growth, investor', headline: 'Zerodha', text: 'NISM Series II' },
  ];
  await call('POST', `/api/roles/${role.id}/import`, { candidates: people }, A);
  const cs = Object.fromEntries((await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.map((c) => [c.name, c]));
  assert.match(cs['Has Both'].reasons, /meets hard requirements/);
  assert.ok(cs['Has Both'].score > 30);
  assert.match(cs['Roman One'].reasons, /meets hard requirements/, 'NISM 1 counts as NISM Series I');
  assert.ok(cs['No Cert'].score <= 30); assert.match(cs['No Cert'].reasons, /missing requirement: NISM Series VIII/);
  assert.ok(cs['No Broker'].score <= 30); assert.match(cs['No Broker'].reasons, /missing requirement: Zerodha/);
  assert.match(cs['Series Two'].reasons, /missing requirement: NISM/, 'Series II is not Series I');

  // the apply page shows the question, never the hard requirements, and refuses an empty answer
  const pub = (await call('GET', '/api/public/role/' + role.slug)).j;
  assert.equal(pub.screeningQuestion, form.screeningQuestion);
  assert.ok(!JSON.stringify(pub).includes('Zerodha'), 'scoring terms stay private');
  const app = { name: 'Asha Rao', email: 'asha@x.com', consent: true, resumeUrl: 'https://drive.example.com/cv', about: 'Investor growth at Zerodha' };
  const no = await call('POST', '/api/public/apply/' + role.slug, app);
  assert.equal(no.s, 400); assert.match(no.j.error, /Which NISM/);
  assert.equal((await call('POST', '/api/public/apply/' + role.slug, { ...app, screening: 'NISM Series VIII, cert no. 12345' })).s, 200);
  const asha = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'Asha Rao');
  assert.match(asha.reasons, /meets hard requirements/, 'the screening answer counts towards the requirements');

  // several required questions, one per line: every one must be answered
  await call('PUT', '/api/roles/' + role.id, { form: { screeningQuestion: 'What is an SL-M order?\nHow do F&O margins work?' } }, A);
  const two = { ...app, email: 'b@x.com', name: 'Bala Rao' };
  const half = await call('POST', '/api/public/apply/' + role.slug, { ...two, screening: ['A stop-loss market order'] });
  assert.equal(half.s, 400); assert.match(half.j.error, /F&O margins/);
  assert.equal((await call('POST', '/api/public/apply/' + role.slug, { ...two, screening: ['A stop-loss market order', 'SPAN plus exposure margin'] })).s, 200);
  const bala = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'Bala Rao');
  assert.match(bala.text, /How do F&O margins work\?\nSPAN plus exposure margin/);

  // a LinkedIn / sourced candidate answers the same questions on their own page
  const imported = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'No Cert');
  const tok = String(imported.selfLink || '').split('/c/')[1];
  assert.ok(tok, 'candidate has a personal page link');
  let page = (await call('GET', '/api/public/cand/' + tok)).j;
  assert.deepEqual(page.knowledge, ['What is an SL-M order?', 'How do F&O margins work?']);
  assert.equal((await call('POST', `/api/public/cand/${tok}/knowledge`, { answers: ['x'] })).s, 400);
  assert.equal((await call('POST', `/api/public/cand/${tok}/knowledge`, { answers: ['Stop-loss market', 'SPAN + exposure'] })).s, 200);
  page = (await call('GET', '/api/public/cand/' + tok)).j;
  assert.equal(page.knowledge.length, 0); assert.equal(page.knowledgeDone, true);
  assert.equal((await call('POST', `/api/public/cand/${tok}/knowledge`, { answers: ['a', 'b'] })).s, 409, 'answered once');
  const nc = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'No Cert');
  assert.match(nc.text, /What is an SL-M order\?\nStop-loss market/);

  // changing the requirements rescores everyone already in the role
  await call('PUT', '/api/roles/' + role.id, { form: { hardRequirements: '' } }, A);
  const after = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'No Cert');
  assert.ok(after.score > 30);
});

test('knowledge answers are graded against the rubric, and PDF resume text sent at upload is scored', async () => {
  const A = (await call('POST', '/api/register', { name: 'Grade Co', email: 'g@g.com', password: 'password1', invite: 'inv' })).ck;
  const form = { mustHave: 'seo', screeningQuestion: 'What is an SL-M order?\nShare your portfolio link.\nHow do F&O margins work?',
    screeningRubric: 'stop loss|stop-loss; trigger; market order|at market\n\nspan; exposure; peak margin|upfront', niceToHave: 'nism' };
  const role = (await call('POST', '/api/roles', { title: 'Content Lead', form }, A)).j;
  assert.equal(role.form.screeningRubric, form.screeningRubric);
  const base = { consent: true, resumeUrl: 'https://example.com/cv' };
  await call('POST', '/api/public/apply/' + role.slug, { ...base, name: 'Good Answers', email: 'good@x.com', screening: ['A stop-loss order that becomes a market order once the trigger price is hit', 'https://x.design', 'SPAN plus exposure margin, collected upfront'] });
  await call('POST', '/api/public/apply/' + role.slug, { ...base, name: 'Weak Answers', email: 'weak@x.com', screening: ['Not sure', 'https://y.design', 'Margins are money'] });
  const cs = Object.fromEntries((await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.map((c) => [c.name, c]));
  assert.match(cs['Good Answers'].reasons, /knowledge answers 2\/2/, 'the portfolio question is not graded');
  assert.match(cs['Weak Answers'].reasons, /knowledge answers 0\/2/);
  assert.ok(cs['Good Answers'].score >= cs['Weak Answers'].score + 19);
  // imported candidates without answers are flagged, not penalised
  await call('POST', `/api/roles/${role.id}/import`, { candidates: [{ name: 'No Answers', text: 'seo' }] }, A);
  const na = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'No Answers');
  assert.match(na.reasons, /knowledge questions not answered yet/);
  // a PDF uploaded with its text: the text counts for scoring straight away
  const pdf = { name: 'cv.pdf', data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n% test\n').toString('base64') };
  const tok = String(na.selfLink).split('/c/')[1];
  const up = await call('POST', `/api/public/cand/${tok}/resume`, { resume: pdf, resumeText: 'Content lead at Zerodha. NISM Series VIII certified. Ten years of SEO for trading apps.' });
  assert.equal(up.s, 200);
  const after = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'No Answers');
  assert.match(after.reasons, /nice-to-have 1\/1/, 'NISM found in the resume text');
  assert.equal((await call('GET', `/api/candidates/${after.id}/resume-text`, null, A)).j.text.slice(0, 18), 'Content lead at Ze');
});

test('role templates and the pre-publish job description check', async () => {
  const A = (await call('POST', '/api/register', { name: 'Tpl Co', email: 'tp@tp.com', password: 'password1', invite: 'inv' })).ck;
  const B = (await call('POST', '/api/register', { name: 'Other Co', email: 'ot@ot.com', password: 'password1', invite: 'inv' })).ck;
  const thin = (await call('POST', '/api/roles', { title: 'Thin Role', form: { mustHave: 'seo', salary: 'Competitive' } }, A)).j;
  let ck = (await call('GET', `/api/roles/${thin.id}/check`, null, A)).j;
  assert.equal(ck.ok, false);
  assert.deepEqual(ck.items.filter((i) => !i.ok && !i.optional).map((i) => i.key).sort(), ['length', 'location', 'mode', 'questions', 'rubric', 'who']);
  assert.equal(ck.items.find((i) => i.key === 'salary').optional, true, 'salary is advice only');
  const good = { mustHave: 'seo, content', salary: '10-14 LPA', locations: 'Hyderabad', workMode: 'onsite',
    description: 'About the role\n' + 'You will own content for a trading app. '.repeat(10) + '\nWhat you need\n- In-house content at a broker\n- NISM VIII is a plus',
    screeningQuestion: 'What is an SL-M order?\nHow do F&O margins work?\nLink your best piece.', screeningRubric: 'stop loss; trigger; market\nspan; exposure\n' };
  await call('PUT', '/api/roles/' + thin.id, { title: 'Content & SEO Lead', form: good }, A);
  const src = thin;
  ck = (await call('GET', `/api/roles/${src.id}/check`, null, A)).j;
  assert.equal(ck.ok, true, JSON.stringify(ck.items.filter((i) => !i.ok)));
  const kit = (await call('POST', `/api/roles/${src.id}/sharekit`, {}, A)).j;
  assert.equal(kit.check.ok, true); assert.match(kit.links.naukri, /\?src=naukri$/);
  // save as a template, then start a new role from it
  const t = (await call('POST', '/api/role-templates', { fromRole: src.id, name: 'Fintech content' }, A)).j;
  assert.equal((await call('GET', '/api/role-templates', null, A)).j.length, 1);
  assert.equal((await call('GET', '/api/role-templates', null, B)).j.length, 0, 'templates are private to the company');
  assert.equal((await call('GET', '/api/role-templates/' + t.id, null, B)).s, 404);
  await call('PUT', '/api/roles/' + src.id, { status: 'closed' }, A); // free plan: one open role
  const copy = (await call('POST', '/api/roles', { template: t.id, title: 'Content Lead (Mumbai)', form: { locations: 'Mumbai' } }, A)).j;
  assert.equal(copy.title, 'Content Lead (Mumbai)'); assert.equal(copy.form.locations, 'Mumbai');
  assert.equal(copy.form.screeningRubric, good.screeningRubric); assert.equal(copy.form.salary, '10-14 LPA');
  assert.equal((await call('POST', '/api/roles', { template: 'nope' }, A)).s, 404);
  assert.equal((await call('DELETE', '/api/role-templates/' + t.id, null, A)).s, 200);
});

test('weighted scoring: per-role weights, a breakdown, and no pile-up at 100', async () => {
  const A = (await call('POST', '/api/register', { name: 'W Co', email: 'w@w.com', password: 'password1', invite: 'inv' })).ck;
  const form = { mustHave: 'figma, ux', niceToHave: 'trading, f&o, watchlist, react native, design system', preferredCompanies: 'Zerodha, Groww, Upstox',
    minYears: '2', locations: 'Hyderabad', screeningQuestion: 'Explain SL-M\nDesign a watchlist row', screeningRubric: 'stop loss; trigger; market\nltp; change; volume',
    scoreWeights: 'must 20, knowledge 40, domain 20, experience 10, nice 5, location 5, resume 0' };
  const role = (await call('POST', '/api/roles', { title: 'Product Designer', form }, A)).j;
  const base = { consent: true, resumeUrl: 'https://x/cv', location: 'Hyderabad', years: 3 };
  await call('POST', '/api/public/apply/' + role.slug, { ...base, name: 'Star', email: 's@x.com', skills: 'figma, ux', about: 'Designer at Zerodha and Groww; trading and f&o screens',
    screening: ['A stop loss that becomes a market order at the trigger', 'LTP, day change and volume'] });
  await call('POST', '/api/public/apply/' + role.slug, { ...base, name: 'Keyword', email: 'k@x.com', skills: 'figma, ux, trading, f&o, watchlist, react native, design system', about: 'Agency designer',
    screening: ['not sure', 'a nice row'] });
  const cs = Object.fromEntries((await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.map((c) => [c.name, c]));
  assert.equal(cs.Star.score, 100);
  assert.ok(cs.Keyword.score < 50, `keyword stuffing without knowledge or domain stays low: ${cs.Keyword.score}`);
  assert.match(cs.Star.reasons, /score parts: must 20\/20, nice 5\/5, experience 10\/10, location 5\/5, domain 20\/20, knowledge 40\/40/);
  assert.doesNotMatch(cs.Star.reasons, /resume/, 'a part weighted 0 is left out');
});

test('interviews: schedule, list, message without an address, candidate page, rating', async () => {
  const A = (await call('POST', '/api/register', { name: 'Iv Co', email: 'iv@iv.com', password: 'password1', invite: 'inv' })).ck;
  const Bk = (await call('POST', '/api/register', { name: 'Other', email: 'ot2@ot.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Product Designer', form: { mustHave: 'figma' } }, A)).j;
  await call('POST', `/api/roles/${role.id}/import`, { candidates: [{ name: 'Abhinav R V', email: 'ab@x.com', phone: '97990 41790', text: 'figma' }] }, A); // import: the apply page is rate-limited per IP
  const c = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates[0];
  const at = new Date(Date.now() + 5 * 3600e3).toISOString();
  const r1 = await call('POST', `/api/candidates/${c.id}/interviews`, { at, mode: 'online', link: 'https://meet.google.com/abc-defg-hij', interviewer: 'Ravi' }, A);
  assert.equal(r1.s, 201); const iv = r1.j.interview; assert.equal(iv.status, 'scheduled');
  assert.equal((await call('POST', `/api/candidates/${c.id}/interviews`, { mode: 'in-person' }, A)).j.interview.status, 'tbd', 'no time yet');
  assert.equal((await call('POST', `/api/candidates/${c.id}/interviews`, { at }, Bk)).s, 404, 'other companies cannot schedule');
  const list = (await call('GET', '/api/interviews', null, A)).j;
  assert.equal(list.length, 2); assert.equal(list[0].candidate.name, 'Abhinav R V'); assert.match(list[0].gcal, /calendar\.google\.com.*add=ab%40x\.com/);
  const msg = (await call('GET', `/api/candidates/${c.id}/interviews/${iv.id}/message`, null, A)).j.text;
  assert.match(msg, /^Hi Abhinav, your interview for the Product Designer role/); assert.match(msg, /meet\.google\.com\/abc-defg-hij/); assert.match(msg, /IST/);
  const inp = list.find((x) => x.mode === 'in-person');
  const m2 = (await call('GET', `/api/candidates/${c.id}/interviews/${inp.id}/message`, null, A)).j.text;
  assert.match(m2, /in person at our office in Hyderabad\. We will share the address/);
  const tok = String(c.selfLink).split('/c/')[1];
  const page = (await call('GET', '/api/public/cand/' + tok)).j;
  assert.equal(page.interviews.length, 2); assert.equal(page.interviews[0].link, 'https://meet.google.com/abc-defg-hij');
  const up = await call('PUT', `/api/candidates/${c.id}/interviews/${iv.id}`, { status: 'done', rating: 4, notes: 'Strong order-screen thinking' }, A);
  assert.equal(up.j.interview.rating, 4); assert.equal(up.j.interview.status, 'done');
  assert.equal((await call('PUT', `/api/candidates/${c.id}/interviews/${iv.id}`, { link: 'javascript:alert(1)' }, A)).j.interview.link, '', 'unsafe links dropped');
  assert.equal((await call('GET', '/api/public/cand/' + tok)).j.interviews.length, 1, 'finished interviews leave the candidate page');
});

test('interview calendar feed (ICS) for Google Calendar', async () => {
  const A = (await call('POST', '/api/register', { name: 'Feed Co', email: 'fd@fd.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Dealer', form: { mustHave: 'nism' } }, A)).j;
  await call('POST', `/api/roles/${role.id}/import`, { candidates: [{ name: 'Ranjan Barik', email: 'r@x.com', phone: '83289 28450' }] }, A);
  const c = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates[0];
  await call('POST', `/api/candidates/${c.id}/interviews`, { at: '2026-12-08T09:00:00.000Z', mode: 'online', link: 'https://meet.google.com/jmh-utim-jnf' }, A);
  await call('POST', `/api/candidates/${c.id}/interviews`, { mode: 'in-person' }, A);
  const f = (await call('GET', '/api/interviews/feed', null, A)).j;
  assert.match(f.url, /\/ics\/[a-f0-9]{40}\.ics$/); assert.match(f.google, /calendar\.google\.com\/calendar\/r\?cid=webcal/);
  const path = f.url.replace(/^https?:\/\/[^/]+/, '');
  const ics = await fetch(B + path).then((r) => r.text());
  assert.match(ics, /^BEGIN:VCALENDAR/); assert.match(ics, /DTSTART:20261208T090000Z/); assert.match(ics, /SUMMARY:Interview: Ranjan Barik - Dealer/);
  assert.match(ics, /meet\.google\.com\/jmh-utim-jnf/); assert.match(ics, /\(time TBC\) Interview/);
  assert.equal((await fetch(B + '/ics/' + 'a'.repeat(40) + '.ics')).status, 404, 'unknown feed');
  const rot = (await call('POST', '/api/interviews/feed', {}, A)).j;
  assert.notEqual(rot.url, f.url, 'the feed URL can be rotated');
  assert.equal((await fetch(B + path)).status, 404, 'old URL stops working');
});
