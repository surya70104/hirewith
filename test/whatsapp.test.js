// WhatsApp alerts to the hiring desk (fake Graph API via WA_TEST_BASE) and the job Q&A community.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 9200 + Math.floor(Math.random() * 50), GPORT = PORT + 60;
const B = `http://127.0.0.1:${PORT}`;
let proc, dir, graph, windowOpen = true;
const sent = [];
async function call(m, u, b, ck, h = {}) {
  const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}), ...h }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}
const until = async (f) => { for (let i = 0; i < 40; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 50)); } };

before(async () => {
  graph = http.createServer((req, res) => {
    let raw = ''; req.on('data', (d) => (raw += d)); req.on('end', () => {
      const j = JSON.parse(raw || '{}'); j.auth = req.headers.authorization; j.url = req.url; sent.push(j);
      res.writeHead(j.type === 'text' && !windowOpen ? 400 : 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(j.type === 'text' && !windowOpen ? { error: { code: 131047, message: 'Re-engagement message' } } : { messages: [{ id: 'wamid.x' }] }));
    });
  }).listen(GPORT, '127.0.0.1');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whw-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_ADMIN_KEY: 'adm', HIRING_DATA: dir, WA_TEST_BASE: `http://127.0.0.1:${GPORT}`,
    HIRING_WA_TOKEN: 'tok', HIRING_WA_PHONE_ID: '555000', HIRING_WA_ALERT_TO: '+91 81786 49332', HIRING_WA_ALERT_TEMPLATE: 'hirewith_alert' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); graph.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('applicant actions reach the hiring desk on WhatsApp; job Q&A becomes a shared FAQ', async () => {
  const A = (await call('POST', '/api/register', { name: 'Levrox', email: 'l@lx.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Product Designer', form: { mustHave: 'figma, ux', locations: 'Hyderabad', description: 'Design trading apps.' } }, A)).j;
  const apply = (name, email, phone, skills) => call('POST', '/api/public/apply/' + role.slug, { name, email, phone, skills, location: 'Hyderabad', years: 5, consent: true, resumeUrl: 'https://example.com/cv.pdf' });

  // new application -> alert with one-tap intro link, sent as text to the desk number
  const ap = await apply('Kavita Yadav', 'k@example.com', '96706 05924', 'figma, ux, design system');
  assert.equal(ap.s, 200);
  assert.match(ap.j.link, /\/c\/[0-9a-f]{32}$/);
  assert.ok(!JSON.stringify(ap.j).includes('8178649332'), 'the desk number is never sent to applicants');
  await until(() => sent.length >= 1);
  assert.equal(sent[0].to, '918178649332');
  assert.equal(sent[0].auth, 'Bearer tok');
  assert.match(sent[0].url, /\/v21\.0\/555000\/messages$/);
  assert.match(sent[0].text.body, /^🆕 New applicant: Kavita Yadav\nProduct Designer · Levrox\nScore \d+/);
  assert.match(sent[0].text.body, /https:\/\/wa\.me\/919670605924\?text=Hi%20Kavita/);

  // outside the 24-hour window: falls back to the approved template, one line
  windowOpen = false;
  const tok = ap.j.link.split('/').pop();
  assert.equal((await call('POST', `/api/public/cand/${tok}/question`, { q: 'Is the role open to remote work?' })).s, 200);
  await until(() => sent.some((x) => x.type === 'template'));
  const t = sent.find((x) => x.type === 'template');
  assert.equal(t.template.name, 'hirewith_alert');
  assert.match(t.template.components[0].parameters[0].text, /^❓ Question from Kavita Yadav \(Product Designer, Levrox\): · "Is the role open to remote work\?"/);
  assert.doesNotMatch(t.template.components[0].parameters[0].text, /\n/);
  windowOpen = true;

  // the company sees and answers it; the asker is emailed; public answers form the FAQ
  const qs = (await call('GET', `/api/roles/${role.id}/questions`, null, A)).j;
  assert.equal(qs.length, 1); assert.equal(qs[0].status, 'open'); assert.equal(qs[0].name, 'Kavita Yadav');
  assert.equal((await call('POST', '/api/questions/' + qs[0].id, { answer: 'It is office-based in Hyderabad.' }, A)).s, 200);
  const mail = (await call('GET', '/api/outbox', null, A)).j.find((x) => x.subject === 'Your question about Product Designer');
  assert.ok(mail && /It is office-based in Hyderabad\./.test(mail.body) && mail.body.includes('/c/' + tok));
  const second = await apply('Arjun Mehta', 'a@example.com', '9811122222', 'figma');
  const tok2 = second.j.link.split('/').pop();
  const page2 = (await call('GET', '/api/public/cand/' + tok2)).j;
  assert.deepEqual(page2.faq.map((x) => x.q), ['Is the role open to remote work?'], 'other applicants see the answered question');
  assert.ok(!JSON.stringify(page2).includes('8178649332'));
  assert.ok(!JSON.stringify((await call('GET', '/api/public/role/' + role.slug)).j).includes('8178649332'));
  assert.equal((await call('GET', '/api/public/role/' + role.slug)).j.faq[0].a, 'It is office-based in Hyderabad.');
  assert.equal((await call('GET', '/api/public/cand/' + tok)).j.mine[0].a, 'It is office-based in Hyderabad.');

  // private answer and hidden questions stay out of the FAQ; other companies can't answer
  await call('POST', `/api/public/cand/${tok2}/question`, { q: 'What is the salary range for me?' });
  const q2 = (await call('GET', `/api/roles/${role.id}/questions`, null, A)).j.find((x) => x.status === 'open');
  const Bc = (await call('POST', '/api/register', { name: 'Other', email: 'o@o.com', password: 'password1', invite: 'inv' })).ck;
  assert.equal((await call('POST', '/api/questions/' + q2.id, { answer: 'x' }, Bc)).s, 404);
  await call('POST', '/api/questions/' + q2.id, { answer: 'We will discuss it on the call.', public: false }, A);
  assert.equal((await call('GET', '/api/public/role/' + role.slug)).j.faq.length, 1);
  assert.equal((await call('GET', '/api/public/cand/' + tok2)).j.mine[0].a, 'We will discuss it on the call.');
  assert.equal((await call('POST', `/api/public/cand/${tok2}/question`, { q: 'hi' })).s, 400);

  // guided conversation -> desk alert -> agent brief -> forwardable WhatsApp message
  const page = (await call('GET', '/api/public/cand/' + tok)).j;
  assert.equal(page.talk.done, false);
  assert.equal(page.talk.questions.length, 6);
  assert.match(page.talk.questions[4].q, /join Levrox as a Product Designer/);
  const long = (x) => x + ' '.repeat(0) + ' I led the redesign of the order ticket and cut wrong orders by 30 percent in two months.';
  assert.equal((await call('POST', `/api/public/cand/${tok}/talk`, { answers: ['too short'] })).s, 400);
  assert.equal((await call('POST', `/api/public/cand/${tok}/talk`, { answers: [long('a'), long('b'), long('c'), long('d'), long('e'), ''] })).s, 200);
  assert.equal((await call('POST', `/api/public/cand/${tok}/talk`, { answers: [long('a'), long('b'), long('c'), long('d'), long('e'), ''] })).s, 409);
  assert.equal((await call('GET', '/api/public/cand/' + tok)).j.talk.done, true);
  await until(() => sent.some((x) => x.text && /answered the hiring-team questions/.test(x.text.body)));
  const pend = (await call('GET', '/api/briefs/pending', null, A)).j;
  assert.equal(pend.length, 1); assert.equal(pend[0].name, 'Kavita Yadav'); assert.equal(pend[0].talk.length, 6);
  assert.equal((await call('POST', `/api/candidates/${pend[0].id}/brief`, { text: 'short' }, A)).s, 400);
  const brief = 'Kavita Yadav · Product Designer (Levrox)\nWork ethic: shipped an order-ticket redesign in two months.\nRecommendation: call this week.';
  assert.equal((await call('POST', `/api/candidates/${pend[0].id}/brief`, { text: brief, verdict: 'fit', by: 'agent' }, A)).s, 200);
  await until(() => sent.some((x) => x.text && x.text.body === brief));
  assert.equal((await call('GET', '/api/briefs/pending', null, A)).j.length, 0);
  const kv = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'Kavita Yadav');
  assert.equal(kv.brief.text, brief); assert.equal(kv.verdict, 'fit');
  assert.ok(!JSON.stringify((await call('GET', '/api/public/cand/' + tok)).j).includes('Recommendation'), 'the brief is never shown to the candidate');

  // without a mailbox the invitation refuses to "send" into the outbox
  assert.equal((await call('POST', `/api/roles/${role.id}/invite-talk`, {}, A)).s, 400);
  const pv = (await call('POST', `/api/roles/${role.id}/invite-talk`, { preview: true }, A)).j;
  assert.equal(pv.count, 1, 'Kavita shared her story already; only Arjun is left');

  // withdrawal alerts the desk and removes that person's questions
  await call('DELETE', '/api/public/cand/' + tok2);
  await until(() => sent.some((x) => x.text && /withdrew/.test(x.text.body)));
  assert.ok(!(await call('GET', `/api/roles/${role.id}/questions`, null, A)).j.some((x) => x.name === 'Arjun Mehta'));

  // admin sees the alert log
  const al = (await call('GET', '/api/admin/alerts', null, null, { 'X-Admin-Key': 'adm' })).j;
  assert.equal(al.configured, true); assert.equal(al.to, '+918178649332');
  assert.ok(al.alerts.some((x) => x.via === 'template' && x.status === 'sent'));
});

