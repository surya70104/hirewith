const { test, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Applicants left in the first stage for more than 3 days show as "waiting" on the role, so the hiring
// team moves them on or sends a polite no (the inbound playbook's rule).
const PORT = 8890 + Math.floor(Math.random() * 100);
const B = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-rem-'));
let proc;

async function start() {
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_DATA: dir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
}
async function stop() { proc.kill(); await new Promise((r) => proc.on('exit', r)); }
async function call(m, u, b, ck) {
  const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}
after(() => { try { proc.kill(); } catch { /* already stopped */ } fs.rmSync(dir, { recursive: true, force: true }); });

test('applicants untouched for 3+ days are counted as waiting', async () => {
  await start();
  const ck = (await call('POST', '/api/register', { name: 'Acme', email: 'a@acme.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Analyst', form: { mustHave: 'excel', locations: 'Hyderabad', description: 'Numbers.' } }, ck)).j;
  for (const [name, email] of [['Old Applicant', 'old@x.com'], ['New Applicant', 'new@x.com']]) {
    const r = await call('POST', '/api/public/apply/' + role.slug, { name, email, phone: '9876543210', consent: true, resumeUrl: 'https://drive.example.com/cv' });
    assert.equal(r.s, 200, JSON.stringify(r.j));
  }
  let stats = (await call('GET', '/api/roles', null, ck)).j[0].stats;
  assert.equal(stats.waiting, 0);

  // Four days pass for the first applicant.
  await new Promise((r) => setTimeout(r, 300)); // let the debounced save reach the disk
  await stop();
  const file = path.join(dir, 'db.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const old = data.candidates.find((c) => c.name === 'Old Applicant');
  assert.ok(old, `candidates on disk: ${data.candidates.map((c) => c.name).join(', ')}`);
  old.createdAt = new Date(Date.now() - 4 * 864e5).toISOString();
  fs.writeFileSync(file, JSON.stringify(data));
  await start();

  stats = (await call('GET', '/api/roles', null, ck)).j[0].stats;
  assert.equal(stats.waiting, 1);
});
