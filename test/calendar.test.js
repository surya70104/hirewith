// Work calendar (tasks, interviews, suggested legwork) and admin control across clients.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 9400 + Math.floor(Math.random() * 50);
const B = `http://127.0.0.1:${PORT}`;
let proc, dir;
async function call(m, u, b, ck, h = {}) {
  const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}), ...h }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whc-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_ADMIN_KEY: 'adm', HIRING_DATA: dir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('calendar shows interviews, tasks and suggestions; admin sees all clients and can open a workspace', async () => {
  const A = (await call('POST', '/api/register', { name: 'Levrox', email: 'l@lx.com', password: 'password1', invite: 'inv' })).ck;
  const G = (await call('POST', '/api/register', { name: 'GoodToTreat', email: 'g@gtt.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Content Writer', form: { mustHave: 'writing', locations: 'Hyderabad', description: 'Write.' } }, A)).j;
  const imp = await call('POST', `/api/roles/${role.id}/import`, { candidates: [{ name: 'Asha Rao', email: 'a@x.com', phone: '9876543210', text: 'writing' }] }, A);
  assert.ok(imp.s < 300, 'import ' + imp.s);
  const cand = (await call('GET', `/api/roles/${role.id}`, null, A)).j.candidates[0];
  const at = new Date(Date.now() + 2 * 3600e3).toISOString();
  assert.equal((await call('POST', `/api/candidates/${cand.id}/interviews`, { at, mode: 'online', link: 'https://meet.google.com/abc-defg-hij' }, A)).s, 201);

  // tasks: create, edit, filter by role, bad input cleaned
  const t = await call('POST', '/api/tasks', { title: 'Naukri Resdex search', type: 'portal', at, minutes: 45, roleId: role.id }, A);
  assert.equal(t.s, 201);
  assert.equal(t.j.type, 'portal');
  const g = await call('POST', '/api/tasks', { title: 'Client call', type: 'nonsense', minutes: 99999 }, A);
  assert.equal(g.j.type, 'other');
  assert.equal(g.j.minutes, 600);

  const cal = (await call('GET', '/api/calendar', null, A)).j;
  assert.ok(cal.items.some((x) => x.kind === 'interview' && x.title === 'Interview: Asha Rao'));
  assert.ok(cal.items.some((x) => x.kind === 'task' && x.title === 'Naukri Resdex search'));
  assert.ok(cal.items.some((x) => x.kind === 'suggested' && x.type === 'sourcing'), 'role with few strong applicants needs sourcing');
  assert.deepEqual(cal.roles.map((r) => r.title), ['Content Writer']);
  const byRole = (await call('GET', '/api/calendar?roleId=' + role.id, null, A)).j.items;
  assert.ok(!byRole.some((x) => x.title === 'Client call'), 'role filter hides general tasks');

  assert.equal((await call('PUT', '/api/tasks/' + t.j.id, { status: 'done' }, A)).j.status, 'done');

  // other clients cannot see or touch it
  assert.equal((await call('PUT', '/api/tasks/' + t.j.id, { status: 'open' }, G)).s, 404);
  assert.ok(!(await call('GET', '/api/calendar', null, G)).j.items.some((x) => x.kind !== 'suggested'));

  assert.equal((await call('DELETE', '/api/tasks/' + g.j.id, null, A)).s, 200);

  // admin: across clients, and open a client's workspace (key required, logged)
  assert.equal((await call('GET', '/api/admin/calendar', null, null, { 'X-Admin-Key': 'nope' })).s, 403);
  const all = (await call('GET', '/api/admin/calendar', null, null, { 'X-Admin-Key': 'adm' })).j;
  assert.ok(all.some((x) => x.company === 'Levrox' && x.kind === 'interview'));
  const op = await call('POST', '/api/admin/open-as', { email: 'g@gtt.com', reason: 'set up Marketing role' }, null, { 'X-Admin-Key': 'adm' });
  assert.equal(op.s, 200);
  assert.ok(op.ck);
  const mk = await call('POST', '/api/roles', { title: 'Marketing Executive', form: { mustHave: 'seo', locations: 'Hyderabad', description: 'Brand.' } }, op.ck);
  assert.equal(mk.s, 201);
  assert.equal((await call('GET', '/api/calendar', null, G)).j.roles[0].title, 'Marketing Executive');
  assert.equal((await call('POST', '/api/admin/open-as', { email: 'x@none.com' }, null, { 'X-Admin-Key': 'adm' })).s, 404);
});