test('a recruiter sends an approved WhatsApp template to a candidate from the business number', async () => {
  const A = (await call('POST', '/api/register', { name: 'Tpl Co', email: 't@tpl.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Content & SEO Lead', form: { mustHave: 'seo', locations: 'Hyderabad' } }, A)).j;
  await call('POST', '/api/public/apply/' + role.slug, { name: 'Asha Rao', email: 'asha@t.com', phone: '98765 43210', consent: true, resumeUrl: 'https://example.com/cv.pdf' });
  const c = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((x) => x.name === 'Asha Rao');
  assert.equal((await call('GET', '/api/wa/status', null, A)).j.configured, true);
  const before = sent.length;
  const r = await call('POST', `/api/candidates/${c.id}/wa-template`, { template: 'hirewith_interview_invite', params: ['Asha', 'Content & SEO Lead', 'interview\nat our office', 'https://x/c/1'] }, A);
  assert.equal(r.s, 200); assert.equal(r.j.status, 'sent');
  const p = sent.slice(before).find((x) => x.type === 'template');
  assert.equal(p.to, '919876543210'); assert.equal(p.template.name, 'hirewith_interview_invite');
  assert.equal(p.template.components[0].parameters[2].text, 'interview at our office', 'no line breaks in template params');
  assert.equal((await call('POST', `/api/candidates/${c.id}/wa-template`, { template: 'Bad Name!' }, A)).s, 400);
  const out = (await call('GET', '/api/outbox', null, A)).j.find((m) => m.subject === 'hirewith_interview_invite');
  assert.equal(out.status, 'sent');
});

test('a recruiter adds a phone found on the resume, then can WhatsApp the candidate', async () => {
  const A = (await call('POST', '/api/register', { name: 'Ph Co', email: 'p@ph.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Content Lead', form: { mustHave: 'seo' } }, A)).j;
  await call('POST', `/api/roles/${role.id}/import`, { candidates: [{ name: 'Mitali Joshi', text: 'CFA L1' }] }, A);
  const c = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates[0];
  assert.equal((await call('POST', `/api/candidates/${c.id}/wa-template`, { template: 'hirewith_interview_invite', params: ['Mitali'] }, A)).s, 400, 'no phone yet');
  assert.equal((await call('PUT', `/api/candidates/${c.id}/contact`, { phone: 'abc' }, A)).s, 400);
  const u = await call('PUT', `/api/candidates/${c.id}/contact`, { phone: '+91 90822 61933' }, A);
  assert.equal(u.s, 200);
  assert.equal((await call('POST', `/api/candidates/${c.id}/wa-template`, { template: 'hirewith_interview_invite', params: ['Mitali'] }, A)).s, 200);
  assert.equal(sent[sent.length - 1].to, '919082261933');
});
