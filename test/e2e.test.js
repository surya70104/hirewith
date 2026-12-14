const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 8790 + Math.floor(Math.random() * 100);
const B = `http://127.0.0.1:${PORT}`;
let proc, dir;

async function call(m, u, b, ck) {
  const headers = { 'Content-Type': 'application/json' };
  if (ck) ck.startsWith('Bearer') ? (headers.Authorization = ck) : (headers.cookie = ck);
  const r = await fetch(B + u, { method: m, headers, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_ADMIN_KEY: 'adm', HIRING_DATA: dir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('full hiring flow, isolation and consent rules', async () => {
  assert.equal((await call('POST', '/api/register', { name: 'A', email: 'a@a.com', password: 'password1', invite: 'x' })).s, 403);
  const A = (await call('POST', '/api/register', { name: 'Acme', email: 'a@acme.com', password: 'password1', invite: 'inv' })).ck;
  const Bc = (await call('POST', '/api/register', { name: 'Beta', email: 'b@beta.com', password: 'password2', invite: 'inv' })).ck;
  const adm = (m, u, b) => fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': 'adm' }, body: b ? JSON.stringify(b) : undefined });
  assert.equal((await fetch(B + '/api/admin/summary')).status, 403);
  assert.equal((await adm('POST', '/api/admin/plan', { email: 'a@acme.com', plan: 'perhire' })).status, 200);

  // free plan limits (Beta): 1 role, copilot locked
  assert.equal((await call('POST', '/api/roles', { title: 'R1' }, Bc)).s, 201);
  assert.equal((await call('POST', '/api/roles', { title: 'R2' }, Bc)).s, 402);
  assert.equal((await call('GET', '/api/outreach', null, Bc)).s, 402);

  const role = (await call('POST', '/api/roles', { title: 'AI Product Manager', form: { mustHave: 'roadmap, SQL, LLM', niceToHave: 'fintech', minYears: '4', locations: 'Hyderabad', onBehalfOf: 'Partner Co', assignmentQuestions: 'PRD outline\nLLM quality?', assignmentKeywords: 'metrics, evals' } }, A)).j;

  // apply needs consent
  assert.equal((await call('POST', '/api/public/apply/' + role.slug, { name: 'X', email: 'x@x.com' })).s, 400);
  assert.equal((await call('POST', '/api/public/apply/' + role.slug, { name: 'Asha', email: 'asha@x.com', phone: '9876543210', skills: 'roadmap, SQL, LLM', years: 6, location: 'Hyderabad', about: 'fintech', consent: true, resumeUrl: 'https://drive.example.com/asha-cv' })).s, 200);
  let d = (await call('GET', '/api/roles/' + role.id, null, A)).j;
  const asha = d.candidates[0];
  assert.equal(asha.stageId, 'screen'); // auto-advanced on score
  const ob = (await call('GET', '/api/outbox', null, A)).j;
  assert.ok(ob.length >= 4 && ob.every((m) => m.status === 'dry-run'));

  // assignment round trip
  const moved = await call('POST', `/api/candidates/${asha.id}/move`, { stageId: 'assignment' }, A);
  assert.ok(moved.j.assignment);
  const tok = (await call('GET', '/api/outbox', null, A)).j[0].body.match(/\/c\/(\w+)/)[1];
  assert.equal((await call('POST', '/api/public/cand/' + tok, { answers: { q1: 'metrics', q2: 'evals' } })).s, 200);
  d = (await call('GET', '/api/roles/' + role.id, null, A)).j;
  assert.equal(d.candidates[0].assignment.autoScore, 100);

  // tenant isolation
  assert.equal((await call('GET', '/api/roles/' + role.id, null, Bc)).s, 404);
  assert.equal((await call('POST', `/api/candidates/${asha.id}/move`, { stageId: 'offer' }, Bc)).s, 404);
  assert.equal((await call('GET', '/api/roles')).s, 401);

  // API-key capture: sourced profiles are never auto-contacted
  const key = (await call('POST', '/api/apikey', {}, A)).j.apiKey;
  const cap = await call('POST', `/api/roles/${role.id}/capture`, { portal: 'linkedin', profiles: [{ name: 'Sam Lee', headline: 'PM, roadmap and SQL', skills: 'roadmap, SQL, LLM', years: 5, location: 'Hyderabad', profileUrl: 'https://www.linkedin.com/in/sam' }] }, 'Bearer ' + key);
  assert.equal(cap.j.added.length, 1);
  const before = (await call('GET', '/api/outbox', null, A)).j.length;
  const sam = cap.j.added[0];
  assert.equal((await call('POST', `/api/candidates/${sam.id}/outreach-sent`, {}, A)).s, 403); // needs approval first
  const q = (await call('GET', '/api/outreach', null, A)).j;
  assert.ok(q.items[0].draft.includes("won't follow up"));
  assert.equal((await call('POST', `/api/candidates/${sam.id}/approve-outreach`, {}, A)).s, 200);
  assert.equal((await call('POST', `/api/candidates/${sam.id}/outreach-sent`, { portal: 'linkedin' }, A)).s, 200);
  assert.equal((await call('GET', '/api/outbox', null, A)).j.length, before + 1);

  // daily cap
  await call('PUT', '/api/outreach-settings', { cap: 1 }, A);
  const cap2 = await call('POST', `/api/roles/${role.id}/capture`, { portal: 'linkedin', profiles: [{ name: 'Tia Ng', skills: 'roadmap, SQL', profileUrl: 'https://www.linkedin.com/in/tia' }] }, A);
  await call('POST', `/api/candidates/${cap2.j.added[0].id}/approve-outreach`, {}, A);
  assert.equal((await call('POST', `/api/candidates/${cap2.j.added[0].id}/outreach-sent`, {}, A)).s, 429);

  // hire is logged once and billed per hire
  await call('POST', `/api/candidates/${asha.id}/move`, { stageId: 'hired' }, A);
  await call('POST', `/api/candidates/${asha.id}/move`, { stageId: 'hired' }, A);
  const me = (await call('GET', '/api/me', null, A)).j.usage;
  assert.equal(me.hiresThisMonth, 1);
  assert.equal(me.dueThisMonthInr, 4999);

  // Google Jobs markup and sitemap
  const page = await (await fetch(B + '/apply/' + role.slug)).text();
  assert.ok(page.includes('"@type":"JobPosting"') && page.includes('CONTRACTOR') === false || page.includes('JobPosting'));
  assert.ok((await (await fetch(B + '/sitemap.xml')).text()).includes(role.slug));
  assert.equal((await call('GET', '/api/public/plans')).j.length, 4);

  // one-time invite links for outsiders
  const inv = await (await adm('POST', '/api/admin/invites', { plan: 'growth', note: 'Outsider Co', days: 7 })).json();
  assert.ok(inv.link.includes('/signup?code=hw-'));
  const reg = await call('POST', '/api/register', { name: 'Outsider', email: 'o@out.com', password: 'password3', invite: inv.code });
  assert.equal(reg.s, 200);
  assert.equal((await call('GET', '/api/me', null, reg.ck)).j.usage.plan, 'growth');
  assert.equal((await call('POST', '/api/register', { name: 'Again', email: 'o2@out.com', password: 'password3', invite: inv.code })).s, 403); // single use

  // change password + activity log
  assert.equal((await call('POST', '/api/password', { old: 'nope', next: 'newpassword1' }, reg.ck)).s, 403);
  assert.equal((await call('POST', '/api/password', { old: 'password3', next: 'newpassword1' }, reg.ck)).s, 200);
  assert.equal((await call('POST', '/api/login', { email: 'o@out.com', password: 'newpassword1' })).s, 200);
  await call('POST', `/api/roles/${role.id}/activity`, { kind: 'search', portal: 'linkedin', title: 'Searched pytest playwright', viewed: 10, captured: 2, url: 'https://www.linkedin.com/search' }, A);
  const rd = (await call('GET', '/api/roles/' + role.id, null, A)).j;
  assert.equal(rd.activity[0].captured, 2);

  // preferred employers, deal-breakers and verification evidence
  const tr = (await call('POST', '/api/roles', { title: 'Dealer', form: { mustHave: 'nism, derivatives', preferredCompanies: 'Zerodha, Dhan', excludeTerms: 'freelancer, freelance' } }, A)).j;
  const cp = await call('POST', `/api/roles/${tr.id}/capture`, { portal: 'linkedin', profiles: [
    { name: 'Emp Dealer', headline: 'Equity dealer at Zerodha | NISM Series VIII | derivatives', profileUrl: 'https://x.test/a', externalId: 'https://x.test/a' },
    { name: 'Free Lancer', headline: 'Freelance trader | NISM | derivatives', profileUrl: 'https://x.test/b', externalId: 'https://x.test/b' }] }, A);
  const [emp, fl] = cp.j.added;
  assert.ok(emp.score > fl.score + 30, `employee ${emp.score} should beat freelancer ${fl.score}`);
  const ev = await call('POST', `/api/candidates/${emp.id}/evidence`, { verdict: 'fit', verdictNote: 'Current dealer at Zerodha', note: 'NISM VIII on profile', evidence: [{ label: 'LinkedIn', url: 'https://x.test/a' }, { label: 'bad', url: 'javascript:alert(1)' }] }, A);
  assert.equal(ev.s, 200);
  assert.equal(ev.j.verdict, 'fit');
  assert.equal(ev.j.evidence[1].url, ''); // unsafe link dropped
  assert.ok(ev.j.score > emp.score && /verified fit/.test(ev.j.reasons));
  assert.equal((await call('POST', `/api/candidates/${emp.id}/evidence`, { verdict: 'fit' }, Bc)).s, 404); // other company cannot touch it

  // LinkedIn applicants: LinkedIn export columns, applicant consent, dedup by profile URL
  const li = { 'First Name': 'Ria', 'Last Name': 'Kapoor', 'Email Address': 'ria@example.com', 'Phone Number': '+919811111111', Headline: 'Product Manager, roadmap', Location: 'Delhi', 'Profile URL': 'https://www.linkedin.com/in/ria/?trk=x' };
  const lr = await call('POST', `/api/roles/${role.id}/linkedin-applicants`, { applicants: [li, { Headline: 'no name' }] }, 'Bearer ' + key);
  assert.equal(lr.j.added.length, 1);
  assert.equal(lr.j.duplicates.length, 1);
  const ria = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'Ria Kapoor');
  assert.equal(ria.source, 'linkedin-apply');
  assert.equal(ria.email, 'ria@example.com');
  assert.equal(ria.phone, '+919811111111');
  const li2 = await call('POST', `/api/roles/${role.id}/linkedin-applicants`, { applicants: [{ name: 'Dev Local', phone: '098111 22222', profileUrl: 'https://www.linkedin.com/in/dev' }] }, A);
  assert.equal(li2.j.added.length, 1);
  const dev = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'Dev Local');
  assert.equal(dev.phone, '+919811122222'); // no country code given: India by default
  assert.equal(dev.waNumber, '919811122222');
  assert.equal((await call('POST', `/api/roles/${role.id}/linkedin-applicants`, { applicants: [{ name: 'Ria K', profileUrl: 'https://www.linkedin.com/in/ria' }] }, A)).j.added.length, 0);
  assert.equal((await call('POST', `/api/roles/${role.id}/linkedin-applicants`, { applicants: [li] }, Bc)).s, 404);
  await call('POST', '/api/public/apply/' + role.slug, { name: 'Lia Src', email: 'lia@example.com', consent: true, src: 'linkedin', resumeUrl: 'https://drive.example.com/lia' });
  assert.equal((await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'Lia Src').source, 'apply-page:linkedin');

  // confidential employer: public pages never show the real company name
  const cf = (await call('POST', '/api/roles', { title: 'Secret Role', form: { mustHave: 'x', publicName: 'A Hyderabad fintech', description: 'Build apps' } }, A)).j;
  const pub = (await call('GET', '/api/public/role/' + cf.slug)).j;
  assert.equal(pub.company, 'A Hyderabad fintech');
  assert.equal(pub.mustHave, undefined, 'private scoring keywords must not be public');
  const html = await (await fetch(B + '/apply/' + cf.slug)).text();
  assert.ok(!html.includes('Acme') && html.includes('Confidential employer'), 'apply page must not leak the company name');

  // resumes: required, type-checked, stored, downloadable only by the owning company
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2000, 32), Buffer.from('\n%%EOF')]);
  const noCv = await call('POST', '/api/public/apply/' + role.slug, { name: 'No Cv', email: 'nocv@example.com', consent: true });
  assert.equal(noCv.s, 400);
  const fake = await call('POST', '/api/public/apply/' + role.slug, { name: 'Fake Cv', email: 'fake@example.com', consent: true, resume: { name: 'cv.pdf', data: Buffer.from('not a pdf').toString('base64') } });
  assert.equal(fake.s, 400);
  const big = await call('POST', '/api/public/apply/' + role.slug, { name: 'Big Cv', email: 'big@example.com', consent: true, resume: { name: 'cv.pdf', data: Buffer.concat([Buffer.from('%PDF'), Buffer.alloc(5.2 * 1024 * 1024)]).toString('base64') } });
  assert.equal(big.s, 400);
  assert.equal((await call('POST', '/api/public/apply/' + role.slug, { name: 'Ravi Cv', email: 'ravicv@example.com', phone: '09876543211', consent: true, resume: { name: 'Ravi CV.pdf', data: 'data:application/pdf;base64,' + pdf.toString('base64') } })).s, 200);
  const withCv = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((x) => x.name === 'Ravi Cv');
  assert.equal(withCv.resume.kind, 'pdf');
  assert.equal(withCv.waNumber, '919876543211'); // leading 0 dropped, 91 added
  const dl = await fetch(B + '/api/candidates/' + withCv.id + '/resume', { headers: { cookie: A } });
  assert.equal(dl.status, 200);
  assert.ok(/attachment; filename="Ravi CV.pdf"/.test(dl.headers.get('content-disposition')));
  assert.equal(Buffer.from(await dl.arrayBuffer()).length, pdf.length);
  assert.equal((await fetch(B + '/api/candidates/' + withCv.id + '/resume', { headers: { cookie: Bc } })).status, 404); // other company
  assert.equal((await fetch(B + '/api/candidates/' + withCv.id + '/resume')).status, 401); // signed out
  // candidate adds a resume later through their own link
  const self = withCv.selfLink.split('/c/')[1];
  assert.equal((await call('POST', '/api/public/cand/' + self + '/resume', { resumeUrl: 'https://drive.example.com/v2' })).s, 200);
  assert.equal((await call('GET', '/api/public/cand/' + self)).j.hasResume, true);
  // message sent from the recruiter's own WhatsApp is logged
  const man = await call('POST', '/api/candidates/' + withCv.id + '/message', { manual: 'whatsapp', text: 'Hello' }, A);
  assert.equal(man.s, 200);
  assert.ok((await call('GET', '/api/outbox', null, A)).j.some((m) => m.candidateId === withCv.id && m.status === 'sent (own WhatsApp)' && m.to === '919876543211'));
  // deleting the candidate removes the stored file
  assert.equal((await call('DELETE', '/api/candidates/' + withCv.id, null, A)).s, 200);
  assert.ok(!fs.existsSync(path.join(dir, 'resumes', withCv.id)));

  // candidate erasure
  assert.equal((await call('DELETE', '/api/public/cand/' + tok)).s, 200);
  assert.equal((await fetch(B + '/..%2fserver.js')).status, 404);
});
