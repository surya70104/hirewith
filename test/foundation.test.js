// Foundation roles: knowledge pass mark and "too senior" years cap.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 9500 + Math.floor(Math.random() * 50);
const B = `http://127.0.0.1:${PORT}`;
let proc, dir;
async function call(m, u, b, ck) {
  const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whf-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_ADMIN_KEY: 'adm', HIRING_DATA: dir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('knowledge pass mark caps weak answers; heads of department score lower on a foundation role', async () => {
  const A = (await call('POST', '/api/register', { name: 'Lx', email: 'f@lx.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Content Writer', form: { mustHave: 'content', minYears: '1', maxYears: '4', hardRequirements: 'NISM VIII | NISM Series I', knowledgeMin: '60',
    screeningQuestion: 'What is an SL-M order?\nHow do F&O margins work?', screeningRubric: 'stop loss|stop-loss; market\nspan; exposure' } }, A)).j;
  await call('POST', `/api/roles/${role.id}/import`, { candidates: [
    { name: 'Good One', text: 'content writer, NISM Series VIII certified, 2 years' },
    { name: 'Weak One', text: 'content writer, NISM-Series-I, 2 years' },
    { name: 'Big Head', text: 'Head of Content, NISM 8, 15 years' },
    { name: 'No Nism', text: 'content writer, 2 years' }] }, A);
  const get = async () => Object.fromEntries((await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.map((c) => [c.name, c]));
  let cs = await get();
  const answer = async (n, answers) => assert.equal((await call('POST', `/api/public/cand/${String(cs[n].selfLink).split('/c/')[1]}/knowledge`, { answers })).s, 200);
  await answer('Good One', ['A stop-loss order that executes at market', 'SPAN plus exposure margin']);
  await answer('Weak One', ['Not sure', 'SPAN']);
  cs = await get();
  assert.ok(cs['Good One'].score > 30, 'passes: ' + cs['Good One'].score);
  assert.ok(cs['Weak One'].score <= 30 && /knowledge below the bar/.test(cs['Weak One'].reasons));
  assert.ok(cs['No Nism'].score <= 30 && /missing requirement/.test(cs['No Nism'].reasons));
  assert.match(cs['Big Head'].reasons, /more senior than the role \(15y/);
});

test('sourcing searches: own network first, anchored on the hard requirement, then preferred companies', async () => {
  const A = (await call('POST', '/api/register', { name: 'Src', email: 's@src.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Stock Market Content Writer (NISM VIII), Trading App', form: { mustHave: 'content, stock market', locations: 'Hyderabad', maxYears: '5', hardRequirements: 'NISM Series VIII | NISM Series I', preferredCompanies: 'Zerodha, Groww' } }, A)).j;
  const pl = (await call('GET', `/api/roles/${role.id}/portals`, null, A)).j;
  assert.match(pl[0].label, /Your connections with "NISM Series VIII"/);
  assert.match(pl[0].url, /network=%5B%22F%22%5D/);
  assert.ok(pl.some((p) => /People at Zerodha/.test(p.label) && /network=%5B%22S%22%5D/.test(p.url)));
  assert.ok(pl.some((p) => p.portal === 'google' && /NISM%20Series%20VIII%22%20OR/.test(p.url)));
  assert.match(pl.find((p) => p.portal === 'tip').label, /current title only.*up to 5 years/);
});
