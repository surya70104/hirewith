// Zoho Mail sending, against a fake Zoho server (ZOHO_TEST_BASE).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 8900 + Math.floor(Math.random() * 50), ZPORT = PORT + 60;
const B = `http://127.0.0.1:${PORT}`;
let proc, dir, zoho;
const seen = { tokens: [], sent: [] };

async function call(m, u, b, ck) {
  const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}

before(async () => {
  zoho = http.createServer((req, res) => {
    let raw = ''; req.on('data', (d) => (raw += d)); req.on('end', () => {
      const out = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
      if (req.url === '/accounts/oauth/v2/token') {
        const q = Object.fromEntries(new URLSearchParams(raw)); seen.tokens.push(q);
        if (q.client_secret !== 'sec') return out(200, { error: 'invalid_client' });
        if (q.grant_type === 'authorization_code') return q.code === 'good' ? out(200, { access_token: 'at1', refresh_token: 'rt1', expires_in: 1 }) : out(200, { error: 'invalid_code' });
        if (q.grant_type === 'refresh_token' && q.refresh_token === 'rt1') return out(200, { access_token: 'at2', expires_in: 3600 });
        return out(200, { error: 'invalid_grant' });
      }
      if (req.url === '/mail/api/accounts') return out(200, { status: { code: 200 }, data: [{ accountId: '777', primaryEmailAddress: 'rs@whhoohh.com', sendMailDetails: [{ fromAddress: 'hiring@whhoohh.com' }] }] });
      if (req.url === '/mail/api/accounts/777/messages') {
        if (!/^Zoho-oauthtoken at\d$/.test(req.headers.authorization || '')) return out(401, { status: { code: 401, description: 'Invalid OAuthtoken' } });
        seen.sent.push(JSON.parse(raw)); return out(200, { status: { code: 200, description: 'success' }, data: {} });
      }
      out(404, {});
    });
  }).listen(ZPORT, '127.0.0.1');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whz-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_DATA: dir, ZOHO_TEST_BASE: `http://127.0.0.1:${ZPORT}` }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); zoho.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('connect Zoho Mail, send stage emails from the mailbox, keep secrets hidden', async () => {
  const A = (await call('POST', '/api/register', { name: 'Good To Treat', email: 'g@gtt.com', password: 'password1', invite: 'inv' })).ck;
  assert.equal((await call('POST', '/api/settings/zoho/test', {}, A)).s, 400); // not connected yet
  assert.equal((await call('POST', '/api/settings/zoho', { from: 'rs@whhoohh.com', clientId: 'cid', clientSecret: 'sec' }, A)).s, 400); // missing code
  assert.match((await call('POST', '/api/settings/zoho', { from: 'rs@whhoohh.com', clientId: 'cid', clientSecret: 'sec', code: 'bad' }, A)).j.error, /invalid_code/);
  assert.match((await call('POST', '/api/settings/zoho', { from: 'other@x.com', clientId: 'cid', clientSecret: 'sec', code: 'good' }, A)).j.error, /not a mailbox/);

  const ok = await call('POST', '/api/settings/zoho', { from: 'RS@whhoohh.com', dc: 'in', clientId: 'cid', clientSecret: 'sec', code: 'good' }, A);
  assert.equal(ok.s, 200);
  assert.equal(ok.j.company.settings.zohoFrom, 'rs@whhoohh.com');
  assert.ok(ok.j.company.settings.zohoSecretKey.startsWith('••••') && ok.j.company.settings.zohoRefreshToken.startsWith('••••'));

  // access token from the connect step has expired (expires_in 1s): the test send must refresh it
  await new Promise((r) => setTimeout(r, 1100));
  const t = await call('POST', '/api/settings/zoho/test', { to: 'me@example.com' }, A);
  assert.equal(t.s, 200);
  assert.equal(seen.tokens.at(-1).grant_type, 'refresh_token');
  assert.deepEqual([seen.sent[0].fromAddress, seen.sent[0].toAddress, seen.sent[0].mailFormat], ['rs@whhoohh.com', 'me@example.com', 'plaintext']);

  // a real applicant gets the Applied stage email from the Zoho mailbox
  const role = (await call('POST', '/api/roles', { title: 'Business Development Manager', form: { mustHave: 'sales' } }, A)).j;
  const ap = await call('POST', '/api/public/apply/' + role.slug, { name: 'Neha', email: 'neha@example.com', phone: '9811122222', consent: true, resumeUrl: 'https://example.com/cv.pdf' });
  assert.equal(ap.s, 200, JSON.stringify(ap.j));
  const out = (await call('GET', '/api/outbox', null, A)).j.find((m) => m.to === 'neha@example.com');
  assert.ok(out, 'stage email logged');
  assert.equal(out.status, 'sent');
  assert.match(out.note, /Zoho Mail as rs@whhoohh.com/);
  assert.equal(seen.sent.at(-1).toAddress, 'neha@example.com');

  // invite applicants to the hiring-team conversation from the connected mailbox, once each
  const pv = (await call('POST', `/api/roles/${role.id}/invite-talk`, { preview: true }, A)).j;
  assert.equal(pv.count, 1);
  assert.match(pv.samples[0].body, /\/c\/[0-9a-f]{32}/);
  assert.ok(!/sales/.test(pv.samples[0].body), 'scoring keywords are never revealed');
  const before = seen.sent.length;
  const inv = (await call('POST', `/api/roles/${role.id}/invite-talk`, {}, A)).j;
  assert.equal(inv.sent, 1);
  assert.equal(seen.sent.length, before + 1);
  assert.equal(seen.sent.at(-1).toAddress, 'neha@example.com');
  assert.equal(seen.sent.at(-1).fromAddress, 'rs@whhoohh.com');
  assert.equal((await call('POST', `/api/roles/${role.id}/invite-talk`, {}, A)).j.sent, 0, 'never invited twice');

  // disconnect removes every Zoho setting
  const d = await call('DELETE', '/api/settings/zoho', null, A);
  assert.ok(!Object.keys(d.j.company.settings).some((k) => k.startsWith('zoho')));
});
