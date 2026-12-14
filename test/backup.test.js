// Deploy handover: a new instance starts while the old one still serves. Nothing written to either may be lost,
// and the old instance must never overwrite what the new one saved. Uses a fake GitHub contents API.
const { test, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [], dirs = [];
let gh, file = null, puts = 0, conflicts = 0;

function fakeGitHub() {
  return new Promise((ok) => {
    gh = http.createServer((req, res) => {
      let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
        if (!req.url.endsWith('/contents/db.enc')) { res.writeHead(404); return res.end('{}'); }
        if (req.method === 'GET') {
          if (!file) { res.writeHead(404); return res.end('{}'); }
          if (/raw/.test(req.headers.accept)) { res.writeHead(200); return res.end(file.buf); }
          if (req.headers['if-none-match'] === `"${file.sha}"`) { res.writeHead(304); return res.end(); }
          res.writeHead(200, { etag: `"${file.sha}"`, 'content-type': 'application/json' });
          return res.end(JSON.stringify({ sha: file.sha }));
        }
        if (req.method === 'PUT') {
          const j = JSON.parse(b);
          if ((file && j.sha !== file.sha) || (!file && j.sha)) { conflicts++; res.writeHead(409); return res.end('{}'); }
          const buf = Buffer.from(j.content, 'base64');
          file = { buf, sha: crypto.createHash('sha1').update(buf).digest('hex') }; puts++;
          res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ content: { sha: file.sha } }));
        }
        res.writeHead(405); res.end();
      });
    }).listen(0, '127.0.0.1', () => ok(gh.address().port));
  });
}

async function start(ghPort) {
  const port = 9200 + Math.floor(Math.random() * 700), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whb-'));
  const p = spawn('node', ['server.js'], { env: { ...process.env, PORT: port, HIRING_DATA: dir, HIRING_INVITE: 'inv', HIRING_BACKUP_REPO: 'o/r', HIRING_BACKUP_TOKEN: 't', HIRING_BACKUP_KEY: 'k', HIRING_BACKUP_API: `http://127.0.0.1:${ghPort}`, HIRING_BACKUP_DELAY_MS: '100' }, stdio: 'ignore' });
  procs.push(p); dirs.push(dir);
  const B = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) { try { await fetch(B + '/robots.txt'); break; } catch { await wait(100); } }
  return { p, call: async (m, u, b, ck) => { const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined }); const sc = r.headers.get('set-cookie'); return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] }; } };
}
after(() => { procs.forEach((p) => p.kill('SIGKILL')); gh && gh.close(); dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })); });

test('deploy handover loses nothing and never clobbers newer data', async () => {
  const ghPort = await fakeGitHub();
  const A = await start(ghPort);
  const ck = (await A.call('POST', '/api/register', { name: 'Acme', email: 'a@acme.com', password: 'password1', invite: 'inv' })).ck;
  const mk = (inst, t) => inst.call('POST', '/api/roles', { title: t, form: {} }, ck);
  const titles = async (inst) => (await inst.call('GET', '/api/roles', null, ck)).j.map((r) => r.title).sort();
  // the free plan allows one open role, so each step closes the open one first
  const closeAll = async (inst) => { for (const r of (await inst.call('GET', '/api/roles', null, ck)).j) if (r.status === 'open') await inst.call('PUT', '/api/roles/' + r.id, { status: 'closed' }, ck); };
  await mk(A, 'R1'); await wait(400);
  assert.ok(file, 'old instance pushed a backup');

  // deploy starts: B restores while A keeps serving and writing
  const B = await start(ghPort);
  await closeAll(A); assert.equal((await mk(A, 'R2')).s, 201);
  await wait(1200); // past the 1s read-pull throttle
  assert.deepEqual(await titles(B), ['R1', 'R2'], 'new instance picks up writes the old one made after it booted');

  await closeAll(A); await mk(A, 'R3'); await wait(400);
  // first change on the new instance: it pulls the latest first, then takes over
  await wait(1200); // past the read-pull throttle, so the write path's own pull is what matters
  await closeAll(B); await mk(B, 'R4'); await wait(400);
  assert.deepEqual(await titles(B), ['R1', 'R2', 'R3', 'R4']);

  // an instance still running the previous code overwrites blindly (no start time in its snapshot):
  // the new instance must keep ownership and put its data back
  const key = crypto.scryptSync('k', 'whhoohh-hiring-backup', 32), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify({ companies: [], roles: [] }), 'utf8'), c.final()]), buf = Buffer.concat([iv, c.getAuthTag(), ct]);
  file = { buf, sha: crypto.createHash('sha1').update(buf).digest('hex') };
  await closeAll(B); await mk(B, 'R4b'); await wait(500);
  assert.deepEqual(await titles(B), ['R1', 'R2', 'R3', 'R4', 'R4b']);

  // the old instance is now superseded: its writes and its shutdown flush must not overwrite the new data
  await closeAll(A); await mk(A, 'R5-lost'); await wait(400);
  assert.ok(conflicts >= 1, 'old instance was refused');
  A.p.kill('SIGTERM'); await wait(600);

  const C = await start(ghPort); // next restart restores exactly what the new instance owns
  assert.deepEqual(await titles(C), ['R1', 'R2', 'R3', 'R4', 'R4b']);
});
