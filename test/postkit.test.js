// FEAT-024: share text never carries pay, and a posting is logged on the role.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 9800 + Math.floor(Math.random() * 50);
const B = `http://127.0.0.1:${PORT}`;
let proc, dir;
async function call(m, u, b, ck) {
  const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whpost-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_DATA: dir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('share text carries the public details, no private ones, and a posting is logged', async () => {
  const ck = (await call('POST', '/api/register', { name: 'Co', email: 'a@co.test', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Analyst', form: { salary: '9 LPA', locations: 'Pune', mustHave: 'SQL, Excel', headcount: '3', minYears: '2', maxYears: '4', officeLocation: '12 Secret Road', description: 'Role Overview:\nYou will build reports. Pay is 9 LPA.\n\nWhat you need:\n- SQL\n- A degree in any subject', hardRequirements: 'CFA | FRM', hiringManager: 'Hidden Person', excludeTerms: 'freelancer' } }, ck)).j;
  const kit = (await call('POST', `/api/roles/${role.id}/sharekit`, {}, ck)).j;
  assert.doesNotMatch(kit.text, /LPA/);
  assert.match(kit.text, /• Company: Co\n• Position: Analyst\n• Openings: 3\n• Experience: 2 to 4 years\n• Location: Pune/);
  assert.match(kit.text, /ABOUT THE ROLE[\s\S]*You will build reports\.[\s\S]*QUALIFICATIONS\n• A degree in any subject[\s\S]*MUST-HAVE SKILLS\n• SQL\n• Excel[\s\S]*MANDATORY REQUIREMENTS\n• CFA or FRM[\s\S]*HOW TO APPLY/);
  assert.doesNotMatch(kit.text, /What you need|Hidden Person|freelancer/);
  assert.ok(kit.text.endsWith(kit.url)); // the apply link comes last
  assert.doesNotMatch(kit.text, /Secret Road/);
  await call('POST', `/api/roles/${role.id}/activity`, { kind: 'post', portal: 'Indeed', title: 'Posted on Indeed', url: 'https://example.test/p' }, ck);
  const acts = (await call('GET', '/api/roles/' + role.id, null, ck)).j.activity;
  assert.ok(acts.some((a) => a.kind === 'post' && a.portal === 'Indeed' && a.url === 'https://example.test/p'));
});
