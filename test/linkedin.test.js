// LinkedIn connection tracker: daily plan, limits, state changes, greetings, isolation.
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
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whl-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_DATA: dir, LI_TEST_WINDOW: 'open' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('LinkedIn invites, acceptances and greetings stay within limits', async () => {
  const A = (await call('POST', '/api/register', { name: 'Levrox', email: 'l@lx.com', password: 'password1', invite: 'inv' })).ck;
  const Bc = (await call('POST', '/api/register', { name: 'Other', email: 'o@o.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Growth Marketing Lead', form: { mustHave: 'growth, seo', locations: 'Hyderabad' } }, A)).j;
  const people = ['Asha', 'Bala', 'Chitra', 'Dev'].map((n, i) => ({ name: n + ' Rao', skills: 'growth, seo', years: 6, location: 'Hyderabad', profileUrl: `https://www.linkedin.com/in/${n.toLowerCase()}-rao/?trk=x${i}` }));
  people.push({ name: 'No Link', skills: 'growth, seo', location: 'Hyderabad' });
  assert.equal((await call('POST', `/api/roles/${role.id}/import`, { candidates: people }, A)).j.added, 5);

  await call('PUT', '/api/linkedin/settings', { invitesDay: 2 }, A);
  let plan = (await call('GET', '/api/linkedin/plan', null, A)).j;
  assert.equal(plan.limits.invitesDay, 2);
  assert.equal(plan.toInvite.length, 2, 'batch is capped by the daily limit');
  assert.equal(plan.waitingInvite, 4, 'only profiles with a LinkedIn URL are queued');
  assert.equal(plan.toInvite[0].profileUrl, 'https://www.linkedin.com/in/asha-rao', 'clean profile URL');
  const ids = Object.fromEntries((await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.map((c) => [c.name, c.id]));

  const ev = (n, event, extra = {}, ck = A) => call('POST', `/api/candidates/${ids[n]}/linkedin`, { event, by: 'test', ...extra }, ck);
  assert.equal((await ev('Asha Rao', 'greeted')).s, 409, 'cannot greet before they accept');
  assert.equal((await ev('Asha Rao', 'invited')).s, 200);
  assert.equal((await ev('Asha Rao', 'invited')).s, 409, 'no double invite');
  assert.equal((await ev('Bala Rao', 'invited')).s, 200);
  const third = await ev('Chitra Rao', 'invited');
  assert.equal(third.s, 429);
  assert.match(third.j.error, /Daily invite limit \(2\)/);
  assert.equal((await ev('No Link', 'invited')).s, 400);
  assert.equal((await ev('Asha Rao', 'accepted', {}, Bc)).s, 404, 'other companies cannot touch it');

  plan = (await call('GET', '/api/linkedin/plan', null, A)).j;
  assert.equal(plan.usage.invitesToday, 2);
  assert.equal(plan.room.invites, 0);
  assert.equal(plan.toInvite.length, 0);
  assert.equal(plan.pending.length, 2);

  // accepted -> greeting drafted, editable, then sent and logged
  assert.equal((await ev('Asha Rao', 'accepted')).s, 200);
  plan = (await call('GET', '/api/linkedin/plan', null, A)).j;
  assert.equal(plan.toGreet.length, 1);
  assert.match(plan.toGreet[0].greeting, /^Hi Asha, thanks for connecting! I'm hiring a Growth Marketing Lead at Levrox \(Hyderabad\)\./);
  assert.match(plan.toGreet[0].greeting, /won't follow up/);
  await call('POST', `/api/candidates/${ids['Asha Rao']}/linkedin`, { greeting: 'Hi Asha, edited greeting.' }, A);
  assert.equal((await call('GET', '/api/linkedin/plan', null, A)).j.toGreet[0].greeting, 'Hi Asha, edited greeting.');
  assert.equal((await ev('Asha Rao', 'greeted')).s, 200);
  const sent = (await call('GET', '/api/outbox', null, A)).j.find((m) => m.channel === 'portal:linkedin');
  assert.equal(sent.body, 'Hi Asha, edited greeting.');
  assert.equal(sent.to, 'https://www.linkedin.com/in/asha-rao');
  assert.equal((await ev('Asha Rao', 'replied', { text: 'Yes, happy to talk' })).s, 200);
  const asha = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.name === 'Asha Rao');
  assert.equal(asha.li.state, 'replied');
  assert.ok(asha.notes.some((n) => n.text === 'Yes, happy to talk'));
  assert.equal(asha.liProfile, 'https://www.linkedin.com/in/asha-rao');

  // greeting limit and pause
  await call('PUT', '/api/linkedin/settings', { greetDay: 1 }, A);
  await ev('Bala Rao', 'accepted');
  assert.equal((await ev('Bala Rao', 'greeted')).s, 429);
  await call('PUT', '/api/linkedin/settings', { greetDay: 5, paused: true }, A);
  assert.equal((await ev('Bala Rao', 'greeted')).s, 423);
  assert.equal((await call('GET', '/api/linkedin/plan', null, A)).j.toGreet.length, 0, 'paused: nothing to send');

  // an invite that already happened is recorded even when paused or over the limit
  assert.equal((await ev('Dev Rao', 'invited')).s, 423, 'paused: a new invite is refused');
  assert.equal((await ev('Dev Rao', 'invited', { already: true })).s, 200, 'but a sent one is recorded');
  await call('PUT', '/api/linkedin/settings', { paused: false }, A);

  // limits cannot be raised past the hard maximum
  assert.equal((await call('PUT', '/api/linkedin/settings', { invitesDay: 500, invitesWeek: 900, paused: false }, A)).j.limits.invitesDay, 25);
  assert.equal((await call('GET', '/api/linkedin/plan', null, A)).j.limits.invitesWeek, 100);
});
