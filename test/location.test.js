// FEAT-028: the office location is saved with the role and never shown to applicants.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 9700 + Math.floor(Math.random() * 50);
const B = `http://127.0.0.1:${PORT}`;
let proc, dir;
async function call(m, u, b, ck) {
  const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whloc-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_DATA: dir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('office location is saved, editable and private', async () => {
  const ck = (await call('POST', '/api/register', { name: 'Co', email: 'a@co.test', password: 'password1', invite: 'inv' })).ck;
  const office = '4th Floor, Secret Towers, Hyderabad (17.44500, 78.34900)';
  const role = (await call('POST', '/api/roles', { title: 'Analyst', form: { officeLocation: office, locations: 'Hyderabad' } }, ck)).j;
  assert.equal(role.form.officeLocation, office);

  const moved = office.replace('4th', '5th');
  await call('PUT', '/api/roles/' + role.id, { form: { officeLocation: moved } }, ck);
  assert.equal((await call('GET', '/api/roles', null, ck)).j[0].form.officeLocation, moved);

  const page = await fetch(`${B}/apply/${role.slug}`);
  assert.doesNotMatch(await page.text(), /Secret Towers|17\.44500/);
  const shown = await call('GET', `/api/public/role/${role.slug}`);
  assert.equal(shown.s, 200);
  assert.doesNotMatch(JSON.stringify(shown.j), /Secret Towers|17\.44500/);

  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /img-src [^;]*tile\.openstreetmap\.org/);
  assert.match(csp, /connect-src [^;]*nominatim\.openstreetmap\.org/);
});
