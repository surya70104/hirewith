// Resume viewer back end: DOCX text extraction, PDF text from the browser, saved keywords, tenant isolation.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const PORT = 9000 + Math.floor(Math.random() * 50);
const B = `http://127.0.0.1:${PORT}`;
let proc, dir;

async function call(m, u, b, ck) {
  const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}

// Minimal valid PDF with one line of Helvetica text.
function makePdf(text) {
  const content = `BT /F1 14 Tf 72 720 Td (${text}) Tj ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
// Minimal .docx: a zip with word/document.xml (deflated) and a stored [Content_Types].xml.
function makeDocx(paras) {
  const files = [['[Content_Types].xml', Buffer.from('<?xml version="1.0"?><Types/>'), 0],
    ['word/document.xml', Buffer.from(`<w:document><w:body>${paras.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`), 8]];
  const locals = [], centrals = []; let off = 0;
  for (const [name, raw, method] of files) {
    const data = method ? zlib.deflateRawSync(raw) : raw, nb = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(method, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nb, data); centrals.push(ch, nb); off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
module.exports = { makePdf, makeDocx };

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whr-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_DATA: dir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('resume text, saved keywords and isolation', async () => {
  const A = (await call('POST', '/api/register', { name: 'Good To Treat', email: 'g@gtt.com', password: 'password1', invite: 'inv' })).ck;
  const Bc = (await call('POST', '/api/register', { name: 'Other', email: 'o@o.com', password: 'password1', invite: 'inv' })).ck;
  const role = (await call('POST', '/api/roles', { title: 'Business Development Manager', form: { mustHave: 'sales' } }, A)).j;
  const apply = (name, email, file, fname) => call('POST', '/api/public/apply/' + role.slug, { name, email, consent: true, resume: { name: fname, data: 'data:;base64,' + file.toString('base64') } });
  assert.equal((await apply('Docx Person', 'd@example.com', makeDocx(['Merchant acquisition in Delhi', 'Zomato &amp; Swiggy partner onboarding']), 'cv.docx')).s, 200);
  assert.equal((await apply('Pdf Person', 'p@example.com', makePdf('Field sales Gurugram'), 'cv.pdf')).s, 200);
  const cs = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates;
  const dx = cs.find((c) => c.name === 'Docx Person'), pd = cs.find((c) => c.name === 'Pdf Person');

  // DOCX text is extracted on upload and served for the viewer
  assert.match(dx.resumeText, /Merchant acquisition in Delhi\nZomato & Swiggy partner onboarding/);
  assert.equal((await call('GET', `/api/candidates/${dx.id}/resume-text`, null, A)).j.text, dx.resumeText);
  // PDF text arrives from the browser; only for PDFs, only for the owner
  assert.equal((await call('GET', `/api/candidates/${pd.id}/resume-text`, null, A)).j.text, '');
  assert.equal((await call('POST', `/api/candidates/${dx.id}/resume-text`, { text: 'x' }, A)).s, 400);
  assert.equal((await call('POST', `/api/candidates/${pd.id}/resume-text`, { text: 'Field   sales\n\n\n\nGurugram' }, Bc)).s, 404);
  assert.equal((await call('POST', `/api/candidates/${pd.id}/resume-text`, { text: 'Field   sales\n\n\n\nGurugram' }, A)).j.chars, 'Field sales\n\nGurugram'.length);

  // keywords: trimmed, deduped case-insensitively, removable, private to the company
  let k = await call('POST', `/api/candidates/${pd.id}/keywords`, { add: ['  Field   sales ', 'field sales', 'Gurugram', 'x'] }, A);
  assert.deepEqual(k.j.keywords, ['Field sales', 'Gurugram']);
  k = await call('POST', `/api/candidates/${pd.id}/keywords`, { remove: 'GURUGRAM' }, A);
  assert.deepEqual(k.j.keywords, ['Field sales']);
  assert.equal((await call('POST', `/api/candidates/${pd.id}/keywords`, { add: 'hack' }, Bc)).s, 404);
  const after = (await call('GET', '/api/roles/' + role.id, null, A)).j.candidates.find((c) => c.id === pd.id);
  assert.deepEqual(after.keywords, ['Field sales']);
  assert.match(after.resumeText, /Gurugram/);

  // the viewer's files are served with the right types
  assert.equal((await fetch(B + '/vendor/pdfjs/pdf.min.mjs')).headers.get('content-type'), 'text/javascript');
  assert.equal((await fetch(B + '/resume-viewer.js')).status, 200);
});
