// Uploads resumes downloaded from LinkedIn into Hirewith.
// Files must be named hw_<candidateToken>_<anything>.(pdf|doc|docx) in the given folder.
// Each file that uploads (200) is moved into <dir>/hirewith-resumes-uploaded, so reruns skip it.
// The server allows 8 uploads per 15 minutes per IP: on 429 we wait 16 minutes and retry.
// Usage: node upload-resumes.js "C:\Users\ASUS\Downloads"
const fs = require('fs');
const path = require('path');
const dir = process.argv[2];
const done = path.join(dir, 'hirewith-resumes-uploaded');
fs.mkdirSync(done, { recursive: true });
const TYPES = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
(async () => {
  const files = fs.readdirSync(dir).filter((f) => /^hw_[0-9a-f]{32}_.+\.(pdf|docx?)$/i.test(f));
  console.log(files.length, 'file(s) to upload');
  let okCount = 0; const failed = [];
  for (const f of files) {
    if (fs.existsSync(path.join(done, f))) { console.log('already uploaded', f); continue; }
    const tok = f.split('_')[1];
    const ext = f.split('.').pop().toLowerCase();
    const buf = fs.readFileSync(path.join(dir, f));
    if (buf.length > 5 * 1024 * 1024) { console.log('TOO BIG', f); failed.push(f); continue; }
    const name = f.replace(/^hw_[0-9a-f]{32}_/, '');
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = await fetch(`https://hirewith.whhoohh.com/api/public/cand/${tok}/resume`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resume: { name, data: `data:${TYPES[ext]};base64,${buf.toString('base64')}` } }),
      });
      if (r.status === 429) { console.log(new Date().toISOString().slice(11, 19), '429, waiting 16 min'); await wait(16 * 60e3); continue; }
      console.log(r.status, f, r.ok ? '' : await r.text());
      if (r.ok) { try { fs.renameSync(path.join(dir, f), path.join(done, f)); } catch { fs.copyFileSync(path.join(dir, f), path.join(done, f)); } okCount++; } else failed.push(f);
      break;
    }
    await wait(1500);
  }
  console.log('DONE', okCount, 'uploaded;', failed.length, 'failed', failed.join(', '));
})();
