// FEAT-029: connect LinkedIn and publish a role, against a stand-in LinkedIn.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 9850 + Math.floor(Math.random() * 50), LPORT = PORT + 60, OFF = PORT + 120;
const B = `http://127.0.0.1:${PORT}`, L = `http://127.0.0.1:${LPORT}`;
const posts = [];
let fake, procs = [], dirs = [];

async function call(m, u, b, ck, base = B) {
  const r = await fetch(base + u, { method: m, redirect: 'manual', headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0], to: r.headers.get('location') };
}
async function start(port, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whli-'));
  dirs.push(dir);
  procs.push(spawn('node', ['server.js'], { env: { ...process.env, PORT: port, HIRING_INVITE: 'inv', HIRING_DATA: dir, ...env }, stdio: 'ignore' }));
  for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${port}/`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
}
const register = async (email, base) => (await call('POST', '/api/register', { name: 'Co', email, password: 'password1', invite: 'inv' }, null, base)).ck;

before(async () => {
  fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const json = (code, o, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
      if (req.url === '/oauth/accessToken') return new URLSearchParams(body).get('code') === 'good' ? json(200, { access_token: 'tok-secret', expires_in: 3600 }) : json(400, {});
      if (req.url === '/v2/userinfo') return json(200, { sub: 'abc123', name: 'Test Recruiter' });
      if (req.url === '/v2/ugcPosts') { posts.push({ auth: req.headers.authorization, body: JSON.parse(body) }); return json(201, {}, { 'x-restli-id': 'urn:li:share:42' }); }
      return json(404, {});
    });
  });
  await new Promise((r) => fake.listen(LPORT, '127.0.0.1', r));
  await start(PORT, { HIRING_BASE_URL: 'https://hire.example.test', HIRING_LI_CLIENT_ID: 'cid', HIRING_LI_CLIENT_SECRET: 'sec', HIRING_LI_AUTH: L + '/oauth', HIRING_LI_API: L });
});
after(() => { procs.forEach((p) => p.kill()); fake.close(); dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })); });

test('connect once, then publish a confirmed role post', async () => {
  const ck = await register('a@co.test'), other = await register('b@co.test');
  const role = (await call('POST', '/api/roles', { title: 'Analyst', form: { salary: '9 LPA', locations: 'Pune' } }, ck)).j;
  assert.equal((await call('POST', `/api/roles/${role.id}/linkedin-post`, {}, ck)).s, 400); // not connected yet

  const go = await call('GET', '/api/linkedin/auth/start', null, ck);
  assert.equal(go.s, 302);
  const ask = new URL(go.to);
  assert.equal(ask.searchParams.get('redirect_uri'), 'https://hire.example.test/api/linkedin/auth/callback');
  assert.match(ask.searchParams.get('scope'), /w_member_social/);
  const state = ask.searchParams.get('state');

  // another company cannot finish a sign-in it did not start
  assert.equal((await call('GET', `/api/linkedin/auth/callback?state=${state}&code=good`, null, other)).to, '/?linkedin=failed');
  assert.equal((await call('GET', '/api/linkedin/auth/status', null, other)).j.connected, false);

  const again = new URL((await call('GET', '/api/linkedin/auth/start', null, ck)).to).searchParams.get('state');
  assert.equal((await call('GET', `/api/linkedin/auth/callback?state=${again}&code=good`, null, ck)).to, '/?linkedin=connected');
  const status = (await call('GET', '/api/linkedin/auth/status', null, ck)).j;
  assert.deepEqual(status, { available: true, connected: true, name: 'Test Recruiter' });
  assert.doesNotMatch(JSON.stringify((await call('GET', '/api/me', null, ck)).j), /tok-secret/);

  const posted = await call('POST', `/api/roles/${role.id}/linkedin-post`, {}, ck);
  assert.equal(posted.s, 200);
  assert.equal(posted.j.activity.url, 'https://www.linkedin.com/feed/update/urn:li:share:42/');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].auth, 'Bearer tok-secret');
  assert.equal(posts[0].body.author, 'urn:li:person:abc123');
  const text = posts[0].body.specificContent['com.linkedin.ugc.ShareContent'].shareCommentary.text;
  assert.ok(text.endsWith(`https://hire.example.test/apply/${role.slug}?src=linkedin`));
  assert.doesNotMatch(text, /LPA/);

  await call('POST', '/api/linkedin/auth/disconnect', {}, ck);
  assert.equal((await call('GET', '/api/linkedin/auth/status', null, ck)).j.connected, false);
});

test('without keys it stays off', async () => {
  await start(OFF, {});
  const base = `http://127.0.0.1:${OFF}`, ck = await register('c@co.test', base);
  assert.equal((await call('GET', '/api/linkedin/auth/status', null, ck, base)).j.available, false);
  assert.equal((await call('GET', '/api/linkedin/auth/start', null, ck, base)).s, 400);
});
