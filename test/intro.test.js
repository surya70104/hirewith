// One-click intro message: auto-filled details per role, personalised text per applicant, logging, approval gate.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 9100 + Math.floor(Math.random() * 50);
const B = `http://127.0.0.1:${PORT}`;
let proc, dir;
async function call(m, u, b, ck) {
  const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whi-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_ADMIN_KEY: 'adm', HIRING_DATA: dir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('intro message per applicant', async () => {
  const A = (await call('POST', '/api/register', { name: 'Whhoohh', email: 'a@w.com', password: 'password1', invite: 'inv' })).ck;
  const Bc = (await call('POST', '/api/register', { name: 'Other', email: 'o@o.com', password: 'password1', invite: 'inv' })).ck;

  // the setup form gets suggested details from what the hiring manager typed
  const sug = (await call('POST', '/api/intro/suggest', { title: 'Dealer', form: { mustHave: 'NISM Series VIII, equity dealing', excludeTerms: 'freelancer', locations: 'Hyderabad', workMode: 'onsite' } }, A)).j;
  assert.match(sug.introDetails, /^Your NISM Series VIII certificate number and its expiry date$/m);
  assert.match(sug.introDetails, /full-time employee or work independently/);
  assert.match(sug.introDetails, /work from the office in Hyderabad/);
  assert.match(sug.introTemplate, /{{firstName}}/);

  // a new role is created with the details and template filled in, even when the form left them empty
  const role = (await call('POST', '/api/roles', { title: 'Dealing-Desk Specialist', form: { mustHave: 'nism series VIII', excludeTerms: 'freelancer', locations: 'Hyderabad', workMode: 'onsite', publicName: 'A fintech building trading apps' } }, A)).j;
  assert.match(role.form.introDetails, /NISM series VIII/);
  assert.ok(role.form.introTemplate.includes('{{details}}'));

  const apply = (name, phone, email) => call('POST', '/api/public/apply/' + role.slug, { name, email, phone, consent: true, resumeUrl: 'https://example.com/cv.pdf' });
  assert.equal((await apply('K Shekhar Reddy', '9985946702', 's@example.com')).s, 200);
  assert.equal((await apply('Mail Only', '', 'm@example.com')).s, 200);
  let cs = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates;
  const sh = cs.find((c) => c.name === 'K Shekhar Reddy'), mo = cs.find((c) => c.name === 'Mail Only');

  // personalised: first name (initial skipped), role, confidential employer, numbered details, assignment step
  assert.match(sh.intro, /^Hi Shekhar,/);
  assert.match(sh.intro, /Dealing-Desk Specialist role/);
  assert.match(sh.intro, /The role is with a fintech building trading apps\. It's a full-time job in Hyderabad, working from the office\./);
  assert.match(sh.intro, /\n1\. Your NISM series VIII certificate number/); // acronym upper-cased even when typed in lower case
  assert.match(sh.intro, /share a short case task and confirm the call/);
  assert.match(sh.intro, /The hiring team$/); // confidential role: no real company name
  assert.doesNotMatch(sh.intro, /Whhoohh/);
  assert.equal(sh.waNumber, '919985946702');

  // sending logs it and marks the applicant; other companies cannot
  assert.equal((await call('POST', `/api/candidates/${sh.id}/intro`, { channel: 'whatsapp' }, Bc)).s, 404);
  const sent = (await call('POST', `/api/candidates/${sh.id}/intro`, { channel: 'whatsapp' }, A)).j;
  assert.ok(sent.introSentAt); assert.equal(sent.introChannel, 'whatsapp');
  assert.equal((await call('POST', `/api/candidates/${mo.id}/intro`, { channel: 'whatsapp' }, A)).s, 400); // no phone
  assert.equal((await call('POST', `/api/candidates/${mo.id}/intro`, { channel: 'email' }, A)).j.introChannel, 'email');
  const out = (await call('GET', '/api/outbox', null, A)).j;
  const msgs = (Array.isArray(out) ? out : out.messages || []).filter((m) => /intro/.test(m.note || ''));
  assert.equal(msgs.length, 2);
  assert.match(msgs.find((m) => m.channel === 'whatsapp').body, /^Hi Shekhar,/);

  // editing the details in Requirements changes the message
  await call('PUT', '/api/roles/' + role.id, { form: { introDetails: 'Your notice period\nYour LinkedIn profile' } }, A);
  cs = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates;
  assert.match(cs.find((c) => c.id === sh.id).intro, /1\. Your notice period\n2\. Your LinkedIn profile/);

  // sourced profiles have no intro until outreach is approved (sourcing needs a paid plan)
  await fetch(B + '/api/admin/plan', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': 'adm' }, body: JSON.stringify({ email: 'a@w.com', plan: 'perhire' }) });
  await call('POST', `/api/roles/${role.id}/capture`, { portal: 'linkedin', profiles: [{ name: 'Sourced Person', headline: 'Dealer', profileUrl: 'https://www.linkedin.com/in/sp/' }] }, A);
  cs = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates;
  const sp = cs.find((c) => c.name === 'Sourced Person');
  assert.equal(sp.intro, '');
  assert.equal((await call('POST', `/api/candidates/${sp.id}/intro`, { channel: 'whatsapp' }, A)).s, 403);
});

test('greeting name can be corrected for surname-first names', async () => {
  const A = (await call('POST', '/api/register', { name: 'Third', email: 't@t.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Dealer', form: {} }, A)).j;
  await call('POST', '/api/public/apply/' + role.slug, { name: 'Doddi Rakesh', email: 'd@example.com', phone: '6302786513', consent: true, resumeUrl: 'https://example.com/cv.pdf' });
  const c = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates[0];
  assert.match(c.intro, /^Hi Doddi,/);
  assert.match((await call('POST', `/api/candidates/${c.id}/greeting`, { firstName: 'Rakesh<script>' }, A)).j.intro, /^Hi Rakeshscript,/);
  assert.match((await call('POST', `/api/candidates/${c.id}/greeting`, { firstName: 'Rakesh' }, A)).j.intro, /^Hi Rakesh,/);
  assert.match((await call('POST', `/api/candidates/${c.id}/greeting`, { firstName: '' }, A)).j.intro, /^Hi Doddi,/);
});
