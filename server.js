// Whhoohh Hiring: multi-company hiring workspace. Zero dependencies (Node 18+).
// Run: node hiring/server.js   -> http://localhost:8787
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const PORT = +process.env.PORT || 8787;
const BASE = process.env.HIRING_BASE_URL || `http://localhost:${PORT}`;
const DATA = process.env.HIRING_DATA || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA, 'db.json');
const PUB = path.join(__dirname, 'public');
fs.mkdirSync(DATA, { recursive: true });

// ---------- store ----------
const emptyDb = () => ({ companies: [], sessions: [], roles: [], candidates: [], messages: [], runs: [], invites: [], activity: [], accessRequests: [], planLog: [], questions: [], alerts: [], templates: [], tasks: [], invite: '' });
let db = emptyDb();
function loadDb() {
  if (fs.existsSync(DB_FILE)) db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
  db.invites = db.invites || []; db.activity = db.activity || []; db.accessRequests = db.accessRequests || []; db.planLog = db.planLog || []; db.questions = db.questions || []; db.alerts = db.alerts || []; db.templates = db.templates || []; db.tasks = db.tasks || [];
  if (!db.invite) db.invite = process.env.HIRING_INVITE || crypto.randomBytes(5).toString('hex');
  for (const c of db.candidates || []) if (c.phone) c.phone = normPhone(c.phone); // older records saved without a country code
}
loadDb();

// ---------- free-tier durability: encrypted snapshot in a private GitHub repo ----------
// Hosts with free plans have no persistent disk. Set HIRING_BACKUP_REPO (owner/name of a PRIVATE repo),
// HIRING_BACKUP_TOKEN (fine-grained token, Contents read/write on that repo only) and HIRING_BACKUP_KEY
// (any long secret). The database is AES-256-GCM encrypted before it leaves the server.
const BK = { repo: process.env.HIRING_BACKUP_REPO, token: process.env.HIRING_BACKUP_TOKEN, pass: process.env.HIRING_BACKUP_KEY };
const bkOn = !!(BK.repo && BK.token && BK.pass);
const bkKey = bkOn ? crypto.scryptSync(BK.pass, 'whhoohh-hiring-backup', 32) : null;
const GH_API = process.env.HIRING_BACKUP_API || 'https://api.github.com'; // overridable for tests
const bkUrl = () => `${GH_API}/repos/${BK.repo}/contents/db.enc`;
const bkHead = (accept) => ({ Authorization: 'Bearer ' + BK.token, Accept: accept, 'User-Agent': 'whhoohh-hiring', 'X-GitHub-Api-Version': '2022-11-28' });
function encrypt(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', bkKey, iv);
  const ct = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}
function decrypt(buf) {
  const d = crypto.createDecipheriv('aes-256-gcm', bkKey, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
}
// Deploys overlap: the new instance starts (and restores) while the old one is still taking requests, and the
// old one only stops after the new one is live. To lose nothing across that handover:
//  - every change is pushed within seconds (write-through), not after a long quiet period;
//  - a push only replaces the snapshot this instance last saw (compare-and-swap on the file's sha). If someone
//    else wrote since, this instance has been superseded and stops writing instead of overwriting newer data;
//  - a new instance is "in handover" until its first change: it keeps pulling newer snapshots (the old
//    instance's last writes and its shutdown flush), and pulls once more right before its first change.
let bkSha = null, bkEtag = null, bkTimer = null, bkBusy = null, bkDirty = false, bkSuperseded = false;
let handover = bkOn, lastPull = 0;
const BOOT = Date.now(); // the newest instance (latest start) always owns the data
const BK_DELAY = +process.env.HIRING_BACKUP_DELAY_MS || 2000;
async function bkMeta() { // sha of the current snapshot; cheap when unchanged (conditional request)
  const r = await fetch(bkUrl(), { headers: { ...bkHead('application/vnd.github+json'), ...(bkEtag ? { 'If-None-Match': bkEtag } : {}) } });
  if (r.status === 304) return { sha: bkSha, same: true };
  if (r.status === 404) return { sha: null };
  if (!r.ok) throw new Error('backup check failed ' + r.status);
  bkEtag = r.headers.get('etag'); return { sha: (await r.json()).sha };
}
async function bkFetch() {
  const r = await fetch(bkUrl(), { headers: bkHead('application/vnd.github.raw+json') });
  if (!r.ok) throw new Error('backup read failed ' + r.status);
  return decrypt(Buffer.from(await r.arrayBuffer()));
}
async function restoreBackup() {
  if (!bkOn || fs.existsSync(DB_FILE)) { handover = false; return; }
  const m = await bkMeta();
  if (!m.sha) { handover = false; return console.log('Backup: none yet'); }
  fs.writeFileSync(DB_FILE, await bkFetch()); bkSha = m.sha;
  // the previous instance is long gone after this; stop checking even if nobody has changed anything yet
  setTimeout(() => { handover = false; }, +process.env.HIRING_HANDOVER_MS || 15 * 60000).unref();
  console.log('Backup: database restored');
}
// During handover: take the newer snapshot if the old instance pushed one since we loaded.
async function pullIfNewer() {
  if (!handover || !bkOn) return;
  lastPull = Date.now();
  try {
    const m = await bkMeta();
    if (m.same || !m.sha || m.sha === bkSha) return;
    const text = await bkFetch(); bkSha = m.sha;
    fs.writeFileSync(DB_FILE, text); resetDb(); console.log('Backup: took newer snapshot from the previous instance');
  } catch (e) { console.error('Backup pull', e.message); }
}
async function pushBackup() {
  if (!bkOn || bkSuperseded) return;
  if (bkBusy) { bkDirty = true; return bkBusy; } // a push is in flight: run once more after it
  bkBusy = (async () => {
    do {
      bkDirty = false;
      try {
        db._writerBoot = BOOT;
        const put = () => fetch(bkUrl(), { method: 'PUT', headers: bkHead('application/vnd.github+json'), body: JSON.stringify({ message: 'backup ' + now(), content: encrypt(JSON.stringify(db)).toString('base64'), ...(bkSha ? { sha: bkSha } : {}) }) });
        let r = await put();
        if (r.status === 409 || r.status === 422) {
          // Someone else wrote since we last saw the snapshot. If it was an instance that started before us
          // (the one being replaced, possibly running older code), we own the data: take it over.
          // If it started after us, we are the one being replaced: stop writing.
          let theirs = 0; try { theirs = +JSON.parse(await bkFetch())._writerBoot || 0; } catch {}
          if (theirs > BOOT) { bkSuperseded = true; console.error('Backup: a newer instance owns the data now; this one stops writing'); }
          else { bkEtag = null; bkSha = (await bkMeta()).sha; r = await put(); }
        }
        if (r.ok) { bkSha = (await r.json()).content.sha; bkEtag = null; }
        else if (!bkSuperseded) console.error('Backup push failed', r.status);
      } catch (e) { console.error('Backup error', e.message); }
    } while (bkDirty && !bkSuperseded);
  })();
  try { await bkBusy; } finally { bkBusy = null; }
}
function resetDb() { db = emptyDb(); loadDb(); }
const scheduleBackup = () => { if (bkOn && !handover) { clearTimeout(bkTimer); bkTimer = setTimeout(pushBackup, BK_DELAY); } };
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { // hosts send SIGTERM before stopping the instance
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 1)); } catch {}
  clearTimeout(bkTimer); if (!handover) { if (bkBusy) await bkBusy; await pushBackup(); } process.exit(0);
});

// ---------- resumes: local file + encrypted copy in the private data repo ----------
const RES_DIR = path.join(DATA, 'resumes');
fs.mkdirSync(RES_DIR, { recursive: true });
const RES_TYPES = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
function sniffResume(buf) {
  if (buf.subarray(0, 4).toString('latin1') === '%PDF') return 'pdf';
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) return 'doc';
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf.includes(Buffer.from('word/'))) return 'docx';
  return null;
}
function parseResume(r) {
  if (!r || !r.data) return null;
  const buf = Buffer.from(String(r.data).replace(/^data:[^,]*,/, ''), 'base64');
  if (!buf.length) return null;
  if (buf.length > 5 * 1024 * 1024) throw new Error('Resume must be smaller than 5 MB');
  const kind = sniffResume(buf);
  if (!kind) throw new Error('Resume must be a PDF, DOC or DOCX file');
  return { buf, kind, name: String(r.name || 'resume.' + kind) };
}
// One file out of a zip (.docx and .xlsx are zips). No dependencies.
function zipEntry(buf, wanted) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  let p = buf.readUInt32LE(e + 16); const n = buf.readUInt16LE(e + 10);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    if (buf.toString('utf8', p + 46, p + 46 + nl) === wanted) {
      const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), raw = buf.subarray(start, start + size);
      return (method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: 20e6 }) : raw).toString('utf8');
    }
    p += 46 + nl + xl + cl;
  }
  return null;
}
// Plain text of a .docx (a zip holding word/document.xml), for viewing and search.
function docxText(buf) {
  const xml = zipEntry(buf, 'word/document.xml');
  if (xml === null) throw new Error('no word/document.xml');
  return xml.replace(/<w:p[ >](?:(?!<\/w:p>)[\s\S])*?(?:<w:numPr>|<w:pStyle w:val="List)(?:(?!<\/w:p>)[\s\S])*?<w:t[ >]/g, (m) => m.replace(/<w:t([ >])(?![\s\S]*<w:t[ >])/, '<w:t>• </w:t><w:t$1')).replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>|<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 60000);
}
// --- Fill the New role form from a job description (FEAT-027, ADR-0014). Rules only, no dependencies. ---
const xmlText = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
// Rows of cells (from a sheet or CSV) as "label: value" lines.
function rowsToText(rows) {
  rows = rows.map((r) => Array.from(r, (v) => String(v ?? '').trim())).filter((r) => r.some(Boolean));
  const out = [], put = (label, value) => value.includes('\n') ? out.push(label + ':', value) : out.push(label + ': ' + value);
  // one header row of field names, then one row per role: take the first role
  if (rows.length > 1 && rows[0].filter((v) => jdLabel(v)).length >= 3) {
    rows[0].forEach((h, i) => { if (h && rows[1][i]) put(h, rows[1][i]); });
    return out.join('\n');
  }
  for (let i = 0; i < rows.length; i++) {
    const [a, ...rest] = rows[i], value = rest.filter(Boolean);
    if (a && jdLabel(a)) {
      while (rows[i + 1] && !rows[i + 1][0]) value.push(...rows[++i].filter(Boolean)); // rows under a label belong to it
      if (value.length) put(a, value.join('\n')); else out.push(a);
    } else out.push(rows[i].filter(Boolean).join(' '));
  }
  return out.join('\n');
}
function xlsxText(buf) {
  const strings = [...String(zipEntry(buf, 'xl/sharedStrings.xml') || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText(m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '')));
  const rows = [];
  for (let n = 1; n <= 10; n++) {
    const sheet = zipEntry(buf, `xl/worksheets/sheet${n}.xml`);
    if (!sheet) break;
    for (const row of String(sheet).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const [, attrs, inner = ''] of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\br="([A-Z]+)/.exec(attrs), col = ref ? [...ref[1]].reduce((t, ch) => t * 26 + ch.charCodeAt(0) - 64, 0) - 1 : cells.length;
        const v = (/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1];
        if (col < 50) cells[col] = /t="s"/.test(attrs) ? strings[+v] || '' : /t="inlineStr"/.test(attrs) ? xmlText(inner) : xmlText(v || '');
      }
      rows.push(cells);
      if (rows.length >= 2000) break;
    }
  }
  return rowsToText(rows);
}
function csvRows(text) {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch !== '"') cell += ch; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (ch === '"' && !cell) quoted = true;
    else if (ch === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (ch === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += ch;
  }
  rows.at(-1).push(cell);
  return rows;
}
function jdFileText(file) {
  const name = String(file.name || '').toLowerCase(), buf = Buffer.from(String(file.data || '').replace(/^data:[^,]*,/, ''), 'base64');
  if (!buf.length) throw new Error('The file is empty');
  if (buf.length > 5 * 1024 * 1024) throw new Error('The file must be smaller than 5 MB');
  const zipped = buf[0] === 0x50 && buf[1] === 0x4b;
  if (/\.docx$/.test(name) && zipped) return docxText(buf);
  if (/\.xlsx$/.test(name) && zipped) return xlsxText(buf);
  if (/\.csv$/.test(name)) return rowsToText(csvRows(buf.toString('utf8').replace(/^﻿/, '')));
  if (/\.(txt|md)$/.test(name)) return buf.toString('utf8').replace(/^﻿/, '');
  throw new Error('Upload a PDF, DOCX, XLSX, CSV or TXT file. Save old .doc or .xls files in the newer format first');
}
// Headings and labels people use, mapped to form fields. "skip" sections are not copied anywhere.
const JD_LABELS = Object.fromEntries(Object.entries({
  title: 'job title|job|title|position|position title|role|role title|designation|job role|job position',
  description: 'position overview|job purpose|purpose of the role|the role|your role|compensation and benefits|benefits and perks|employee benefits|why join us|job description|description|role description|about the role|about this role|role overview|overview|job summary|summary|responsibilities|key responsibilities|your responsibilities|roles and responsibilities|roles responsibilities|what you will do|what you ll do|duties|who should apply|benefits|perks|what we offer',
  mustHave: 'essential skills|essential requirements|required skills and qualifications|skills and qualifications|skills and experience|qualifications and skills|candidate requirements|skill set|skillset|skills needed|skill required|must have|must haves|must have skills|required skills|skills required|key skills|skills|technical skills|requirements|job requirements|what you need|what you must have|what we are looking for|what we re looking for|qualifications|required qualifications|mandatory skills',
  niceToHave: 'desirable|desirable skills|nice to have|nice to have skills|good to have|good to have skills|preferred skills|preferred qualifications|preferred|bonus|plus points',
  minYears: 'minimum years of experience|exp|exp min|min exp|exp required|experience min|exp in years|experience|experience required|required experience|minimum experience|min experience|years of experience|work experience|total experience',
  maxYears: 'exp max|max exp|experience max|maximum experience|max experience|maximum years',
  locations: 'location|locations|job location|work location|city|place of work',
  workMode: 'mode|work mode|mode of work|work type|workplace type|work arrangement',
  salary: 'salary|salary range|ctc|budget|compensation|package|pay|stipend|remuneration|ctc range',
  headcount: 'openings|number of openings|no of openings|vacancies|number of vacancies|no of vacancies|headcount|positions|no of positions|number of positions',
  hiringManager: 'reporting to|hiring manager|reporting manager',
  onBehalfOf: 'partner company|on behalf of|hiring on behalf of',
  publicName: 'public employer name|public company name',
  preferredCompanies: 'preferred current or past employers|preferred companies|preferred employers|target companies',
  excludeTerms: 'deal breakers|dealbreakers|exclude|not suitable|do not apply if',
  hardRequirements: 'hard requirements|mandatory requirements|mandatory|certifications|certification required|certifications required|licences|licenses|licences required',
  knowledgeMin: 'knowledge pass mark|pass mark',
  screeningQuestion: 'required questions on the apply page|screening questions|screening question|questions|questions for applicants|knowledge questions',
  screeningRubric: 'answer rubric|rubric|expected answers',
  scoreWeights: 'score weights',
  assignmentQuestions: 'assignment|assignment questions|take home task|take home assignment|task',
  assignmentKeywords: 'assignment auto check keywords|assignment keywords',
  assignmentDueDays: 'assignment due|assignment due days|assignment due in days|due in days',
  officeLocation: 'office location|office address',
  introDetails: 'intro message details',
  introTemplate: 'intro message template',
  skip: 'position details|interview process|selection process|hiring process|application process|equal opportunity|equal opportunity statement|about us|about the company|about company|company overview|who we are|how to apply|contact|contact us|disclaimer',
}).flatMap(([field, names]) => names.split('|').map((n) => [n, field])));
const jdLabel = (s) => {
  const k = String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/^\s*\d+[.)]\s*/, '').replace(/[^a-z]+/g, ' ').trim();
  return k.length < 45 && Object.hasOwn(JD_LABELS, k) ? JD_LABELS[k] : '';
};
const PAY_RX = /\b(salary|ctc|stipend|remuneration|lpa)\b|₹|\binr\b|\b(lakhs?|lacs?)\b|per annum|\b(budget|compensation|package|pay)\b\s*(:|-|–|range\b)|\bbudget\b.*\d/i;
const JD_CITIES = 'Hyderabad|Secunderabad|Bengaluru|Bangalore|Chennai|Mumbai|Navi Mumbai|Pune|Delhi|New Delhi|Gurugram|Gurgaon|Noida|Kolkata|Ahmedabad|Jaipur|Kochi|Coimbatore|Indore|Chandigarh|Lucknow|Nagpur|Vizag|Visakhapatnam|Vijayawada|Bhubaneswar|Trivandrum|Mysuru|Surat|Vadodara'.split('|');
const YRS = '(?:yea+rs?|yrs?)';
const JD_LIST = ['mustHave', 'niceToHave', 'locations', 'preferredCompanies', 'excludeTerms', 'assignmentKeywords'];
const JD_LINES = ['hardRequirements', 'screeningQuestion', 'screeningRubric', 'assignmentQuestions', 'introDetails', 'introTemplate'];
const JD_CARRY_ON = ['description', 'screeningQuestion', 'screeningRubric', 'assignmentQuestions', 'introDetails', 'introTemplate'];
// Short skill names out of requirement lines; long sentences stay in the description only.
function jdSkills(lines) {
  const out = [];
  for (const line of lines) {
    const parts = line.split(/[,;•]|\band\b/i);
    if (parts[0].replace(/^\s*(?:strong |good )?(?:knowledge|experience|understanding|proficiency) (?:of|in|with) /i, '').trim().split(/\s+/).length > 4) continue;
    for (let s of parts) {
      s = s.replace(/^\s*(?:(?:very |a )?(?:strong|good|solid|excellent|sound|basic|deep|proven|hands[- ]on)\s+)?(?:(?:knowledge|understanding|experience|command|grasp)\s+(?:of|in|with)\s+|(?:proficiency|proficient|expertise|skilled|familiarity|familiar)\s+(?:in|with|of)\s+)?/i, '')
        .replace(/\s+skills?\.?$/i, '').replace(/[.:]+$/, '').trim();
      if (s && s.length <= 40 && s.split(/\s+/).length <= 4 && !new RegExp(`\\b${YRS}\\b`, 'i').test(s) && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
    }
  }
  return out.slice(0, 20);
}
const NICE_RX = /(?:(?:good|nice|great) to have|(?:good|great|bonus) if (?:they|you|the candidate) (?:knows?|has|have))\s*(?:skills?\s*)?(?::|-|such as|like|is|are)?\s*([^.!?]+)|([^.!?,]+?)\s+(?:is|would be|will be) (?:a )?(?:plus|bonus|an advantage)/i;
const MUST_RX = /(?:skills?\s*(?:required|needed)?\s*(?:such as|like|including|includes?|are|:)|must (?:know|have (?:skills? )?(?:in|of))|should (?:know|be (?:good|strong) (?:in|at))|proficient in)\s*:?-?\s*([^.!?]+)/i;
function jdProse(text) {
  const must = [], nice = [];
  for (const s of text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/)) {
    const n = s.match(NICE_RX), m = !n && s.match(MUST_RX);
    if (n) nice.push(n[1] || n[2]); else if (m) must.push(m[1]);
  }
  const said = text.replace(/^subject\s*:.*$/gim, ''), jobAfter = (lead) => said.match(new RegExp(lead + String.raw`\s+(?:an?\s+)?([A-Za-z][A-Za-z/&+ -]{2,60}?)(?=\s+(?:and|to|who|with|for|in|at)\b|[.,!\n(]|$)`));
  const named = jobAfter(String.raw`\b(?:[Ww]e (?:need|require)|[Ll]ooking for|[Ww]e are hiring)`) || jobAfter(String.raw`\b(?:[Hh]iring|[Oo]pening for)(?!\s+[Mm]anager\b)`)
    || said.match(/^\s*(?!(?:we|the|a|an|our|candidates?|you|they|this)\b)([A-Za-z][A-Za-z/&+ -]{2,40}?)\s+(?:and\s+)?(?:needs?|should|must|with|having|who)\b/i);
  const title = named ? named[1].trim().replace(/^./, (c) => c.toUpperCase()) : '';
  return { title, must, nice };
}
const COMPANY_RX = /\b(private limited|pvt\.?|ltd\.?|limited|llp|inc\.?|solutions|technologies|advisors|learning)\s*$/i;
const SIGNOFF_RX = /^(thanks|thank you|regards|kind regards|best regards|warm regards|sincerely)\b/i;
// The covering-letter parts of an unlabelled document do not belong in a public description.
function jdBody(lines) {
  const end = lines.findIndex((l) => SIGNOFF_RX.test(l));
  return (end < 0 ? lines : lines.slice(0, end))
    .filter((l) => !/^(dear\b|hi\b|hello\b|subject\s*:)/i.test(l) && !(l.length < 80 && COMPANY_RX.test(l)))
    .map((l) => l.split(/(?<=[.!?])\s+/).filter((x) => !/do not (publish|share|disclose)|internal only/i.test(x)).join(' ')).filter(Boolean);
}
function roleFromText(text) {
  // a long line that stops mid-sentence was only wrapped (PDF text)
  text = String(text || '').slice(0, 60000).replace(/\r/g, '').replace(/^(.{60,}[a-z,])\n(?=[a-z])/gm, '$1 ');
  const sec = {}, lead = [], notes = [];
  let open = '';
  const single = (f) => !['description', ...JD_LIST, ...JD_LINES, 'skip', 'salary'].includes(f);
  const add = (field, value, heading) => {
    const s = (sec[field] ||= []);
    if (field === 'description' && heading && !/^(job |role )?description$/i.test(heading)) s.push('', heading + ':');
    if (value) s.push(value);
  };
  for (const raw of text.split('\n')) {
    const bullet = /^\s*(?:[•●▪◦‣*·-]|\d{1,2}[.)])\s+/;
    const line = raw.replace(bullet, '').trim();
    if (!line) { if (open === 'description' || open === 'introTemplate') sec[open].push(''); continue; }
    const pair = line.match(/^([^:\t|]{2,45}?)\s*(?::\s*[-–=>]*|\t|\||\s[-–—=]\s)\s*(.*)$/);
    const field = pair ? jdLabel(pair[1]) : jdLabel(line.replace(/[:\-–—\s]+$/, ''));
    if (field) {
      const value = pair ? pair[2].trim() : '';
      add(field, value, pair ? pair[1].trim() : line.replace(/[:\-–—\s]+$/, ''));
      open = value && !JD_CARRY_ON.includes(field) ? '' : field;
      continue;
    }
    if (open) { add(open, open === 'description' && bullet.test(raw) ? '- ' + line : line); if (single(open)) open = ''; }
    else lead.push(line);
  }

  const form = {};
  const first = (f) => (sec[f] || []).find(Boolean) || '';
  const prose = jdProse(text);
  const title = sec.title ? first('title') : lead.slice(0, 4).find((l) => l.length <= 80 && l.split(/\s+/).length <= 9 && !/:|[.?!,]$/.test(l) && !COMPANY_RX.test(l) && !/^(job description|jd|hiring|we are hiring|hi|hello|hey|dear|thanks|thank you|regards|best regards)\b/i.test(l) && !PAY_RX.test(l)) || prose.title;

  // Pay never reaches a public field (ADR-0008).
  let payFound = !!sec.salary;
  const noPay = (lines) => lines.map((l) => l && (l.split(/(?<=[.!?])(?<!\b(?:Rs|rs|INR|approx)\.)\s+/).filter((x) => { const pay = PAY_RX.test(x); payFound ||= pay; return !pay; }).join(' ') || null)).filter((l) => l !== null);

  let desc = noPay(sec.description || jdBody(lead.filter((l) => l !== title))).join('\n').replace(/^[^\n]{2,40}:\n\n(?=[^\n]{2,40}:\n)/gm, '');
  const needs = noPay(sec.mustHave || []);
  if (needs.length && desc) desc += '\n\nWhat you need:\n' + needs.map((l) => '- ' + l.replace(/^[-•]\s*/, '')).join('\n');
  form.description = desc.replace(/\n{3,}/g, '\n\n').trim();

  for (const [f, said] of [['mustHave', prose.must], ['niceToHave', prose.nice]]) form[f] = jdSkills(noPay(sec[f] || said)).join(', ');
  for (const f of ['preferredCompanies', 'excludeTerms', 'assignmentKeywords']) form[f] = splitList((sec[f] || []).join('\n')).join(', ');
  for (const f of ['screeningRubric', 'assignmentQuestions', 'introDetails']) form[f] = (sec[f] || []).filter(Boolean).join('\n');
  form.introTemplate = (sec.introTemplate || []).join('\n').trim();
  form.screeningQuestion = (sec.screeningQuestion || []).filter(Boolean).slice(0, 10).join('\n');
  for (const f of ['hiringManager', 'onBehalfOf', 'publicName', 'scoreWeights', 'officeLocation']) form[f] = first(f);
  for (const f of ['headcount', 'assignmentDueDays', 'knowledgeMin', 'maxYears']) form[f] = (first(f).match(/\d+/) || [''])[0];
  if (!form.headcount) form.headcount = (String(text).match(/\b(\d{1,3})\s+(?:openings?|vacanc(?:y|ies)|positions?)\b/i) || [])[1] || '';

  const yearLines = [first('minYears'), ...(sec.mustHave || []), ...text.split(/\n|(?<=[.!?])\s+/).filter((l) => /experience|\bexp\b/i.test(l))];
  for (const l of yearLines) {
    const m = l.match(new RegExp(`(\\d{1,2})\\s*(?:-|–|to)\\s*(\\d{1,2})\\s*\\+?\\s*${YRS}`, 'i')) || l.match(new RegExp(`(\\d{1,2})\\s*\\+?\\s*${YRS}\\b`, 'i'));
    if (m) { form.minYears = m[1]; if (m[2] && !form.maxYears) form.maxYears = m[2]; break; }
  }
  if (!form.minYears && first('minYears')) {
    const m = first('minYears').match(/^\D{0,12}(\d{1,2})(?:\s*(?:-|–|to)\s*(\d{1,2}))?/);
    if (m) { form.minYears = m[1]; if (m[2] && !form.maxYears) form.maxYears = m[2]; } else if (/fresher/i.test(first('minYears'))) form.minYears = '0';
  }

  const where = noPay(sec.locations || []).join(', ');
  form.locations = where ? splitList(where.replace(/\s*[\/(|].*?(\)|$)/g, '').replace(/\b(on-?site|hybrid|remote)\b/gi, '')).filter((c) => !/^(india|telangana|karnataka|tamil nadu|maharashtra|andhra pradesh|kerala|gujarat|uttar pradesh|haryana|west bengal|rajasthan)$/i.test(c)).join(', ')
    : JD_CITIES.filter((c) => new RegExp(`\\b${c}\\b`, 'i').test(text)).slice(0, 3).join(', ');
  const modeIn = first('workMode') || where || (sec.workMode ? '' : text);
  form.workMode = /\bhybrid\b/i.test(modeIn) ? 'hybrid' : /\bremote\b|work from home/i.test(modeIn) ? 'remote' : /\bon-?site\b|work from office|in[- ]office|^office$/i.test(modeIn) ? 'onsite' : first('workMode');

  let hard = (sec.hardRequirements || []).filter(Boolean);
  if (!hard.length) hard = String(text).split('\n').filter((l) => /\b(mandatory|required|must)\b/i.test(l))
    .map((l) => (l.match(/\b(?:NISM[\s-]*(?:Series[\s-]*)?[IVXLA\d]+(?:-[A-Z])?|CFA|FRM|CFP|CPA|ACCA|CWM)\b/gi) || []).join(' | ')).filter(Boolean);
  form.hardRequirements = [...new Set(hard.map((l) => l.replace(/[.;]+$/, '').replace(/\s+or\s+|\s*\/\s*/gi, ' | ')))].join('\n');

  for (const k of Object.keys(form)) { form[k] = String(form[k] || '').slice(0, 4000); if (!form[k]) delete form[k]; }
  if (payFound) notes.push('Salary or budget details were left out, so they are never published (ADR-0008).');
  if (!title) notes.push('No job title found. Type it in.');
  const missing = [['description', 'description'], ['mustHave', 'must-have skills'], ['minYears', 'experience'], ['locations', 'location']].filter(([k]) => !form[k]).map(([, l]) => l);
  if (missing.length) notes.push('Not found in the document: ' + missing.join(', ') + '.');
  return { title: title.slice(0, 120), form, filled: [...(title ? ['title'] : []), ...Object.keys(form)], notes };
}
const resUrl = (cid) => `https://api.github.com/repos/${BK.repo}/contents/resumes/${cid}.enc`;
// PDF text is read in the uploader's browser (pdf.js) and sent with the file, so every resume is searchable and
// scored from the moment it arrives. DOCX text is read on the server in storeResume.
function takeResumeText(c, file, b) {
  if (file.kind !== 'pdf' || !b || typeof b.resumeText !== 'string') return;
  const t = b.resumeText.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 60000);
  if (t.length < 40) return;
  c.resumeText = t;
  const r = db.roles.find((x) => x.id === c.roleId);
  if (r) Object.assign(c, (({ score, reasons, matched }) => ({ score, reasons, matched }))(scoreCandidate(r, c)));
}
async function storeResume(c, file) {
  fs.writeFileSync(path.join(RES_DIR, c.id), file.buf);
  c.resume = { name: file.name.replace(/[^\w.\- ()]/g, '_').slice(0, 90), kind: file.kind, size: file.buf.length, at: new Date().toISOString() };
  c.history.push({ ts: c.resume.at, event: 'Resume uploaded (' + c.resume.name + ')' });
  delete c.resumeText; // PDFs are indexed by the recruiter's browser on first view; DOCX text is read here
  if (file.kind === 'docx') try { c.resumeText = docxText(file.buf); } catch {}
  if (!bkOn) return;
  try {
    const h = await fetch(resUrl(c.id), { headers: bkHead('application/vnd.github+json') });
    const sha = h.ok ? (await h.json()).sha : undefined;
    const r = await fetch(resUrl(c.id), { method: 'PUT', headers: bkHead('application/vnd.github+json'), body: JSON.stringify({ message: 'resume ' + c.id, content: encrypt(file.buf.toString('base64')).toString('base64'), sha }) });
    if (!r.ok) console.error('resume backup failed', r.status);
  } catch (e) { console.error('resume backup', e.message); }
}
async function loadResume(cid) {
  const f = path.join(RES_DIR, cid);
  if (fs.existsSync(f)) return fs.readFileSync(f);
  if (!bkOn) return null;
  const r = await fetch(resUrl(cid), { headers: bkHead('application/vnd.github.raw+json') });
  if (!r.ok) return null;
  const buf = Buffer.from(decrypt(Buffer.from(await r.arrayBuffer())), 'base64');
  fs.writeFileSync(f, buf);
  return buf;
}
async function dropResume(cid) {
  try { fs.unlinkSync(path.join(RES_DIR, cid)); } catch {}
  if (!bkOn) return;
  try {
    const h = await fetch(resUrl(cid), { headers: bkHead('application/vnd.github+json') });
    if (h.ok) await fetch(resUrl(cid), { method: 'DELETE', headers: bkHead('application/vnd.github+json'), body: JSON.stringify({ message: 'delete resume ' + cid, sha: (await h.json()).sha }) });
  } catch {}
}
// WhatsApp needs the full international number without '+': 10-digit Indian numbers get 91.
function waNumber(p) {
  let d = String(p || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10) d = '91' + d;
  return d.length >= 11 ? d : '';
}
// Stored form of a phone number: +<country code><number>, India (+91) when no country code was given.
// Anything that does not look like a phone number is kept as typed.
function normPhone(p) {
  const s = String(p || '').trim().slice(0, 30);
  if (!s) return '';
  const d = s.replace(/\D/g, '');
  if (s.startsWith('+') && d.length >= 8) return '+' + d;
  if (s.startsWith('00') && d.length >= 10) return '+' + d.slice(2);
  const w = waNumber(s);
  return w ? '+' + w : s;
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, DB_FILE);
    scheduleBackup();
  }, 50);
}
const id = (p) => p + crypto.randomBytes(6).toString('hex');
const now = () => new Date().toISOString();
db.hires = db.hires || [];
db.invites = db.invites || [];
db.activity = db.activity || [];

// ---------- plans (prices in INR; edit here) ----------
// Strategy: free to start (1 role, inbound only), so a company sees value before paying. Paid tiers unlock
// the sourcing copilot, WhatsApp and volume. "Pay per hire" removes the monthly risk for contract hiring:
// nothing until someone joins. A hire is logged when a candidate is moved to the Joined/Hired stage.
const PLANS = {
  free:    { id: 'free',    name: 'Free',        price: 0,    perHire: 0,    roles: 1,  candidates: 50,   copilot: false, whatsapp: false, blurb: '1 open role, 50 candidates, apply page listed on Google Jobs, assignments, email messages.' },
  perhire: { id: 'perhire', name: 'Pay per hire', price: 0,   perHire: 4999, roles: 10, candidates: 500,  copilot: true,  whatsapp: true,  blurb: 'No monthly fee. Rs 4,999 only when a hire joins. Everything in Growth.' },
  growth:  { id: 'growth',  name: 'Growth',      price: 2999, perHire: 0,    roles: 5,  candidates: 500,  copilot: true,  whatsapp: true,  blurb: '5 open roles, 500 candidates, sourcing copilot with portal outreach queue, WhatsApp, API.' },
  agency:  { id: 'agency',  name: 'Agency',      price: 9999, perHire: 0,    roles: 25, candidates: 5000, copilot: true,  whatsapp: true,  blurb: '25 roles, 5,000 candidates, for staffing firms and partners hiring on behalf of many clients.' },
};
const planOf = (co) => PLANS[co.plan] || PLANS.free;
const monthKey = () => now().slice(0, 7);
function usageOf(co) {
  const p = planOf(co), hires = db.hires.filter((h) => h.companyId === co.id && h.ts.startsWith(monthKey())).length;
  return { plan: p.id, planName: p.name, limits: { roles: p.roles, candidates: p.candidates, copilot: p.copilot, whatsapp: p.whatsapp },
    used: { roles: db.roles.filter((r) => r.companyId === co.id && r.status === 'open').length, candidates: db.candidates.filter((c) => c.companyId === co.id).length },
    hiresThisMonth: hires, dueThisMonthInr: p.price + hires * p.perHire };
}

// ---------- auth ----------
function hashPw(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex') };
}
function checkPw(pw, c) {
  const h = crypto.scryptSync(pw, c.salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(c.hash, 'hex'));
}
const attempts = new Map();
function throttled(key) {
  const a = (attempts.get(key) || []).filter((t) => Date.now() - t < 15 * 60e3);
  attempts.set(key, a);
  return a.length >= 8;
}
const fail = (key) => attempts.set(key, [...(attempts.get(key) || []), Date.now()]);
function cookies(req) {
  const o = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return o;
}
function sessionCompany(req) {
  // API key (for a browser agent or other automation acting for the company)
  const bearer = /^Bearer (wh_[a-f0-9]{40})$/.exec(req.headers.authorization || '');
  if (bearer) return db.companies.find((c) => c.apiKey && crypto.timingSafeEqual(Buffer.from(c.apiKey), Buffer.from(bearer[1])) ) || null;
  const t = cookies(req).wh_sess;
  if (!t) return null;
  const s = db.sessions.find((x) => x.token === t && Date.now() - x.ts < 14 * 864e5);
  return s ? db.companies.find((c) => c.id === s.companyId) : null;
}

// Public employer name. A role can hide the real employer with form.publicName (e.g. 'a Hyderabad fintech building trading apps').
const pubName = (r, co) => (r && r.form && r.form.publicName) || (r && r.form && r.form.onBehalfOf) || (co && co.name) || '';

// ---------- scoring ----------
const norm = (s) => String(s || '').toLowerCase();
function splitList(v) {
  return Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean)
    : String(v || '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
}
function hasTerm(text, term) {
  const t = norm(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9+#])${t}($|[^a-z0-9+#])`).test(text);
}
function yearsIn(text) {
  let m, best = 0;
  const re = /(\d{1,2})\s*\+?\s*(?:years|yrs|yr)/g;
  while ((m = re.exec(text))) best = Math.max(best, +m[1]);
  return best;
}
const hardReqs = (f) => String(f.hardRequirements || '').split(/\r?\n/).map((l) => l.split('|').map((x) => x.trim()).filter(Boolean)).filter((a) => a.length);
// "NISM-Series-VIII", "NISM Series 8" and "nism viii" all read as "nism 8".
const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };
const flatTerm = (s) => norm(s).replace(/[-_/]+/g, ' ').replace(/\s+/g, ' ').replace(/\bnism series /g, 'nism ')
  .replace(/\bnism (xii|xi|ix|x|viii|vii|vi|iv|v|iii|ii|i)\b/g, (_, r) => 'nism ' + ROMAN[r]);
// Knowledge rubric: one line per knowledge question (same order as the questions). A line lists the ideas a
// good answer contains, separated by ";", with alternative wordings separated by "|". An answer passes when it
// covers at least half of the ideas. An empty line leaves that question ungraded (e.g. "share your portfolio").
// Example for "Explain an SL-M order": "stop loss|stop-loss; trigger|trigger price; market order|at market"
const knowledgeQs = (r) => String(r.form.screeningQuestion || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 10);
const rubricLines = (f) => String(f.screeningRubric || '').split(/\r?\n/).map((l) => l.trim());
function gradeKnowledge(role, c) {
  const lines = rubricLines(role.form), qs = knowledgeQs(role);
  const answers = Array.isArray(c.screening) ? c.screening : [];
  let graded = 0, passed = 0;
  const per = [];
  qs.forEach((q, i) => {
    const groups = (lines[i] || '').split(';').map((g) => g.split('|').map((x) => x.trim()).filter(Boolean)).filter((g) => g.length);
    if (!groups.length) return;
    graded++;
    const a = answers.find((x) => x.q === q) || answers[i];
    const at = flatTerm(a ? a.a : '');
    const hit = groups.filter((g) => g.some((alt) => hasTerm(at, flatTerm(alt)))).length;
    const ok = !!a && hit >= Math.ceil(groups.length / 2);
    if (ok) passed++;
    per.push({ q, hit, of: groups.length, ok });
  });
  return { graded, passed, answered: answers.length > 0, per };
}
// Scoring: each role weighs the same seven parts differently (form.scoreWeights), out of 100.
// A part only counts when the role defines it: no rubric means knowledge is left out and the other parts
// share its weight, so a simple role still scores fairly. 100 means strong on every part that applies.
//   must       must-have skills (a term found only in the resume counts 0.7, the profile/application counts 1)
//   knowledge  graded knowledge answers (rubric); not answered yet counts 0.4
//   domain     preferred employers and certificates: none 0, one 0.6, two or more 1
//   experience years against the role's minimum
//   nice       nice-to-haves: full marks at 40% of the list
//   location   in one of the role's locations (or remote when the role is remote)
//   resume     a resume file, link or text is on file
// Deal-breakers take 40 off, missing hard requirements cap the score at 30, and the recruiter's verdict
// (fit +10, not a fit -40) applies last.
const DEFAULT_WEIGHTS = { must: 25, knowledge: 30, domain: 15, experience: 10, nice: 10, location: 5, resume: 5 };
function weightsOf(f) {
  const w = { ...DEFAULT_WEIGHTS };
  for (const part of String(f.scoreWeights || '').split(/[,;\n]/)) {
    const m = part.trim().toLowerCase().match(/^([a-z]+)\s*[:=]?\s*(\d+(?:\.\d+)?)$/);
    if (m && m[1] in w) w[m[1]] = Math.max(0, +m[2]);
  }
  return w;
}
function scoreCandidate(role, c) {
  const f = role.form;
  // Deal-breakers are checked on the profile and application only (a CV may mention a past freelance stint).
  const profile = norm([c.title, c.headline, c.skills.join(' '), c.text, c.location].join(' \n '));
  const cv = norm(String(c.resumeText || '').slice(0, 20000));
  const text = profile + ' \n ' + cv;
  const W = weightsOf(f), parts = {}, reasons = [];

  const must = splitList(f.mustHave), nice = splitList(f.niceToHave);
  const hitMust = must.filter((s) => hasTerm(text, s)), hitNice = nice.filter((s) => hasTerm(text, s));
  if (must.length) parts.must = must.reduce((a, s) => a + (hasTerm(profile, s) ? 1 : hasTerm(cv, s) ? 0.7 : 0), 0) / must.length;
  reasons.push(`must-have ${hitMust.length}/${must.length}`, `nice-to-have ${hitNice.length}/${nice.length}`);
  if (nice.length) parts.nice = Math.min(1, hitNice.length / Math.max(1, Math.ceil(nice.length * 0.4)));

  const need = +f.minYears || 0, yrs = c.years || yearsIn(text);
  if (need) { parts.experience = Math.min(yrs / need, 1); reasons.push(`experience ${yrs}y of ${need}y`); }
  // Foundation roles: a profile far above the band (e.g. heads of department) tends to expect a far higher salary.
  const cap = +f.maxYears || 0;
  if (cap && yrs > cap) { parts.experience = yrs > cap + 3 ? 0 : 0.4; reasons.push(`more senior than the role (${yrs}y, role is up to ${cap}y)`); }

  const locs = splitList(f.locations);
  if (locs.length) {
    const ok = locs.some((l) => hasTerm(text, l)) || /remote/.test(norm(f.workMode)) && /remote/.test(text);
    parts.location = ok ? 1 : 0; reasons.push(ok ? 'location match' : 'location mismatch');
  }

  const pref = splitList(f.preferredCompanies), prefHit = pref.filter((s) => hasTerm(flatTerm(text), flatTerm(s)));
  if (pref.length) parts.domain = prefHit.length >= 2 ? 1 : prefHit.length ? 0.6 : 0;
  if (prefHit.length) reasons.push('preferred company: ' + prefHit.slice(0, 3).join(', '));

  const kg = gradeKnowledge(role, c);
  if (kg.graded) {
    if (kg.answered) { parts.knowledge = kg.passed / kg.graded; reasons.push(`knowledge answers ${kg.passed}/${kg.graded}`); }
    else { parts.knowledge = 0.4; reasons.push('knowledge questions not answered yet'); }
  }
  const kMin = Math.min(+f.knowledgeMin || 0, 100);

  parts.resume = c.resume || c.resumeUrl || cv.length > 200 ? 1 : 0;

  const applies = Object.keys(parts).filter((k) => W[k] > 0);
  const total = applies.reduce((a, k) => a + W[k], 0) || 1;
  let score = applies.reduce((a, k) => a + W[k] * parts[k], 0) / total * 100;
  reasons.push('score parts: ' + applies.map((k) => `${k} ${Math.round(W[k] * parts[k] / total * 100)}/${Math.round(W[k] / total * 100)}`).join(', '));

  const exHit = splitList(f.excludeTerms).filter((s) => hasTerm(profile, s));
  if (exHit.length) { score -= 40; reasons.push('deal-breaker: ' + exHit.join(', ')); }
  // Hard requirements: one per line, alternatives separated by "|". Missing any line caps the score at 30.
  const hard = hardReqs(f);
  if (hard.length) {
    const ht = flatTerm(text);
    const missing = hard.filter((alts) => !alts.some((a) => hasTerm(ht, flatTerm(a))));
    if (missing.length) { score = Math.min(score, 30); reasons.push('missing requirement: ' + missing.map((a) => a[0]).join('; ')); }
    else reasons.push('meets hard requirements');
  }
  if (kMin && kg.graded && kg.answered && kg.passed / kg.graded * 100 < kMin) { score = Math.min(score, 30); reasons.push(`knowledge below the bar (${kg.passed}/${kg.graded}, need ${kMin}%)`); }
  if (c.verdict === 'fit') { score += 10; reasons.push('verified fit'); }
  if (c.verdict === 'not-fit') { score -= 40; reasons.push('verified not a fit'); }
  return { score: Math.round(Math.max(0, Math.min(score, 100))), reasons: reasons.join('; '), matched: hitMust };
}

// ---------- journey ----------
const DEFAULT_JOURNEY = [
  { id: 'applied', name: 'Applied', type: 'start', message: { channels: ['email', 'whatsapp'], template: 'Hi {{name}}, thanks for your interest in {{role}} at {{company}}. We will review your profile and get back to you shortly.' } },
  { id: 'screen', name: 'Shortlisted', type: 'stage', autoAdvanceMin: 70, message: { channels: ['email', 'whatsapp'], template: 'Hi {{name}}, your profile for {{role}} at {{company}} looks like a strong match. A recruiter will contact you soon.' } },
  { id: 'assignment', name: 'Assignment', type: 'assignment', message: { channels: ['email', 'whatsapp'], template: 'Hi {{name}}, the next step for {{role}} at {{company}} is a short assignment. Please complete it here: {{link}}' } },
  { id: 'interview', name: 'Interview', type: 'stage', message: { channels: ['email', 'whatsapp'], template: 'Hi {{name}}, we would like to interview you for {{role}} at {{company}}. We will share timings shortly.' } },
  { id: 'offer', name: 'Offer', type: 'stage', message: { channels: ['email'], template: 'Hi {{name}}, we are pleased to move ahead with an offer for {{role}} at {{company}}. Details to follow.' } },
  { id: 'hired', name: 'Hired', type: 'end' },
  { id: 'rejected', name: 'Not moving forward', type: 'end', message: { channels: ['email'], template: 'Hi {{name}}, thank you for your time. We will not be moving ahead with {{role}} at {{company}} this time.' } },
];
function buildAssignment(role) {
  const f = role.form;
  const given = String(f.assignmentQuestions || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean); // lines only: questions contain commas
  const qs = given.length ? given : [
    `Describe a recent project where you used ${splitList(f.mustHave).slice(0, 3).join(', ') || 'your core skills'}. What was your role and the outcome?`,
    `How would you approach the first 30 days as ${role.title}?`,
  ];
  return qs.map((q, i) => ({ id: 'q' + (i + 1), q }));
}
const fill = (t, v) => String(t || '').replace(/{{(\w+)}}/g, (_, k) => v[k] ?? '');

async function moveCandidate(company, role, c, stageId, by) {
  const st = role.journey.find((s) => s.id === stageId);
  if (!st) throw new Error('unknown stage');
  c.stageId = stageId;
  c.history.push({ ts: now(), event: `Moved to ${st.name}`, by });
  if (/^(joined|hired)$/i.test(st.name) && !c.hireLogged) { c.hireLogged = true; db.hires.push({ companyId: company.id, roleId: role.id, candidateId: c.id, name: c.name, ts: now() }); }
  if (st.type === 'assignment' && !c.assignment) {
    c.assignment = { questions: buildAssignment(role), answers: null, sentAt: now(), dueDays: +role.form.assignmentDueDays || 5 };
  }
  if (st.message && c.consent !== false && c.outreachOk) {
    await notify(company, role, c, st, st.message);
  }
  save();
}
async function notify(company, role, c, st, msg) {
  const vars = { name: (c.name || '').split(' ')[0] || 'there', role: role.title, company: pubName(role, company), link: `${BASE}/c/${c.token}`, stage: st.name };
  const body = fill(msg.template, vars);
  for (const ch of msg.channels || []) {
    const to = ch === 'email' ? c.email : c.phone;
    if (!to) continue;
    await sendMessage(company, c, ch, to, `${role.title} at ${pubName(role, company)}: ${st.name}`, body);
  }
}

// ---------- WhatsApp alerts to the Whhoohh hiring desk ----------
// Every applicant action (new application, question, assignment, resume, withdrawal) is pushed to the hiring
// desk's own WhatsApp through Meta's WhatsApp Cloud API: HIRING_WA_TOKEN, HIRING_WA_PHONE_ID (the sending number),
// HIRING_WA_ALERT_TO (where alerts go). Outside Meta's 24-hour window free text is refused; then the approved
// template HIRING_WA_ALERT_TEMPLATE (one body variable) is used. An alert problem never fails the request.
// The hiring desk number is private: it only receives alerts and is never shown or sent to applicants.
const WA = { token: process.env.HIRING_WA_TOKEN, phoneId: process.env.HIRING_WA_PHONE_ID, to: String(process.env.HIRING_WA_ALERT_TO || '').replace(/\D/g, ''), tpl: process.env.HIRING_WA_ALERT_TEMPLATE, lang: process.env.HIRING_WA_TEMPLATE_LANG || 'en' };
async function waPost(payload, to = WA.to) {
  const r = await fetch(`${process.env.WA_TEST_BASE || 'https://graph.facebook.com'}/v21.0/${encodeURIComponent(WA.phoneId)}/messages`, { method: 'POST', headers: { Authorization: 'Bearer ' + WA.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, ...payload }) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, code: j.error && j.error.code, msg: j.error && (j.error.error_data?.details || j.error.message) };
}
function alertOwner(text) {
  const rec = { ts: now(), text: String(text).slice(0, 1500), status: 'off' };
  db.alerts.push(rec); if (db.alerts.length > 300) db.alerts.splice(0, db.alerts.length - 300);
  if (!WA.token || !WA.phoneId || !WA.to) return; // not configured: kept in /admin only
  (async () => {
    try {
      let r = await waPost({ type: 'text', text: { body: rec.text, preview_url: false } });
      if (!r.ok && WA.tpl) { // e.g. 131047: outside the 24-hour window
        const one = rec.text.replace(/\s*\n+\s*/g, ' · ').replace(/ {4,}/g, ' ').slice(0, 1000);
        r = await waPost({ type: 'template', template: { name: WA.tpl, language: { code: WA.lang }, components: [{ type: 'body', parameters: [{ type: 'text', text: one }] }] } });
        rec.via = 'template';
      }
      rec.status = r.ok ? 'sent' : 'failed'; if (!r.ok) rec.error = `${r.code || ''} ${r.msg || ''}`.trim().slice(0, 200);
    } catch (e) { rec.status = 'failed'; rec.error = e.message; }
    save();
  })();
}
function alertNewApplicant(co, r, c) {
  const intro = c.outreachOk && c.score >= 40 && waNumber(c.phone) ? introMessage(r, c, co) : '';
  alertOwner([`🆕 New applicant: ${c.name}`, `${r.title} · ${co.name}`, `Score ${c.score}${c.location ? ' · ' + c.location : ''}${c.notice ? ' · notice ' + c.notice : ''}${c.title ? ' · ' + c.title : ''}`,
    intro ? `Send the intro (opens your WhatsApp with it filled in): https://wa.me/${waNumber(c.phone)}?text=${encodeURIComponent(intro)}` : (c.score < 40 ? 'Below 40: no intro suggested.' : 'No valid WhatsApp number.'),
    `Review: ${BASE}/#role=${r.id}`].join('\n'));
}
// Questions for the guided conversation, in the role's words. Kept short and specific: examples beat adjectives.
function talkQuestions(r, co) {
  const company = pubName(r, co) || 'the company';
  return [
    { q: `What is the piece of work you are proudest of, at a job, an internship or in college? What exactly did you do yourself, and what changed because of it?`, required: true },
    { q: `Tell us about a time you pushed harder than anyone expected: a tough deadline, long hours, or learning something new fast. What kept you going?`, required: true },
    { q: `Tell us about a time you led, with or without a title. What did you decide, and how did the people around you respond?`, required: true },
    { q: `Describe a time you put the team's result ahead of your own credit, or stepped in when something went wrong for a teammate. What did you do, and what was the outcome?`, required: true },
    { q: `If you join ${company} as ${/^[aeiou]/i.test(r.title) ? 'an' : 'a'} ${r.title}, what would you want to have achieved in your first 90 days, and why are you the right person to do it?`, required: true },
    { q: 'Anything else you want us to know that a resume cannot show?', required: false },
  ];
}
// The role's knowledge questions (one per line). Asked on the apply page, and on the candidate's own page
// for people who came in another way (LinkedIn Easy Apply, sourcing) and have not answered them yet.
// Invitation to the hiring-team conversation, by score. Never reveals scoring keywords.
function talkInvite(r, c, co) {
  const first = firstNameOf(c) || 'there', company = pubName(r, co), link = `${BASE}/c/${c.token}`;
  const sign = '\n\nThanks,\nRavi\nWhhoohh Hiring';
  if (c.score >= 40) return {
    subject: `${r.title}: your next step`,
    body: `Hi ${first},\n\nThanks for applying for the ${r.title} role${company ? ' at ' + company : ''}. We've read your application and would like to know you beyond your resume.\n\nPlease take about 10 minutes to answer a few questions on your application page: the work you're proudest of, a time you pushed harder than expected, a time you led, a time you put the team first, and what you'd achieve in your first 90 days. Real examples help most.\n\n${link}\n\nOn the same page you can ask us anything about the role and read answers to other applicants' questions. If you prefer, just reply to this email.${sign}`,
  };
  const yrs = +r.form.minYears > 0 ? `${r.form.minYears}+ years of hands-on experience in this kind of role` : 'more hands-on experience in this kind of role than your application shows';
  return {
    subject: `Your application for ${r.title}`,
    body: `Hi ${first},\n\nThank you for applying for the ${r.title} role${company ? ' at ' + company : ''}. We read every application ourselves.\n\nTo be honest with you: this role needs ${yrs}, so we can't move your application forward for it right now. We'd still like to know you. On your application page you can tell us about your best work, from a job, college, an internship or your own projects, and what you're aiming for. It takes about 10 minutes, we read every answer, and we'll reach out when a role that fits you opens up.\n\n${link}\n\nYou can also ask us anything there, or just reply to this email.${sign}`,
  };
}
const roleFaq = (rid) => db.questions.filter((q) => q.roleId === rid && q.status === 'answered' && q.public).sort((a, b) => new Date(b.answeredAt) - new Date(a.answeredAt)).slice(0, 50).map((q) => ({ q: q.q, a: q.a, answeredAt: q.answeredAt }));

// ---------- Zoho Mail (HTTPS API; Render's free tier blocks SMTP ports) ----------
// Connected once per company from Settings with a Zoho "Self Client": client id, secret and a one-time grant code
// (scopes ZohoMail.messages.CREATE,ZohoMail.accounts.READ). We keep the refresh token and the mail account id.
const ZOHO_DCS = ['in', 'com', 'eu', 'com.au', 'jp', 'ca', 'sa', 'uk', 'com.cn'];
const zohoUrl = (sub, dc, path) => (process.env.ZOHO_TEST_BASE ? process.env.ZOHO_TEST_BASE + '/' + sub : `https://${sub}.zoho.${dc}`) + path; // test override only
const zohoCache = new Map(); // companyId -> { token, exp }
async function zohoTokenRequest(dc, params) {
  const r = await fetch(zohoUrl('accounts', dc, '/oauth/v2/token'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error || !j.access_token) throw new Error('Zoho sign-in failed: ' + (j.error || r.status));
  return j;
}
async function zohoAccess(co) {
  const s = co.settings, hit = zohoCache.get(co.id);
  if (hit && hit.exp > Date.now() + 60e3) return hit.token;
  const j = await zohoTokenRequest(s.zohoDc, { grant_type: 'refresh_token', client_id: s.zohoClientId, client_secret: s.zohoSecretKey, refresh_token: s.zohoRefreshToken });
  zohoCache.set(co.id, { token: j.access_token, exp: Date.now() + (+j.expires_in || 3600) * 1000 });
  return j.access_token;
}
const zohoReady = (s) => !!(s.zohoRefreshToken && s.zohoAccountId && s.zohoFrom);
async function zohoSend(co, to, subject, body) {
  const s = co.settings;
  const r = await fetch(zohoUrl('mail', s.zohoDc, `/api/accounts/${encodeURIComponent(s.zohoAccountId)}/messages`), {
    method: 'POST', headers: { Authorization: 'Zoho-oauthtoken ' + (await zohoAccess(co)), 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromAddress: s.zohoFrom, toAddress: to, subject, content: body, mailFormat: 'plaintext' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j.status && j.status.code !== 200)) throw new Error('Zoho Mail: ' + ((j.data && j.data.moreInfo) || (j.status && j.status.description) || r.status));
}

// ---------- messaging (dry-run until provider keys are set in Settings) ----------
async function sendMessage(company, c, channel, to, subject, body) {
  const m = { id: id('m_'), companyId: company.id, candidateId: c.id, channel, to, subject, body, ts: now(), status: 'dry-run', note: '' };
  const s = company.settings || {};
  try {
    if (channel === 'whatsapp' && !planOf(company).whatsapp) { m.status = 'skipped'; m.note = 'WhatsApp needs a paid plan'; }
    else
    if (channel === 'email' && zohoReady(s)) {
      await zohoSend(company, to, subject, body); m.status = 'sent'; m.note = 'via Zoho Mail as ' + s.zohoFrom;
    } else if (channel === 'email' && s.resendKey && s.fromEmail) {
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + s.resendKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: s.fromEmail, to: [to], subject, text: body }) });
      m.status = r.ok ? 'sent' : 'failed'; if (!r.ok) m.note = (await r.text()).slice(0, 200);
    } else if (channel === 'whatsapp' && s.waToken && s.waPhoneId) {
      const r = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(s.waPhoneId)}/messages`, { method: 'POST', headers: { Authorization: 'Bearer ' + s.waToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: waNumber(to), type: 'text', text: { body } }) });
      m.status = r.ok ? 'sent' : 'failed'; if (!r.ok) m.note = (await r.text()).slice(0, 200);
    } else m.note = 'No provider configured: stored in outbox only';
  } catch (e) { m.status = 'failed'; m.note = e.message; }
  db.messages.push(m);
  c.history.push({ ts: now(), event: `${channel} ${m.status}` });
}

// ---------- sourcing agents ----------
// Connectors only use sources the company is entitled to use: public APIs, or partner/ATS/portal
// feeds the company has credentials for. No scraping of portals that forbid it.
const connectors = {
  async github(role, cfg, page) {
    const skills = splitList(role.form.mustHave).slice(0, 2).join(' ');
    const loc = splitList(role.form.locations)[0] || '';
    const q = encodeURIComponent(`${skills} ${loc ? 'location:' + loc : ''} type:user`.trim());
    const h = { 'User-Agent': 'whhoohh-hiring', Accept: 'application/vnd.github+json' };
    if (cfg.token) h.Authorization = 'Bearer ' + cfg.token;
    const r = await fetch(`https://api.github.com/search/users?q=${q}&per_page=10&page=${page}`, { headers: h });
    if (!r.ok) throw new Error('github ' + r.status);
    const out = [];
    for (const u of (await r.json()).items || []) {
      const p = await (await fetch(u.url, { headers: h })).json();
      out.push({ name: p.name || p.login, email: p.email || '', headline: p.bio || '', location: p.location || '', text: [p.bio, p.company, p.blog].filter(Boolean).join(' '), profileUrl: p.html_url, externalId: 'gh:' + p.login });
    }
    return out;
  },
  // Generic JSON feed: a partner, ATS or portal API the company has access to.
  // GET {url}?page=N -> array (or {candidates:[]}) of {name,email,phone,title,headline,skills,location,years,text,profileUrl,id}
  async feed(role, cfg, page) {
    if (!/^https:\/\//.test(cfg.url || '')) throw new Error('feed url must be https');
    const u = new URL(cfg.url); u.searchParams.set('page', page); u.searchParams.set('q', role.title);
    const r = await fetch(u, { headers: cfg.bearer ? { Authorization: 'Bearer ' + cfg.bearer } : {} });
    if (!r.ok) throw new Error('feed ' + r.status);
    const j = await r.json();
    return (Array.isArray(j) ? j : j.candidates || []).map((x) => ({ ...x, skills: splitList(x.skills), externalId: cfg.name + ':' + (x.id || x.email || x.profileUrl) }));
  },
};
function addCandidate(role, raw, source, extra = {}) {
  const email = norm(raw.email).trim();
  const ext = raw.externalId || '';
  const dup = db.candidates.find((c) => c.roleId === role.id && ((email && c.email === email) || (ext && c.externalId === ext)));
  if (dup) return null;
  const owner = db.companies.find((x) => x.id === role.companyId);
  if (owner && db.candidates.filter((c) => c.companyId === owner.id).length >= planOf(owner).candidates) return null; // plan limit
  const c = {
    id: id('c_'), token: crypto.randomBytes(16).toString('hex'), companyId: role.companyId, roleId: role.id,
    name: String(raw.name || 'Unknown').slice(0, 120), email, phone: normPhone(raw.phone),
    notice: String(raw.notice || '').slice(0, 40), title: raw.title || '', headline: raw.headline || '', location: raw.location || '', years: +raw.years || 0,
    evidence: (Array.isArray(raw.evidence) ? raw.evidence : []).slice(0, 10).map((e) => ({ label: String(e.label || 'link').slice(0, 80), url: /^https?:\/\//.test(e.url || '') ? String(e.url).slice(0, 500) : '' })),
    verdict: ['fit', 'maybe', 'not-fit'].includes(raw.verdict) ? raw.verdict : '', verdictNote: String(raw.verdictNote || '').slice(0, 300),
    skills: splitList(raw.skills), text: String(raw.text || '').slice(0, 20000), profileUrl: raw.profileUrl || '', externalId: ext,
    source, stageId: role.journey[0].id, createdAt: now(), history: [{ ts: now(), event: 'Added from ' + source }],
    outreachOk: extra.outreachOk ?? false, assignment: null, notes: [], ...extra,
  };
  c.draft = draftOutreach(role, c);
  Object.assign(c, (({ score, reasons, matched }) => ({ score, reasons, matched }))(scoreCandidate(role, c)));
  db.candidates.push(c);
  return c;
}
// Maps a LinkedIn applicant (export row with LinkedIn's column names, or a browser-agent object) to candidate fields.
function linkedinApplicant(x) {
  const g = (...ks) => { for (const k of ks) { const v = Object.entries(x).find(([h]) => norm(h).replace(/[^a-z]/g, '') === k); if (v && String(v[1]).trim()) return String(v[1]).trim(); } return ''; };
  const name = g('name', 'fullname', 'applicantname', 'candidatename') || [g('firstname'), g('lastname')].filter(Boolean).join(' ');
  const profileUrl = g('profileurl', 'linkedinprofile', 'linkedinurl', 'profile', 'publicprofileurl');
  const answers = x.screening || g('screeningquestions', 'screeninganswers', 'questions');
  const text = [g('text', 'about', 'summary', 'resume', 'resumetext', 'coverletter'), answers ? 'Screening answers: ' + (typeof answers === 'string' ? answers : JSON.stringify(answers)) : ''].filter(Boolean).join('\n\n');
  const evidence = [profileUrl && { label: 'LinkedIn profile', url: profileUrl }, g('resumeurl', 'resumelink', 'portfolio', 'portfoliourl', 'website') && { label: 'Resume / portfolio', url: g('resumeurl', 'resumelink', 'portfolio', 'portfoliourl', 'website') }].filter(Boolean);
  return {
    name: name || 'Unknown', email: g('email', 'emailaddress'), phone: g('phone', 'phonenumber', 'mobile', 'mobilenumber'),
    title: g('title', 'currenttitle', 'currentposition', 'position', 'jobtitle'), headline: g('headline'), location: g('location', 'city'),
    years: parseFloat(g('years', 'yearsofexperience', 'experience', 'totalexperience')) || 0, skills: g('skills', 'topskills'),
    notice: g('notice', 'noticeperiod'), text, profileUrl, evidence, externalId: profileUrl ? 'li:' + profileUrl.replace(/[?#].*$/, '').replace(/\/$/, '') : '',
  };
}
// Personal outreach draft for a sourced profile. Only uses facts present in the profile.
function draftOutreach(role, c) {
  const co = db.companies.find((x) => x.id === role.companyId);
  const first = (c.name || '').split(' ')[0] || 'there';
  const hit = (scoreCandidate(role, c).matched || []).slice(0, 3);
  const why = hit.length ? `Your background in ${hit.join(', ')} stood out.` : 'Your profile caught my eye.';
  const on = role.form.publicName ? role.form.publicName : role.form.onBehalfOf && norm(role.form.onBehalfOf) !== norm(co.name) ? `${co.name}, for ${role.form.onBehalfOf}` : co.name;
  return `Hi ${first}, I'm hiring a ${role.title} at ${on}${role.form.locations ? ' (' + splitList(role.form.locations)[0] + ')' : ''}. ${why} Would you be open to a quick chat? If not interested, just say so and I won't follow up.`.slice(0, 600);
}
// ---------- LinkedIn connection tracker ----------
// Invites and greetings are sent by a person (or by Claude in their signed-in browser, after they approve the
// day's batch). Hirewith never logs in to LinkedIn. It keeps the state per candidate, drafts the greeting and
// enforces the limits: LinkedIn restricts accounts that invite or message too much.
const LI_STATES = ['none', 'invited', 'accepted', 'greeted', 'replied', 'declined', 'withdrawn'];
const LI_DEFAULTS = { invitesDay: 15, invitesWeek: 80, greetDay: 20, withdrawAfterDays: 21 };
const LI_MAX = { invitesDay: 25, invitesWeek: 100, greetDay: 40, withdrawAfterDays: 60 };
const liUrl = (c) => (/^https:\/\/([a-z]{2,3}\.)?(www\.)?linkedin\.com\/in\/[^/?#\s]+/i.exec(c.profileUrl || '') || [''])[0];
const liOf = (c) => c.li || { state: 'none' };
function liLimits(co) {
  const s = (co.settings && co.settings.li) || {};
  return Object.fromEntries(Object.keys(LI_DEFAULTS).map((k) => [k, Math.max(1, Math.min(+s[k] || LI_DEFAULTS[k], LI_MAX[k]))]).concat([['paused', !!s.paused]]));
}
const IST = 5.5 * 3600e3;
const istDay = (t) => new Date(new Date(t).getTime() + IST).toISOString().slice(0, 10);
// Sending window: weekdays 09:30-19:30 India time, like a person at work.
function liWindow(t = Date.now()) {
  if (process.env.LI_TEST_WINDOW) return process.env.LI_TEST_WINDOW === 'open'; // tests only
  const d = new Date(t + IST), mins = d.getUTCHours() * 60 + d.getUTCMinutes(), wd = d.getUTCDay();
  return wd >= 1 && wd <= 5 && mins >= 570 && mins <= 1170;
}
function liUsage(co) {
  const today = istDay(Date.now()), weekAgo = Date.now() - 7 * 864e5, cs = db.candidates.filter((c) => c.companyId === co.id && c.li);
  return {
    invitesToday: cs.filter((c) => c.li.invitedAt && istDay(c.li.invitedAt) === today).length,
    invitesWeek: cs.filter((c) => c.li.invitedAt && new Date(c.li.invitedAt).getTime() > weekAgo).length,
    greetToday: cs.filter((c) => c.li.greetedAt && istDay(c.li.greetedAt) === today).length,
  };
}
function liGreeting(r, c, co) {
  const first = firstNameOf(c) || 'there', company = pubName(r, co);
  const hit = (scoreCandidate(r, c).matched || []).slice(0, 2);
  const why = hit.length ? `Your work in ${hit.join(' and ')} is close to what we need.` : 'Your background looks close to what we need.';
  const loc = splitList(r.form.locations)[0];
  return `Hi ${first}, thanks for connecting! I'm hiring ${/^[aeiou]/i.test(r.title) ? 'an' : 'a'} ${r.title}${company ? ' at ' + company : ''}${loc ? ' (' + loc + ')' : ''}. ${why} Would you be open to a short chat this week? If it's not for you, just say so and I won't follow up.`.slice(0, 700);
}
function liPlan(co) {
  const L = liLimits(co), U = liUsage(co), open = liWindow();
  const roles = new Map(db.roles.filter((r) => r.companyId === co.id).map((r) => [r.id, r]));
  const mineC = db.candidates.filter((c) => c.companyId === co.id && roles.has(c.roleId) && roles.get(c.roleId).status === 'open');
  const ended = (c) => { const st = roles.get(c.roleId).journey.find((s) => s.id === c.stageId); return st && st.type === 'end'; };
  const room = Math.max(0, Math.min(L.invitesDay - U.invitesToday, L.invitesWeek - U.invitesWeek));
  const brief = (c) => ({ id: c.id, name: c.name, headline: c.headline || c.title || '', score: c.score, role: roles.get(c.roleId).title, roleId: c.roleId, profileUrl: liUrl(c), li: liOf(c) });
  const invite = mineC.filter((c) => liUrl(c) && liOf(c).state === 'none' && c.verdict !== 'not-fit' && !ended(c) && c.score >= 40).sort((a, b) => b.score - a.score);
  const greet = mineC.filter((c) => liOf(c).state === 'accepted').sort((a, b) => new Date(a.li.acceptedAt) - new Date(b.li.acceptedAt));
  const pending = mineC.filter((c) => liOf(c).state === 'invited');
  const stale = pending.filter((c) => Date.now() - new Date(c.li.invitedAt).getTime() > L.withdrawAfterDays * 864e5);
  const counts = Object.fromEntries(LI_STATES.map((s) => [s, mineC.filter((c) => liUrl(c) && liOf(c).state === s).length]));
  return {
    limits: L, usage: U, window: open, paused: L.paused, counts,
    room: { invites: L.paused ? 0 : room, greetings: L.paused ? 0 : Math.max(0, L.greetDay - U.greetToday) },
    toInvite: invite.slice(0, L.paused ? 0 : room).map(brief),
    toGreet: greet.slice(0, L.paused ? 0 : Math.max(0, L.greetDay - U.greetToday)).map((c) => ({ ...brief(c), greeting: c.li.greeting || liGreeting(roles.get(c.roleId), c, co) })),
    pending: pending.map(brief), toWithdraw: stale.map(brief), waitingInvite: invite.length,
  };
}
// One state change. Sending events (invited, greeted) are checked against the window and the limits.
function liEvent(co, r, c, ev, b = {}) {
  const L = liLimits(co), U = liUsage(co), cur = liOf(c).state, t = now();
  const ok = { invited: ['none', 'withdrawn'], accepted: ['invited', 'none'], greeted: ['accepted'], replied: ['greeted', 'accepted', 'invited'], declined: LI_STATES, withdrawn: ['invited'], reset: LI_STATES };
  if (!ok[ev]) return [400, 'unknown event'];
  if (!ok[ev].includes(cur)) return [409, `cannot mark ${ev} when the LinkedIn state is ${cur}`];
  if (ev === 'invited' && !liUrl(c)) return [400, 'no LinkedIn profile URL on this candidate'];
  // `already: true` records something that has already happened on LinkedIn (sent by hand or by the agent),
  // so the window and limits cannot undo it; it still counts towards today's usage.
  if ((ev === 'invited' || ev === 'greeted') && !b.already) {
    if (L.paused) return [423, 'LinkedIn sending is paused for this company'];
    if (!liWindow()) return [425, 'Outside the sending window (weekdays 09:30-19:30 India time)'];
    if (ev === 'invited' && U.invitesToday >= L.invitesDay) return [429, `Daily invite limit (${L.invitesDay}) reached. Stop for today.`];
    if (ev === 'invited' && U.invitesWeek >= L.invitesWeek) return [429, `Weekly invite limit (${L.invitesWeek}) reached. Stop until older invites age out.`];
    if (ev === 'greeted' && U.greetToday >= L.greetDay) return [429, `Daily greeting limit (${L.greetDay}) reached. Stop for today.`];
  }
  const li = c.li = { ...liOf(c) };
  if (ev === 'reset') { c.li = { state: 'none' }; c.history.push({ ts: t, event: 'LinkedIn tracking reset' }); return [200]; }
  li.state = ev; li[ev + 'At'] = t;
  if (ev === 'invited') { delete li.acceptedAt; delete li.greetedAt; delete li.withdrawnAt; }
  if (ev === 'accepted') li.greeting = liGreeting(r, c, co);
  if (ev === 'greeted') {
    const text = String(b.text || li.greeting || liGreeting(r, c, co)).slice(0, 2000);
    db.messages.push({ id: id('m_'), companyId: co.id, candidateId: c.id, channel: 'portal:linkedin', to: liUrl(c), subject: 'LinkedIn greeting', body: text, ts: t, status: 'sent', note: 'sent on LinkedIn by ' + (b.by || co.email) });
    c.outreachSent = true; c.outreachOk = true;
  }
  if (ev === 'replied' && b.text) c.notes.push({ ts: t, by: 'LinkedIn reply', text: String(b.text).slice(0, 2000) });
  c.history.push({ ts: t, event: `LinkedIn: ${ev}${b.by ? ' (' + b.by + ')' : ''}` });
  return [200];
}
// ---------- intro message: one click per applicant ----------
// Every role carries an intro template and the details to ask for. Both are filled in automatically when the
// role is created (from its must-haves, deal-breakers, location and work mode) and stay editable in Requirements.
const DEFAULT_INTRO = `Hi {{firstName}},

Thanks for applying for the {{role}} role. We've reviewed your profile and would like to move you to the next step.

{{about}}

Please reply to this message with:
{{details}}

Once we have your answers, we'll {{nextStep}}.

Thanks,
{{sender}}`;
const CERT_RX = /\b(nism|cfa|frm|cfp|cwm|cpa|acca|series[\s-]*[ivx\d]+|licen[cs]e|certif\w*)\b/i;
function suggestIntroDetails(title, f = {}) {
  const pool = [...splitList(f.mustHave), ...splitList(f.niceToHave)];
  const certs = [...new Set(pool.filter((s) => CERT_RX.test(s)).map((s) => s.replace(/\s*certifi(ed|cation)\s*$/i, '').trim()))].slice(0, 2);
  const up = (c) => c.replace(/\b(nism|cfa|frm|cfp|cwm|cpa|acca|sebi|amfi|irdai)\b/gi, (x) => x.toUpperCase());
  const lines = certs.map((c) => `Your ${up(c)} certificate number and its expiry date`);
  lines.push(`Your current employer and role${/freelanc|contract|independent/i.test(f.excludeTerms || '') ? ", and whether you're a full-time employee or work independently" : ''}`);
  lines.push('Your notice period', 'Your current and expected CTC');
  const loc = splitList(f.locations)[0];
  if (loc && /on-?site|office/i.test(f.workMode || '')) lines.push(`Confirmation that you can work from the office in ${loc}`);
  lines.push('Two time slots this week for a 20-minute call');
  return lines.join('\n');
}
// Roles created before this feature get the defaults the first time they are opened.
function ensureIntro(r) {
  let changed = false;
  if (!r.form.introDetails) { r.form.introDetails = suggestIntroDetails(r.title, r.form); changed = true; }
  if (!r.form.introTemplate) { r.form.introTemplate = DEFAULT_INTRO; changed = true; }
  return changed;
}
const firstNameOf = (c) => {
  if (c.firstName) return c.firstName;
  const w = String(c.name || '').trim().split(/\s+/).filter((x) => x.replace(/\./g, '').length > 1); // skip initials like "K"
  const f = w[0] || 'there';
  return f.charAt(0).toUpperCase() + f.slice(1).toLowerCase();
};
function introMessage(r, c, co) {
  ensureIntro(r);
  const f = r.form, company = pubName(r, co), loc = splitList(f.locations)[0] || '';
  const mode = /remote/i.test(f.workMode || '') ? ', remote' : /hybrid/i.test(f.workMode || '') ? ' (hybrid)' : /on-?site|office/i.test(f.workMode || '') ? ', working from the office' : '';
  const who = /^(a|an)\s/i.test(company) ? company.charAt(0).toLowerCase() + company.slice(1) : company;
  let about = `The role is with ${who}. It's a full-time job${loc ? ' in ' + loc : ''}${mode}.`;
  // No resume on file (LinkedIn applicants, sourced profiles): point them to the job page and ask for the resume.
  if (!(c.resume || c.resumeUrl) && c.token) about += `\n\nFirst, please read the full job description here: ${BASE}/apply/${r.slug}\nThen upload your resume on your own page (takes a minute), so we can review you properly: ${BASE}/c/${c.token}`;
  const details = String(f.introDetails || '').split('\n').map((s) => s.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean).map((s, i) => `${i + 1}. ${s}`).join('\n');
  const hasTask = r.journey.some((s) => s.type === 'assignment');
  // A confidential role never signs with the real company name.
  const sender = f.publicName ? 'The hiring team' : /hiring|talent|recruit/i.test(co.name) ? co.name : `${co.name} Hiring`;
  return fill(f.introTemplate || DEFAULT_INTRO, { firstName: firstNameOf(c), name: firstNameOf(c), role: r.title, company, location: loc, about, details, nextStep: hasTask ? 'share a short case task and confirm the call' : 'confirm the call', sender }).replace(/\n{3,}/g, '\n\n').trim().slice(0, 3000);
}
const dailyCap = (co) => +(co.settings && co.settings.dailyPortalCap) || 20;
const sentToday = (co) => db.messages.filter((m) => m.companyId === co.id && m.channel.startsWith('portal:') && m.ts.slice(0, 10) === now().slice(0, 10)).length;
// Sourcing searches, best first. What worked when filling fintech roles by hand:
// 1. Your own connections (network F) can be messaged free, so search them first, anchored on the hard requirement.
// 2. People at the preferred companies, then 2nd-degree people with the hard requirement (connection requests).
// 3. Screen each result on the current title only (the headline before the first '|'): 'Club Head' or a mutual
//    connection's title must not count as seniority.
function portalSearches(role) {
  const f = role.form, must = splitList(f.mustHave), loc = splitList(f.locations)[0] || '';
  const li = (kw, net) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(kw)}${net ? '&network=' + encodeURIComponent(JSON.stringify([net])) : ''}&origin=FACETED_SEARCH`;
  const titleKw = role.title.replace(/\(.*?\)/g, '').split(/,| - |\|/)[0].trim();
  const hard = hardReqs(f), anchors = hard.length ? hard[0] : [];
  const anchor = anchors[0] || must[0] || titleKw, skill = must[0] || titleKw;
  const pref = splitList(f.preferredCompanies).slice(0, 4);
  const out = [];
  for (const h of anchors.slice(0, 2)) out.push({ portal: 'linkedin', label: `Your connections with "${h}" (message them free)`, url: li(`"${h}"`, 'F') });
  out.push({ portal: 'linkedin', label: `Your connections: ${titleKw}`, url: li(titleKw, 'F') });
  for (const p of pref) out.push({ portal: 'linkedin', label: `People at ${p}: ${skill}`, url: li(`"${p}" ${skill}`, 'S') });
  for (const h of anchors.slice(0, 2)) out.push({ portal: 'linkedin', label: `2nd-degree with "${h}"${loc ? ' in ' + loc : ''} (send connection requests)`, url: li(`"${h}" ${skill}${loc ? ' ' + loc : ''}`, 'S') });
  out.push({ portal: 'linkedin', label: 'LinkedIn people search (broad)', url: li([titleKw, ...must.slice(0, 2)].join(' ')) });
  const any = anchors.length ? `(${anchors.map((h) => `"${h}"`).join(' OR ')})` : must.slice(0, 2).map((m) => `"${m}"`).join(' ');
  out.push({ portal: 'google', label: 'Google X-ray of LinkedIn profiles', url: `https://www.google.com/search?q=${encodeURIComponent(`site:linkedin.com/in ${any} "${skill}"${loc ? ` "${loc}"` : ''}`)}` });
  out.push({ portal: 'naukri', label: 'Naukri (recruiter login: Resdex)', url: 'https://resdex.naukri.com/' }, { portal: 'foundit', label: 'foundit (recruiter login)', url: 'https://recruiter.foundit.in/' }, { portal: 'indeed', label: 'Indeed (employer login)', url: 'https://employers.indeed.com/' });
  out.push({ portal: 'tip', label: `Screen on the current title only (headline before the first "|"); skip people based abroad${+f.maxYears ? `, and heads, VPs and directors (this role is up to ${f.maxYears} years)` : ''}. Message people already in your network before sending new requests.`, url: '' });
  return out;
}
async function runAgent(company, role, runId) {
  const run = db.runs.find((r) => r.id === runId);
  const log = (m) => { run.log.push(`${new Date().toLocaleTimeString()} ${m}`); save(); };
  const a = role.agent;
  try {
    let qualified = db.candidates.filter((c) => c.roleId === role.id && c.score >= a.minScore).length;
    log(`Start. Target ${a.target} candidates scoring >= ${a.minScore}; ${qualified} already qualify.`);
    for (let round = 1; round <= a.maxRounds && qualified < a.target; round++) {
      if (run.cancel) { log('Cancelled.'); break; }
      for (const src of role.sources.filter((s) => s.enabled)) {
        let batch = [];
        try { batch = await connectors[src.type](role, src, round); log(`Round ${round} ${src.type}${src.name ? ':' + src.name : ''}: ${batch.length} profiles`); }
        catch (e) { log(`Round ${round} ${src.type}: ${e.message}`); continue; }
        for (const raw of batch) {
          const c = addCandidate(role, raw, src.type + (src.name ? ':' + src.name : ''), { outreachOk: false, sourced: true });
          if (!c) continue;
          run.found++;
          if (c.score >= a.minScore) { qualified++; c.history.push({ ts: now(), event: `Agent: qualified (${c.score})` }); }
        }
      }
      log(`After round ${round}: ${qualified}/${a.target} qualified.`);
    }
    run.status = qualified >= a.target ? 'target reached' : run.cancel ? 'cancelled' : 'finished';
  } catch (e) { run.status = 'error'; log('Error: ' + e.message); }
  run.endedAt = now(); save();
}

// ---------- http helpers ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.pfb': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
const SEC = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self' https://nominatim.openstreetmap.org" };
function send(res, code, obj, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...SEC, ...headers });
  res.end(JSON.stringify(obj));
}
function body(req, max = 2e6) {
  return new Promise((ok, no) => {
    let b = ''; req.on('data', (d) => { b += d; if (b.length > max) { req.destroy(); no(new Error('too large')); } });
    req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(new Error('bad json')); } });
  });
}
const pubCompany = (c) => ({ id: c.id, name: c.name, email: c.email, settings: Object.fromEntries(Object.entries(c.settings || {}).map(([k, v]) => [k, /key|token|secret/i.test(k) ? (v ? '••••' + String(v).slice(-3) : '') : v])) });
// Interview calendar feed (iCalendar). Google Calendar, Outlook or Apple Calendar subscribe to the secret URL and
// show every interview scheduled in Hirewith. Interviews without a time appear as all-day 'time TBC' items.
function icsFeed(co) {
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const z = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const ymd = (d) => new Date(new Date(d).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Whhoohh//Hirewith//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc('Hirewith interviews - ' + co.name)}`, 'X-WR-TIMEZONE:Asia/Kolkata'];
  for (const c of db.candidates.filter((x) => x.companyId === co.id && (x.interviews || []).length)) {
    const r = db.roles.find((x) => x.id === c.roleId); if (!r) continue;
    for (const iv of c.interviews) {
      if (iv.status === 'cancelled') continue;
      const desc = `${r.title}. ${iv.mode === 'online' ? (iv.link ? 'Join: ' + iv.link : 'Online, link to be added') : 'In person'}${iv.interviewer ? '. Interviewer: ' + iv.interviewer : ''}${iv.notes ? '\nNotes: ' + iv.notes : ''}\nHirewith: ${BASE}/#role=${r.id}`;
      out.push('BEGIN:VEVENT', `UID:${iv.id}@hirewith.whhoohh.com`, `DTSTAMP:${z(iv.updatedAt || iv.createdAt || now())}`);
      if (iv.at) out.push(`DTSTART:${z(iv.at)}`, `DTEND:${z(new Date(iv.at).getTime() + 45 * 60e3)}`);
      else { const d = ymd(iv.createdAt || now()); out.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${d}`); }
      out.push(`SUMMARY:${esc(`${iv.at ? '' : '(time TBC) '}Interview: ${c.name} - ${r.title}${iv.status !== 'scheduled' && iv.status !== 'tbd' ? ' [' + iv.status + ']' : ''}`)}`, `DESCRIPTION:${esc(desc)}`, `LOCATION:${esc(iv.mode === 'online' ? iv.link || 'Online' : 'In person, Hyderabad')}`);
      if (iv.link) out.push(`URL:${iv.link}`);
      out.push('END:VEVENT');
    }
  }
  out.push('END:VCALENDAR');
  return out.map((l) => l.length > 74 ? l.match(/.{1,74}/g).join('\r\n ') : l).join('\r\n') + '\r\n';
}
// ---------- work calendar ----------
// The hiring team's calendar is more than interviews: portal time (LinkedIn, Naukri...), reviewing applicants,
// prep before each interview, client meetings and follow-ups. Tasks are stored; 'suggested' items are worked out
// from the live data each time (new applicants to review, interviews to prepare for, questions to answer,
// roles that need sourcing) and can be added to the calendar with one click.
const TASK_TYPES = ['portal', 'review', 'prep', 'interview-prep', 'client', 'followup', 'sourcing', 'other'];
function cleanTask(b, old = {}) {
  const at = b.at === undefined ? old.at || '' : (b.at && !isNaN(new Date(b.at)) ? new Date(b.at).toISOString() : '');
  return {
    title: String(b.title ?? old.title ?? '').trim().slice(0, 160) || 'Task',
    type: TASK_TYPES.includes(b.type) ? b.type : (old.type || 'other'),
    at, minutes: Math.min(Math.max(+(b.minutes ?? old.minutes ?? 30) || 30, 5), 600),
    roleId: b.roleId === undefined ? old.roleId || '' : String(b.roleId || ''),
    status: ['open', 'done', 'skipped'].includes(b.status) ? b.status : (old.status || 'open'),
    notes: String(b.notes ?? old.notes ?? '').slice(0, 2000), assignee: String(b.assignee ?? old.assignee ?? '').slice(0, 80),
  };
}
// istDay (IST calendar day) is defined above with the LinkedIn helpers.
const istAt = (day, hh, mm = 0) => new Date(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`).toISOString();
function calendarItems(co, from, to, roleId) {
  const roles = db.roles.filter((r) => r.companyId === co.id && (!roleId || r.id === roleId));
  const rid = new Set(roles.map((r) => r.id)), rt = Object.fromEntries(roles.map((r) => [r.id, r.title]));
  const inRange = (at) => at && new Date(at) >= from && new Date(at) < to;
  const items = [];
  for (const c of db.candidates.filter((x) => x.companyId === co.id && rid.has(x.roleId))) for (const iv of c.interviews || []) {
    if (iv.status === 'cancelled' || (iv.at && !inRange(iv.at))) continue;
    items.push({ kind: 'interview', id: iv.id, candidateId: c.id, at: iv.at || '', minutes: 45, title: `Interview: ${c.name}`, roleId: c.roleId, role: rt[c.roleId], mode: iv.mode, link: iv.link || '', status: iv.status, rating: iv.rating || null });
  }
  for (const t of db.tasks.filter((x) => x.companyId === co.id && (!roleId || x.roleId === roleId))) {
    if (t.at && !inRange(t.at)) continue;
    items.push({ kind: 'task', ...t, role: rt[t.roleId] || '' });
  }
  // suggestions for today (IST) only
  const today = istDay(Date.now()), sugg = [];
  if (new Date(istAt(today, 0)) >= from && new Date(istAt(today, 0)) < to) {
    const have = (title) => db.tasks.some((t) => t.companyId === co.id && t.title === title && t.at && istDay(t.at) === today);
    const push = (x) => { if (!have(x.title)) sugg.push({ kind: 'suggested', ...x }); };
    for (const it of items.filter((x) => x.kind === 'interview' && x.at && istDay(x.at) === today)) {
      push({ type: 'interview-prep', title: `Prep: read ${it.title.replace('Interview: ', '')}'s resume and answers`, at: new Date(new Date(it.at).getTime() - 30 * 60e3).toISOString(), minutes: 15, roleId: it.roleId, role: it.role });
    }
    for (const r of roles.filter((x) => x.status === 'open')) {
      const cs = db.candidates.filter((c) => c.roleId === r.id);
      const fresh = cs.filter((c) => !c.sourced && Date.now() - new Date(c.createdAt) < 36 * 3600e3 && (r.journey[0] || {}).id === c.stageId).length;
      if (fresh) push({ type: 'review', title: `Review ${fresh} new applicant${fresh > 1 ? 's' : ''}: ${r.title}`, at: istAt(today, 10), minutes: Math.min(15 + fresh * 3, 90), roleId: r.id, role: r.title });
      const qs = db.questions.filter((q) => q.roleId === r.id && q.status === 'open').length;
      if (qs) push({ type: 'followup', title: `Answer ${qs} applicant question${qs > 1 ? 's' : ''}: ${r.title}`, at: istAt(today, 10, 30), minutes: 15, roleId: r.id, role: r.title });
      const strong = cs.filter((c) => c.score >= 70).length;
      if (strong < 5) push({ type: 'sourcing', title: `Source more for ${r.title} (only ${strong} strong so far): LinkedIn, Naukri`, at: istAt(today, 11, 30), minutes: 45, roleId: r.id, role: r.title });
    }
    const li = (co.settings || {}).li;
    if (li && !li.paused) push({ type: 'portal', title: 'LinkedIn: send today\'s invites and greet new connections', at: istAt(today, 9, 30), minutes: 20, roleId: '', role: '' });
  }
  items.push(...sugg);
  items.sort((a, b) => (a.at ? new Date(a.at) : 9e15) - (b.at ? new Date(b.at) : 9e15));
  return items;
}
// ---------- interviews ----------
// Each candidate can have interviews: when, online or in person, the meeting link, who interviews, status, a 1-5
// rating and notes. Times are stored in UTC and shown in IST. The office address is never stored or sent here;
// in-person candidates are told it will be shared separately.
const IV_STATUS = ['scheduled', 'tbd', 'done', 'no-show', 'cancelled', 'rescheduled'];
const fmtIST = (iso) => { if (!iso) return 'time to be confirmed'; const d = new Date(new Date(iso).getTime() + 5.5 * 3600e3); const h = d.getUTCHours(), mi = String(d.getUTCMinutes()).padStart(2, '0'); return `${d.getUTCDate()} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]}, ${((h + 11) % 12) + 1}:${mi} ${h < 12 ? 'AM' : 'PM'} IST`; };
function cleanInterview(b, old = {}) {
  const at = b.at === undefined ? old.at : (b.at && !isNaN(new Date(b.at)) ? new Date(b.at).toISOString() : '');
  const link = b.link === undefined ? old.link || '' : (/^https:\/\/\S+$/.test(String(b.link || '').trim()) ? String(b.link).trim().slice(0, 300) : '');
  return {
    at, mode: (b.mode ?? old.mode) === 'in-person' ? 'in-person' : 'online', link,
    interviewer: String(b.interviewer ?? old.interviewer ?? '').slice(0, 120),
    status: IV_STATUS.includes(b.status) ? b.status : (old.status || (at ? 'scheduled' : 'tbd')),
    rating: b.rating === undefined ? old.rating ?? null : (Number.isInteger(+b.rating) && +b.rating >= 1 && +b.rating <= 5 ? +b.rating : null),
    notes: String(b.notes ?? old.notes ?? '').slice(0, 4000), label: String(b.label ?? old.label ?? '').slice(0, 120),
  };
}
// The message a candidate gets about an interview (WhatsApp or email). No office address.
function interviewMessage(r, c, iv, co) {
  const first = firstNameOf(c) || 'there';
  const when = iv.at ? fmtIST(iv.at) : 'a time we will confirm with you shortly';
  const where = iv.mode === 'online' ? (iv.link ? `online. Join here: ${iv.link}` : 'online; we will send the meeting link before the call') : 'in person at our office in Hyderabad. We will share the address and directions separately';
  return `Hi ${first}, your interview for the ${r.title} role${pubName(r, co) ? ' at ' + pubName(r, co) : ''} is on ${when}, ${where}.\n\nPlease keep your resume handy and reply here to confirm. If the time doesn't work, tell us and we'll find another slot.\n\nYour application page: ${BASE}/c/${c.token}\n\nThanks,\nWhhoohh Hiring`;
}
// A Google Calendar link that opens a prefilled event (add Google Meet there, then save to email the invite).
function gcalLink(r, c, iv) {
  if (!iv.at) return '';
  const st = new Date(iv.at), en = new Date(st.getTime() + 45 * 60e3), z = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const q = new URLSearchParams({ action: 'TEMPLATE', text: `Interview: ${c.name} - ${r.title}`, dates: `${z(st)}/${z(en)}`, details: `${r.title} interview (${iv.mode}).\nCandidate page in Hirewith: ${BASE}/#role=${r.id}\nApplication: ${BASE}/c/${c.token}`, add: c.email || '' });
  return 'https://calendar.google.com/calendar/render?' + q.toString();
}
const pubCand = (c) => { const { token, ...r } = c; return { ...r, selfLink: `${BASE}/c/${token}`, waNumber: waNumber(c.phone), liProfile: liUrl(c) }; };
const slugify = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + crypto.randomBytes(2).toString('hex');

// ---------- free distribution: Google Jobs markup + share kit ----------
function salaryLd(text) {
  const m = /(?:rs\.?|₹|inr)\s*([\d,]+)/i.exec(text || '');
  if (!m) return undefined;
  return { '@type': 'MonetaryAmount', currency: 'INR', value: { '@type': 'QuantitativeValue', value: +m[1].replace(/,/g, ''), unitText: /month/i.test(text) ? 'MONTH' : 'YEAR' } };
}
function jobLd(r) {
  const co = db.companies.find((c) => c.id === r.companyId), f = r.form;
  const city = splitList(f.locations)[0] || 'India';
  const exp = new Date(new Date(r.createdAt).getTime() + 45 * 864e5);
  return {
    '@context': 'https://schema.org', '@type': 'JobPosting', title: r.title, description: String(f.description || r.title).replace(/\n/g, '<br>'),
    datePosted: r.createdAt.slice(0, 10), validThrough: exp.toISOString(), employmentType: /contract|consult/i.test(f.description + f.salary) ? 'CONTRACTOR' : 'FULL_TIME',
    hiringOrganization: { '@type': 'Organization', name: f.publicName ? 'Confidential employer (hiring via Whhoohh Path)' : f.onBehalfOf || co.name }, directApply: true,
    jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: city, addressCountry: 'IN' } },
    baseSalary: salaryLd(f.salary), identifier: { '@type': 'PropertyValue', name: f.publicName ? 'Hirewith' : co.name, value: r.id },
  };
}
// ---------- role templates and the pre-publish job description check ----------
// Every role uses the same form. A template is a saved copy of a good role's form, so new roles start from a proven
// job description, must-haves, knowledge questions and answer rubric instead of a blank page.
const FORM_KEYS = ['description', 'mustHave', 'niceToHave', 'minYears', 'locations', 'workMode', 'salary', 'headcount', 'assignmentQuestions', 'assignmentKeywords', 'assignmentDueDays', 'hiringManager', 'onBehalfOf', 'preferredCompanies', 'excludeTerms', 'hardRequirements', 'knowledgeMin', 'maxYears', 'screeningQuestion', 'screeningRubric', 'scoreWeights', 'publicName', 'introDetails', 'introTemplate', 'officeLocation'];
// The standard every job description is held to before it is promoted on job portals.
function jdCheck(r) {
  const f = r.form || {}, d = String(f.description || '');
  const graded = rubricLines(f).filter((l) => l.split(';').some((g) => g.trim())).length;
  const items = [
    { key: 'length', label: 'Job description of at least 400 characters', ok: d.trim().length >= 400 },
    { key: 'who', label: 'Says who should apply (a "What you need" or "Who should apply" section)', ok: /who should apply|what you need|what you must have|must have|you should have|requirements/i.test(d) },
    { key: 'salary', label: 'Salary band shown (optional; it usually brings more applicants)', ok: /\d/.test(String(f.salary || '')), optional: true },
    { key: 'location', label: 'Location', ok: !!String(f.locations || '').trim() },
    { key: 'mode', label: 'Work mode (on-site, hybrid or remote)', ok: !!String(f.workMode || '').trim() },
    { key: 'must', label: 'Must-have skills', ok: splitList(f.mustHave).length > 0 },
    { key: 'questions', label: 'At least 3 knowledge questions on the apply page', ok: knowledgeQs(r).length >= 3 },
    { key: 'rubric', label: 'Answer rubric for at least 2 of the knowledge questions', ok: graded >= 2 },
  ];
  const req = items.filter((x) => !x.optional); // optional items are advice, not a blocker
  return { ok: req.every((x) => x.ok), passed: req.filter((x) => x.ok).length, total: req.length, items };
}
// One apply link per source, so every application shows where it came from (apply-page:linkedin, apply-page:naukri, ...).
const SOURCES = ['linkedin', 'naukri', 'indeed', 'iimjobs', 'instahyre', 'cutshort', 'whatsapp', 'referral', 'campus'];
const sourceLinks = (r) => Object.fromEntries(SOURCES.map((src) => [src, `${BASE}/apply/${r.slug}?src=${src}`]));
function shareKit(r, co) {
  const url = `${BASE}/apply/${r.slug}`, f = r.form, loc = splitList(f.locations)[0] || '';
  // The post: a full job advertisement with every detail an applicant may see, ending with the apply link. Never salary,
  // the office address, the hiring manager or the scoring rules (ADR-0008, ADR-0015). A hidden employer also leaves
  // the skills out.
  const must = splitList(f.mustHave), nice = splitList(f.niceToHave), tag = (s) => '#' + String(s).replace(/[^A-Za-z0-9]/g, '');
  const cap = (s) => String(s).replace(/^./, (c) => c.toUpperCase());
  const years = +f.maxYears ? `${+f.minYears || 0} to ${+f.maxYears} years` : +f.minYears ? `${+f.minYears}+ years` : '';
  const places = splitList(f.locations).join(', '), company = f.publicName ? cap(pubName(r, co)) : pubName(r, co), openings = +f.headcount || 0;
  const list = (head, items) => (items.length ? `\n${head}\n` + items.map((i) => '• ' + i).join('\n') : '');
  const noPay = (l) => l.split(/(?<=[.!?])\s+/).filter((s) => !PAY_RX.test(s)).join(' ');
  // the description may end in a "What you need" list: its lines that are not already skills are the qualifications
  const [body, needs = ''] = String(f.description || '').split(/\n+what you need:/i);
  // headings in capitals, and the lines under a list heading as bullets
  let bullets = false;
  const about = body.split('\n').map((raw) => {
    const l = noPay(raw.replace(/^\s*[-*]\s+/, '• ')).trim();
    const heading = l.match(/^([A-Za-z][A-Za-z ,&'’-]{2,45}):$/);
    if (heading) {
      bullets = /responsibilit|dut(y|ies)|what you|benefit|offer|requirement/i.test(heading[1]);
      return /^(role overview|overview|job summary|about the role|role description|job description|position overview)$/i.test(heading[1]) ? '' : heading[1].toUpperCase();
    }
    return l && bullets && !l.startsWith('•') ? '• ' + l : l;
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const known = new Set(must.map((m) => m.toLowerCase()));
  const quals = needs.split('\n').map((l) => noPay(l.replace(/^\s*[-*•]\s*/, '').trim())).filter((l) => l && !known.has(l.toLowerCase()) && !splitList(l).every((p) => known.has(p.toLowerCase())));
  const stages = (r.journey || []).map((s) => (s.name === 'Applied' ? 'Application' : s.name)).filter((n) => n && !/hired|not moving|reject/i.test(n));
  const questions = String(f.screeningQuestion || '').split('\n').filter((q) => q.trim()).length;
  const head = [
    `We're hiring: ${r.title}${loc ? ' | ' + loc : ''}`,
    /immediate/i.test(f.description) ? 'Immediate joiners (0-day notice) only.' : '',
    '',
    `${company} is hiring for the position of ${r.title}${places ? ' in ' + places : ''}${openings > 1 ? `, with ${openings} openings` : ''}. If your experience matches what is described below, we would be glad to hear from you.`,
    '',
    'ROLE AT A GLANCE',
    `• Company: ${company}`,
    `• Position: ${r.title}`,
    openings ? `• Openings: ${openings}` : '',
    years ? `• Experience: ${years}` : '',
    places ? `• Location: ${places}` : '',
    f.workMode ? `• Work mode: ${cap(f.workMode)}` : '',
  ];
  const tail = [
    f.publicName ? '' : list('QUALIFICATIONS', quals),
    f.publicName ? '' : list('MUST-HAVE SKILLS', must),
    f.publicName ? '' : list('GOOD TO HAVE', nice),
    list('MANDATORY REQUIREMENTS', hardReqs(f).map((alts) => alts.join(' or '))),
    stages.length > 1 ? '\nOUR HIRING PROCESS\n' + stages.map((s, i) => `${i + 1}. ${s}`).join('\n') : '',
    '\nHOW TO APPLY',
    '• Open the link at the end of this post',
    '• Fill in your details and attach your resume',
    questions ? `• Answer ${questions} short question${questions > 1 ? 's' : ''} about the role` : '',
    '',
    'Know someone who would be a good fit? Please share this post.',
    '',
    [...new Set(['#Hiring', '#JobOpening', loc && tag(loc), tag(r.title.replace(/\(.*?\)/g, '')), ...(f.publicName ? [] : must.slice(0, 3).map(tag))].filter((t) => t && t.length > 1))].join(' '),
    '',
    `Apply here: ${url}`,
  ];
  const join = (lines) => lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  // LinkedIn stops at 3000 characters, so a long description is the part that gets shortened
  const room = 2850 - join([...head, ...tail]).length;
  const cut = about.length <= room ? about : about.slice(0, Math.max(0, room)).replace(/\s+\S*$/, '') + '…';
  const text = join([...head, cut && room > 100 ? '\nABOUT THE ROLE\n' + cut : '', ...tail]);
  // WhatsApp stays a short message that is easy to forward
  const short = [`We're hiring: ${r.title}${loc ? ' (' + loc + ')' : ''}`, years && `Experience: ${years}`, openings && `Openings: ${openings}`,
    !f.publicName && must.length && `Must have: ${must.join(', ')}`, `Apply in 2 minutes: ${url}`].filter(Boolean).join('\n');
  return {
    text, url, whatsapp: `https://wa.me/?text=${encodeURIComponent(short)}`, check: jdCheck(r), links: sourceLinks(r),
    channels: [
      { name: 'Google Jobs', how: 'Automatic: this role\'s page carries JobPosting markup. Submit the sitemap once in Google Search Console.', link: `${BASE}/sitemap.xml` },
      { name: `LinkedIn (free job post + page post). Set "Receive applicants" to this external URL so they land here: ${url}?src=linkedin. If you use Easy Apply instead, paste the applicant export in Import > LinkedIn applicants.`, link: 'https://www.linkedin.com/talent/post-a-job' },
      { name: 'Indeed (employer, free listing)', link: 'https://employers.indeed.com/' },
      { name: 'Naukri (free posting, limited)', link: 'https://www.naukri.com/' },
      { name: 'Internshala (free postings, strong for 2023-26 graduates)', link: 'https://internshala.com/' },
      { name: 'Apna (free for employers, entry level)', link: 'https://apna.co/' },
      { name: 'Cutshort (free base tier, tech roles)', link: 'https://cutshort.io/' },
      { name: 'Freshersworld (freshers)', link: 'https://www.freshersworld.com/' },
      { name: /hyderabad/i.test(loc) ? 'College placement cells (IIIT-H, NIT Warangal, BITS Hyderabad, JNTU, Osmania): email the text above' : `College placement cells near ${loc || 'the role'}: email the text above`, link: '' },
    ],
  };
}

// ---------- LinkedIn posting through the official API (FEAT-029, ADR-0016) ----------
// Off until the app's LinkedIn client ID and secret are set. It only publishes a post the recruiter confirms.
const LI_APP = {
  id: process.env.HIRING_LI_CLIENT_ID, secret: process.env.HIRING_LI_CLIENT_SECRET,
  auth: process.env.HIRING_LI_AUTH || 'https://www.linkedin.com/oauth/v2', api: process.env.HIRING_LI_API || 'https://api.linkedin.com',
};
const LI_BACK = `${BASE}/api/linkedin/auth/callback`;
const liStates = new Map(); // one-time sign-in states, ten minutes each
const liPosting = new Set(); // roles being published right now, so a double click posts once
const liReady = () => !!(LI_APP.id && LI_APP.secret);
const liLinked = (co) => (co.linkedin && co.linkedin.exp > Date.now() ? co.linkedin : null);
const localOnly = () => /\/\/(localhost|127\.|\[::1\])/.test(BASE);
function liAuthUrl(co) {
  for (const [k, v] of liStates) if (Date.now() - v.at > 6e5 || v.companyId === co.id) liStates.delete(k);
  const state = crypto.randomBytes(16).toString('hex');
  liStates.set(state, { companyId: co.id, at: Date.now() });
  return `${LI_APP.auth}/authorization?${new URLSearchParams({ response_type: 'code', client_id: LI_APP.id, redirect_uri: LI_BACK, state, scope: 'openid profile w_member_social' })}`;
}
async function liConnect(co, code) {
  const t = await fetch(`${LI_APP.auth}/accessToken`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: LI_APP.id, client_secret: LI_APP.secret, redirect_uri: LI_BACK }) });
  const tj = await t.json().catch(() => ({}));
  if (!t.ok || !tj.access_token) throw new Error('LinkedIn did not give access');
  const me = await fetch(`${LI_APP.api}/v2/userinfo`, { headers: { Authorization: 'Bearer ' + tj.access_token } });
  const mj = await me.json().catch(() => ({}));
  if (!me.ok || !mj.sub) throw new Error('LinkedIn did not say who signed in');
  co.linkedin = { token: tj.access_token, sub: String(mj.sub), name: String(mj.name || 'your profile').slice(0, 120), exp: Date.now() + (+tj.expires_in || 5184000) * 1000 };
}
async function liPublish(co, text) {
  const res = await fetch(`${LI_APP.api}/v2/ugcPosts`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + co.linkedin.token, 'Content-Type': 'application/json', 'X-Restli-Protocol-Version': '2.0.0' },
    body: JSON.stringify({ author: 'urn:li:person:' + co.linkedin.sub, lifecycleState: 'PUBLISHED', specificContent: { 'com.linkedin.ugc.ShareContent': { shareCommentary: { text }, shareMediaCategory: 'NONE' } }, visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' } }),
  });
  const j = await res.json().catch(() => ({}));
  if (res.status === 401) { delete co.linkedin; save(); throw new Error('LinkedIn access has ended. Connect LinkedIn again'); }
  if (!res.ok) throw new Error('LinkedIn refused the post' + (j.message ? ': ' + String(j.message).slice(0, 200) : ''));
  const urn = res.headers.get('x-restli-id') || j.id || '';
  return urn ? `https://www.linkedin.com/feed/update/${urn}/` : '';
}

// ---------- CRM: OAK Veera (crm.whhoohh.com) ----------
// Every company that asks for access or signs up becomes one lead in the Whhoohh CRM, keyed by email and tagged
// product:hiring, when OAK_VEERA_URL and OAK_VEERA_API_KEY are set. A CRM problem never fails the request.
async function crmLead(lead, tags = []) {
  const base = (process.env.OAK_VEERA_URL || '').replace(/\/$/, ''), key = process.env.OAK_VEERA_API_KEY;
  if (!base || !key || !lead.email) return 'skipped';
  try {
    const r = await fetch(base + '/api/integrations/leads', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify({ ...lead, email: norm(lead.email), tags: ['product:hiring', ...tags].slice(0, 20), external_id: norm(lead.email), external_kind: 'person', external_source: 'hirewith' }),
      signal: AbortSignal.timeout(8000) });
    if (!r.ok) { console.error('OAK Veera refused the lead:', r.status); return 'failed'; }
    return 'forwarded';
  } catch (e) { console.error('OAK Veera unreachable:', e.message); return 'failed'; }
}
// Real visitor address behind Render's proxy or Cloudflare; the socket address there is the proxy's, shared by everyone.
const TRUST_PROXY = !!process.env.RENDER || process.env.HIRING_TRUST_PROXY === '1';
function clientIp(req) {
  if (TRUST_PROXY) {
    const cf = req.headers['cf-connecting-ip'];
    if (cf) return String(cf).trim();
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1]; // the hop our own proxy added; earlier entries are client-supplied
  }
  return req.socket.remoteAddress;
}

// ---------- routes ----------
async function api(req, res, url) {
  const p = url.pathname, m = req.method;
  if (m !== 'GET' && !/application\/json/.test(req.headers['content-type'] || '') && m !== 'DELETE') return send(res, 415, { error: 'json only' });
  const ip = clientIp(req);

  // public
  let g;
  if (m === 'GET' && p === '/api/public/plans') return send(res, 200, Object.values(PLANS));
  if (m === 'POST' && p === '/api/public/request-access') { // invite-only sign-up: no visitor is turned away without a way in
    if (throttled('req' + ip)) return send(res, 429, { error: 'too many requests, try again later' });
    fail('req' + ip);
    const b = await body(req), t = (v, n) => String(v || '').trim().slice(0, n);
    if (!t(b.company, 80) || !t(b.name, 80) || !/^\S+@\S+\.\S+$/.test(t(b.email, 120))) return send(res, 400, { error: 'Company, your name and a valid email are required' });
    const rq = { id: id('rq_'), ts: now(), company: t(b.company, 80), name: t(b.name, 80), email: norm(t(b.email, 120)), phone: b.phone ? normPhone(t(b.phone, 30)) : '',
      plan: PLANS[b.plan] ? b.plan : '', roles: t(b.roles, 40), message: t(b.message, 1000), consentEmail: !!b.consentEmail, consentWhatsapp: !!b.consentWhatsapp };
    db.accessRequests.push(rq); save();
    crmLead({ name: rq.name, email: rq.email, phone: rq.phone || null, company_name: rq.company, source: 'Hirewith', notes: [`Asked for Hirewith access${rq.plan ? ' (' + PLANS[rq.plan].name + ')' : ''}`, rq.roles && 'Roles to hire: ' + rq.roles, rq.message].filter(Boolean).join('\n'),
      custom_fields: { product_interest: 'hiring', consent_email: rq.consentEmail, consent_whatsapp: rq.consentWhatsapp } }, ['src:request-access', ...(rq.plan ? ['plan:' + rq.plan] : [])]);
    return send(res, 200, { ok: true });
  }
  // Whhoohh admin: set a company's plan, see billing summary. Requires HIRING_ADMIN_KEY.
  if (p.startsWith('/api/admin/')) {
    const k = String(req.headers['x-admin-key'] || ''), want = process.env.HIRING_ADMIN_KEY || '';
    if (!want || k.length !== want.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(want))) return send(res, 403, { error: 'forbidden' });
    if (m === 'POST' && p === '/api/admin/plan') {
      const b = await body(req), t = db.companies.find((c) => c.email === norm(b.email));
      if (!t || !PLANS[b.plan]) return send(res, 400, { error: 'unknown company or plan' });
      db.planLog.push({ ts: now(), email: t.email, from: t.plan || 'free', to: b.plan });
      t.plan = b.plan; save(); crmLead({ name: t.name, email: t.email, company_name: t.name, notes: 'Hirewith plan set to ' + PLANS[b.plan].name }, ['plan:' + b.plan]);
      return send(res, 200, usageOf(t));
    }
    if (m === 'POST' && p === '/api/admin/invites') {
      const b = await body(req), plan = PLANS[b.plan] ? b.plan : 'free', days = Math.min(Math.max(+b.days || 14, 1), 90);
      const inv = { code: 'hw-' + crypto.randomBytes(6).toString('hex'), plan, note: String(b.note || '').slice(0, 80), createdAt: now(), expires: new Date(Date.now() + days * 864e5).toISOString(), usedBy: null };
      db.invites.push(inv); save(); return send(res, 200, { ...inv, link: BASE + '/signup?code=' + inv.code });
    }
    if (m === 'GET' && p === '/api/admin/invites') return send(res, 200, db.invites.slice().reverse().map((i) => ({ ...i, link: BASE + '/signup?code=' + i.code })));
    if (m === 'GET' && p === '/api/admin/requests') return send(res, 200, db.accessRequests.slice().reverse());
    if (m === 'GET' && p === '/api/admin/plan-log') return send(res, 200, db.planLog.slice().reverse());
    if (m === 'GET' && p === '/api/admin/alerts') return send(res, 200, { configured: !!(WA.token && WA.phoneId), to: WA.to ? '+' + WA.to : '', template: WA.tpl || '', alerts: db.alerts.slice(-100).reverse() });
    if (m === 'GET' && p === '/api/admin/calendar') {
      const from = new Date(Date.now() - 86400e3), to = new Date(from.getTime() + 9 * 86400e3);
      return send(res, 200, db.companies.flatMap((c) => calendarItems(c, from, to, '').map((x) => ({ ...x, company: c.name, companyEmail: c.email }))).sort((a, b) => (a.at ? new Date(a.at) : 9e15) - (b.at ? new Date(b.at) : 9e15)));
    }
    if (m === 'POST' && p === '/api/admin/open-as') {
      const b = await body(req), t = db.companies.find((c) => c.email === norm(b.email));
      if (!t) return send(res, 404, { error: 'unknown company' });
      db.activity.push({ id: id('a_'), companyId: t.id, roleId: '', ts: now(), kind: 'note', portal: 'admin', title: 'Whhoohh admin opened this workspace', detail: String(b.reason || '').slice(0, 200), url: '', viewed: 0, captured: 0 });
      return login(res, t);
    }
    if (m === 'GET' && p === '/api/admin/summary') return send(res, 200, db.companies.map((c) => ({ name: c.name, email: c.email, ...usageOf(c) })));
    return send(res, 404, { error: 'not found' });
  }
  // Guided conversation: the applicant tells us what a resume can't (work ethic, standout work, leadership, team).
  if (m === 'POST' && (g = p.match(/^\/api\/public\/cand\/(\w+)\/talk$/))) {
    const c = db.candidates.find((x) => x.token === g[1]);
    if (!c) return send(res, 404, { error: 'not found' });
    if (c.talk && c.talk.submittedAt) return send(res, 409, { error: 'You already shared your answers. Thank you!' });
    if (throttled('talk' + ip)) return send(res, 429, { error: 'too many requests, try later' });
    fail('talk' + ip);
    const r = db.roles.find((x) => x.id === c.roleId), co = db.companies.find((x) => x.id === c.companyId), qs = talkQuestions(r, co), b = await body(req, 60000);
    const answers = qs.map((q, i) => ({ q: q.q, a: String((b.answers || [])[i] || '').trim().slice(0, 3000) }));
    const short = qs.findIndex((q, i) => q.required && answers[i].a.length < 40);
    if (short >= 0) return send(res, 400, { error: `Please answer question ${short + 1} in a few sentences (at least 40 characters). Specific examples help most.` });
    c.talk = { answers, submittedAt: now() };
    c.history.push({ ts: now(), event: 'Shared the hiring-team conversation' });
    save(); alertOwner(`💬 ${c.name} (${r.title}, ${co.name}, score ${c.score}) answered the hiring-team questions. A brief on them follows.`);
    return send(res, 200, { ok: true });
  }
  // Candidate asks a question about the job. Answered public questions become the job's FAQ for every applicant.
  if (m === 'POST' && (g = p.match(/^\/api\/public\/cand\/(\w+)\/question$/))) {
    const c = db.candidates.find((x) => x.token === g[1]);
    if (!c) return send(res, 404, { error: 'not found' });
    if (throttled('q' + ip)) return send(res, 429, { error: 'too many questions, try later' });
    fail('q' + ip);
    const b = await body(req), q = String(b.q || '').replace(/\s+/g, ' ').trim().slice(0, 600);
    if (q.length < 5) return send(res, 400, { error: 'Please write your question' });
    if (db.questions.filter((x) => x.candidateId === c.id && x.status === 'open').length >= 5) return send(res, 429, { error: 'You have 5 questions waiting. We will answer them soon.' });
    const r = db.roles.find((x) => x.id === c.roleId), co = db.companies.find((x) => x.id === c.companyId);
    db.questions.push({ id: id('q_'), companyId: c.companyId, roleId: c.roleId, candidateId: c.id, q, a: '', status: 'open', public: true, ts: now() });
    c.history.push({ ts: now(), event: 'Asked a question: ' + q.slice(0, 80) });
    save(); alertOwner(`❓ Question from ${c.name} (${r.title}, ${co.name}):\n"${q}"\nAnswer it: ${BASE}/#role=${r.id}&tab=qa`);
    return send(res, 200, { ok: true });
  }
  if (m === 'GET' && (g = p.match(/^\/ics\/([a-f0-9]{40})\.ics$/))) {
    const co = db.companies.find((x) => x.settings && x.settings.icsToken === g[1]);
    if (!co) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { ...SEC, 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(icsFeed(co));
  }
  if (m === 'GET' && (g = p.match(/^\/api\/public\/role\/([\w-]+)$/))) {
    const r = db.roles.find((x) => x.slug === g[1] && x.status === 'open');
    if (!r) return send(res, 404, { error: 'not found' });
    const co = db.companies.find((c) => c.id === r.companyId);
    // Only what the public description already says. Scoring keywords, preferred employers and deal-breakers stay private.
    return send(res, 200, { title: r.title, company: pubName(r, co), description: r.form.description, location: r.form.locations, workMode: r.form.workMode, screeningQuestion: r.form.screeningQuestion || '', faq: roleFaq(r.id) });
  }
  if (m === 'POST' && (g = p.match(/^\/api\/public\/apply\/([\w-]+)$/))) {
    if (throttled('apply' + ip)) return send(res, 429, { error: 'too many requests' });
    fail('apply' + ip);
    const r = db.roles.find((x) => x.slug === g[1] && x.status === 'open');
    if (!r) return send(res, 404, { error: 'not found' });
    let b, file = null;
    try { b = await body(req, 8e6); file = parseResume(b.resume); } catch (e) { return send(res, 400, { error: e.message === 'too large' ? 'Resume must be smaller than 5 MB' : e.message }); }
    if (!b.name || !(b.email || b.phone)) return send(res, 400, { error: 'name and email or phone required' });
    if (b.email && !/^\S+@\S+\.\S+$/.test(String(b.email).trim())) return send(res, 400, { error: 'Please enter a valid email address' });
    if (!b.consent) return send(res, 400, { error: 'consent required to contact you' });
    const resumeUrl = /^https:\/\/\S+$/.test(String(b.resumeUrl || '').trim()) ? String(b.resumeUrl).trim().slice(0, 500) : '';
    if (!file && !resumeUrl) return send(res, 400, { error: 'Please attach your resume (PDF, DOC or DOCX) or share a link to it' });
    // Required questions on the apply page: one per line in the role's screeningQuestion field.
    const sqs = knowledgeQs(r);
    const sas = (Array.isArray(b.screening) ? b.screening : [b.screening]).map((x) => String(x ?? '').trim().slice(0, 1500));
    const unanswered = sqs.find((q, i) => (sas[i] || '').length < 2);
    if (unanswered) return send(res, 400, { error: 'Please answer: ' + unanswered });
    const sq = sqs.map((q, i) => `${q}\n${sas[i]}`).join('\n\n');
    const co = db.companies.find((c) => c.id === r.companyId);
    if (db.candidates.filter((c) => c.companyId === co.id).length >= planOf(co).candidates) {
      // Tell the company instead of losing applicants silently: one activity note per role per day.
      const day = now().slice(0, 10);
      if (!db.activity.some((a) => a.roleId === r.id && a.kind === 'limit' && a.ts.startsWith(day))) { db.activity.push({ id: id('a_'), companyId: co.id, roleId: r.id, ts: now(), kind: 'limit', portal: '', title: `An applicant was turned away: your ${planOf(co).name} plan's ${planOf(co).candidates} candidate limit is reached. Upgrade on /pricing to accept more.`, detail: '', url: '', viewed: 0, captured: 0 }); save(); }
      return send(res, 503, { error: 'This role is not accepting new applications right now. Please try again later.' });
    }
    const c = addCandidate(r, { name: b.name, email: b.email, phone: b.phone, text: [b.about, sq].filter(Boolean).join('\n\n'), skills: b.skills, years: b.years, location: b.location, title: b.title, notice: b.notice }, 'apply-page' + (/^[a-z]{2,20}$/.test(b.src || '') ? ':' + b.src : ''), { outreachOk: true, consent: true });
    if (!c) { // applied before: add the resume to that application instead of creating a duplicate
      const prev = db.candidates.find((x) => x.roleId === r.id && x.email && x.email === norm(b.email).trim());
      if (prev && file) { await storeResume(prev, file); takeResumeText(prev, file, b); }
      if (prev && resumeUrl) { prev.resumeUrl = resumeUrl; prev.history.push({ ts: now(), event: 'Resume link added' }); }
      save(); return send(res, 200, { ok: true, note: 'already applied' + (prev && (file || resumeUrl) ? '; resume updated' : '') });
    }
    if (file) { await storeResume(c, file); takeResumeText(c, file, b); }
    if (resumeUrl) c.resumeUrl = resumeUrl;
    if (sqs.length) c.screening = sqs.map((q, i) => ({ q, a: sas[i] }));
    Object.assign(c, (({ score, reasons, matched }) => ({ score, reasons, matched }))(scoreCandidate(r, c))); // answers and resume text count before any auto-move
    c.history.push({ ts: now(), event: 'Consent to contact given' });
    await moveCandidate(co, r, c, r.journey[0].id, 'system');
    const auto = r.journey.find((s) => s.autoAdvanceMin && c.score >= s.autoAdvanceMin);
    if (auto) await moveCandidate(co, r, c, auto.id, 'auto (score ' + c.score + ')');
    alertNewApplicant(co, r, c);
    return send(res, 200, { ok: true, link: `${BASE}/c/${c.token}`, role: r.title });
  }
  if (m === 'POST' && (g = p.match(/^\/api\/public\/cand\/(\w+)\/resume$/))) {
    const c = db.candidates.find((x) => x.token === g[1]);
    if (!c) return send(res, 404, { error: 'not found' });
    if (throttled('res' + ip)) return send(res, 429, { error: 'too many uploads, try later' });
    fail('res' + ip);
    let b, file;
    try { b = await body(req, 8e6); file = parseResume(b.resume); } catch (e) { return send(res, 400, { error: e.message === 'too large' ? 'Resume must be smaller than 5 MB' : e.message }); }
    const link = /^https:\/\/\S+$/.test(String(b.resumeUrl || '').trim()) ? String(b.resumeUrl).trim().slice(0, 500) : '';
    if (!file && !link) return send(res, 400, { error: 'Attach a PDF, DOC or DOCX file, or share a link' });
    if (file) { await storeResume(c, file); takeResumeText(c, file, b); }
    if (link) { c.resumeUrl = link; c.history.push({ ts: now(), event: 'Resume link added' }); }
    save(); { const r = db.roles.find((x) => x.id === c.roleId); alertOwner(`📄 ${c.name} uploaded a resume (${r ? r.title : 'role'}).
${BASE}/#role=${c.roleId}`); }
    return send(res, 200, { ok: true });
  }
  // Knowledge questions answered on the candidate's own page (for applicants who came in via LinkedIn or sourcing).
  if (m === 'POST' && (g = p.match(/^\/api\/public\/cand\/(\w+)\/knowledge$/))) {
    const c = db.candidates.find((x) => x.token === g[1]);
    if (!c) return send(res, 404, { error: 'not found' });
    if (throttled('kq' + ip)) return send(res, 429, { error: 'too many requests, try later' });
    fail('kq' + ip);
    const r = db.roles.find((x) => x.id === c.roleId), qs = knowledgeQs(r);
    if (!qs.length) return send(res, 400, { error: 'no questions for this role' });
    if (c.screening && c.screening.length) return send(res, 409, { error: 'You have already answered these questions. Thank you.' });
    const b = await body(req);
    const as = (Array.isArray(b.answers) ? b.answers : []).map((x) => String(x ?? '').trim().slice(0, 1500));
    const miss = qs.find((q, i) => (as[i] || '').length < 2);
    if (miss) return send(res, 400, { error: 'Please answer: ' + miss });
    c.screening = qs.map((q, i) => ({ q, a: as[i] }));
    c.text = [c.text, 'Answers to the hiring team\'s questions:\n' + c.screening.map((x) => `${x.q}\n${x.a}`).join('\n\n')].filter(Boolean).join('\n\n').slice(0, 20000);
    Object.assign(c, (({ score, reasons, matched }) => ({ score, reasons, matched }))(scoreCandidate(r, c)));
    c.history.push({ ts: now(), event: 'Answered the hiring team\'s knowledge questions' });
    save(); alertOwner(`🧠 ${c.name} answered the knowledge questions for ${r.title} (score ${c.score}).\n${BASE}/#role=${r.id}`);
    return send(res, 200, { ok: true });
  }
  if ((g = p.match(/^\/api\/public\/cand\/(\w+)$/))) {
    const c = db.candidates.find((x) => x.token === g[1]);
    if (!c) return send(res, 404, { error: 'not found' });
    const r = db.roles.find((x) => x.id === c.roleId), co = db.companies.find((x) => x.id === c.companyId);
    if (m === 'GET') return send(res, 200, { hasResume: !!(c.resume || c.resumeUrl), resumeName: c.resume ? c.resume.name : '', name: c.name, role: r.title, company: pubName(r, co), jd: String(r.form.description || '').slice(0, 4000), jobUrl: `${BASE}/apply/${r.slug}`, knowledge: c.screening && c.screening.length ? [] : knowledgeQs(r), knowledgeDone: !!(c.screening && c.screening.length), interviews: (c.interviews || []).filter((iv) => ['scheduled', 'tbd', 'rescheduled'].includes(iv.status)).map((iv) => ({ when: iv.at ? fmtIST(iv.at) : 'time to be confirmed', mode: iv.mode, link: iv.mode === 'online' ? iv.link : '' })), stage: r.journey.find((s) => s.id === c.stageId)?.name, assignment: c.assignment && { questions: c.assignment.questions, submitted: !!c.assignment.answers, dueDays: c.assignment.dueDays }, faq: roleFaq(r.id), mine: db.questions.filter((q) => q.candidateId === c.id).map((q) => ({ q: q.q, a: q.status === 'answered' ? q.a : '', ts: q.ts })), talk: { questions: talkQuestions(r, co).map((q) => ({ q: q.q, required: q.required })), done: !!(c.talk && c.talk.submittedAt) } });
    if (m === 'POST') {
      if (!c.assignment || c.assignment.answers) return send(res, 400, { error: 'no open assignment' });
      const b = await body(req);
      c.assignment.answers = c.assignment.questions.map((q) => ({ id: q.id, a: String((b.answers || {})[q.id] || '').slice(0, 8000) }));
      c.assignment.submittedAt = now();
      const rub = splitList(r.form.assignmentKeywords), txt = norm(c.assignment.answers.map((a) => a.a).join(' '));
      if (rub.length) c.assignment.autoScore = Math.round(rub.filter((k) => hasTerm(txt, k)).length / rub.length * 100);
      c.history.push({ ts: now(), event: 'Assignment submitted' });
      save(); alertOwner(`📝 ${c.name} submitted the assignment for ${r.title}${c.assignment.autoScore != null ? ' (keyword check ' + c.assignment.autoScore + '%)' : ''}.
${BASE}/#role=${r.id}`);
      return send(res, 200, { ok: true });
    }
    if (m === 'DELETE') { // candidate withdraws and erases their data
      alertOwner(`↩️ ${c.name} withdrew from ${r.title} and deleted their data.`);
      db.questions = db.questions.filter((q) => q.candidateId !== c.id);
      await dropResume(c.id);
      db.candidates = db.candidates.filter((x) => x.id !== c.id); db.messages = db.messages.filter((x) => x.candidateId !== c.id);
      save(); return send(res, 200, { ok: true });
    }
  }

  // auth
  if (m === 'POST' && p === '/api/register') {
    const b = await body(req);
    if (throttled('reg' + ip)) return send(res, 429, { error: 'too many attempts' });
    const code = String(b.invite || '').trim();
    const inv = db.invites.find((i) => i.code === code && !i.usedBy && Date.now() < new Date(i.expires).getTime());
    if (code !== db.invite && !inv) { fail('reg' + ip); return send(res, 403, { error: 'invalid or expired invite code' }); }
    if (!b.name || !/^\S+@\S+\.\S+$/.test(b.email || '') || String(b.password || '').length < 8) return send(res, 400, { error: 'name, valid email and password (8+ chars) required' });
    if (db.companies.some((c) => c.email === norm(b.email))) return send(res, 409, { error: 'email already registered' });
    const co = { id: id('co_'), name: String(b.name).slice(0, 80), email: norm(b.email), ...hashPw(b.password), settings: {}, createdAt: now() };
    if (inv) { inv.usedBy = co.email; inv.usedAt = now(); if (inv.plan && PLANS[inv.plan]) co.plan = inv.plan; }
    db.companies.push(co); save();
    crmLead({ name: co.name, email: co.email, company_name: co.name, source: 'Hirewith', notes: 'Signed up for Hirewith on the ' + planOf(co).name + ' plan', custom_fields: { product_interest: 'hiring' } }, ['src:signup', 'plan:' + (co.plan || 'free'), 'customer']);
    return login(res, co);
  }
  if (m === 'POST' && p === '/api/login') {
    const b = await body(req);
    if (throttled('log' + ip)) return send(res, 429, { error: 'too many attempts, try later' });
    const co = db.companies.find((c) => c.email === norm(b.email));
    if (!co || !checkPw(String(b.password || ''), co)) { fail('log' + ip); return send(res, 401, { error: 'wrong email or password' }); }
    return login(res, co);
  }
  function login(res, co) {
    const token = crypto.randomBytes(24).toString('hex');
    db.sessions.push({ token, companyId: co.id, ts: Date.now() }); save();
    send(res, 200, { company: pubCompany(co) }, { 'Set-Cookie': `wh_sess=${token}; HttpOnly; SameSite=Lax; Path=/;${BASE.startsWith('https') ? ' Secure;' : ''} Max-Age=${14 * 86400}` });
  }
  if (m === 'POST' && p === '/api/logout') {
    const t = cookies(req).wh_sess; db.sessions = db.sessions.filter((s) => s.token !== t); save();
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'wh_sess=; Max-Age=0; Path=/' });
  }

  // authenticated, scoped to the signed-in company
  const co = sessionCompany(req);
  if (!co) return send(res, 401, { error: 'sign in required' });
  const mine = (arr) => arr.filter((x) => x.companyId === co.id);
  const role = (rid) => db.roles.find((r) => r.id === rid && r.companyId === co.id);
  const cand = (cid) => db.candidates.find((x) => x.id === cid && x.companyId === co.id);
  let rg0;

  const needCopilot = () => { if (planOf(co).copilot) return false; send(res, 402, { error: 'The sourcing copilot needs a paid plan (Growth or Pay per hire). See /pricing.', upgrade: true }); return true; };
  if (m === 'GET' && p === '/api/me') return send(res, 200, { company: pubCompany(co), base: BASE, dailyCap: dailyCap(co), sentToday: sentToday(co), usage: usageOf(co) });
  if (m === 'POST' && (rg0 = p.match(/^\/api\/roles\/(\w+)\/sharekit$/))) { const r = role(rg0[1]); return r ? send(res, 200, shareKit(r, co)) : send(res, 404, { error: 'not found' }); }
  if (m === 'GET' && p === '/api/linkedin/auth/status') { const l = liLinked(co); return send(res, 200, { available: liReady(), connected: !!l, name: l ? l.name : '' }); }
  if (m === 'GET' && p === '/api/linkedin/auth/start') {
    if (!liReady()) return send(res, 400, { error: 'LinkedIn is not set up on this server' });
    res.writeHead(302, { ...SEC, Location: liAuthUrl(co), 'Cache-Control': 'no-store' }); return res.end();
  }
  if (m === 'GET' && p === '/api/linkedin/auth/callback') {
    const state = url.searchParams.get('state') || '', s = liStates.get(state), code = url.searchParams.get('code');
    liStates.delete(state);
    let done = 'failed';
    // the state must have been issued to the company that is signed in here
    if (s && s.companyId === co.id && Date.now() - s.at < 6e5 && code) try { await liConnect(co, code); save(); done = 'connected'; } catch {}
    res.writeHead(302, { ...SEC, Location: '/?linkedin=' + done, 'Cache-Control': 'no-store' }); return res.end();
  }
  if (m === 'POST' && p === '/api/linkedin/auth/disconnect') { delete co.linkedin; save(); return send(res, 200, { ok: true }); }
  if (m === 'POST' && (rg0 = p.match(/^\/api\/roles\/(\w+)\/linkedin-post$/))) {
    const r = role(rg0[1]); if (!r) return send(res, 404, { error: 'not found' });
    if (!liReady() || !liLinked(co)) return send(res, 400, { error: 'Connect LinkedIn first' });
    if (r.status !== 'open') return send(res, 400, { error: 'This role is closed' });
    if (localOnly()) return send(res, 400, { error: 'The apply link works only on this computer. Put the app online before publishing' });
    if (liPosting.has(r.id)) return send(res, 409, { error: 'This role is being posted right now' });
    liPosting.add(r.id);
    try {
      const kit = shareKit(r, co), link = await liPublish(co, kit.text.replace(kit.url, () => kit.url + '?src=linkedin'));
      const entry = { id: id('a_'), companyId: co.id, roleId: r.id, ts: now(), kind: 'post', portal: 'LinkedIn', title: 'Posted on LinkedIn', detail: '', url: link, viewed: 0, captured: 0 };
      db.activity.push(entry); save(); return send(res, 200, { ok: true, activity: entry });
    } catch (e) { return send(res, 400, { error: e.message }); }
    finally { liPosting.delete(r.id); }
  }
  if (m === 'POST' && p === '/api/password') {
    const b = await body(req);
    if (!checkPw(String(b.old || ''), co)) return send(res, 403, { error: 'current password is wrong' });
    if (String(b.next || '').length < 8) return send(res, 400, { error: 'new password needs 8+ characters' });
    Object.assign(co, hashPw(b.next)); db.sessions = db.sessions.filter((x) => x.companyId !== co.id || x.token === cookies(req).wh_sess); save(); return send(res, 200, { ok: true });
  }
  if (m === 'POST' && (rg0 = p.match(/^\/api\/roles\/(\w+)\/activity$/))) { // research / sourcing log shown on the role
    const r = role(rg0[1]); if (!r) return send(res, 404, { error: 'not found' });
    const b = await body(req);
    db.activity.push({ id: id('a_'), companyId: co.id, roleId: r.id, ts: now(), kind: String(b.kind || 'note').slice(0, 20), portal: String(b.portal || '').slice(0, 30), title: String(b.title || '').slice(0, 160), detail: String(b.detail || '').slice(0, 2000), url: /^https?:\/\//.test(b.url || '') ? b.url : '', viewed: +b.viewed || 0, captured: +b.captured || 0 });
    save(); return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/apikey') { // rotate; shown once
    co.apiKey = 'wh_' + crypto.randomBytes(20).toString('hex'); save(); return send(res, 200, { apiKey: co.apiKey });
  }
  if (m === 'GET' && (rg0 = p.match(/^\/api\/roles\/(\w+)\/portals$/))) { const r = role(rg0[1]); return r ? send(res, 200, portalSearches(r)) : send(res, 404, { error: 'not found' }); }
  // Profiles found by a human or a browser agent working in the company's own signed-in portal sessions.
  if (m === 'POST' && (rg0 = p.match(/^\/api\/roles\/(\w+)\/capture$/))) {
    const r = role(rg0[1]); if (!r) return send(res, 404, { error: 'not found' });
    if (needCopilot()) return;
    const b = await body(req); const added = [], dups = [];
    for (const x of (b.profiles || []).slice(0, 100)) {
      const c = addCandidate(r, x, 'portal:' + String(b.portal || 'browser').slice(0, 20), { outreachOk: false, sourced: true });
      c ? added.push({ id: c.id, name: c.name, score: c.score }) : dups.push(x.name);
    }
    save(); return send(res, 200, { added, duplicates: dups });
  }
  // People who applied to this role's LinkedIn job post. Sent by a person pasting LinkedIn's applicant export,
  // or by a browser agent reading the applicant list in the company's own signed-in LinkedIn session.
  // They applied for this role, so they enter the journey like apply-page applicants.
  if (m === 'POST' && (rg0 = p.match(/^\/api\/roles\/(\w+)\/linkedin-applicants$/))) {
    const r = role(rg0[1]); if (!r) return send(res, 404, { error: 'not found' });
    const b = await body(req); const added = [], dups = [];
    for (const x of (b.applicants || []).slice(0, 200)) {
      const a = linkedinApplicant(x);
      if (!a.name || a.name === 'Unknown') { dups.push('(no name)'); continue; }
      const c = addCandidate(r, a, 'linkedin-apply', { outreachOk: true, consent: true });
      if (!c) { dups.push(a.name); continue; }
      c.history.push({ ts: now(), event: 'Applied on the LinkedIn job post' });
      await moveCandidate(co, r, c, r.journey[0].id, 'system');
      const auto = r.journey.find((s) => s.autoAdvanceMin && c.score >= s.autoAdvanceMin);
      if (auto) await moveCandidate(co, r, c, auto.id, 'auto (score ' + c.score + ')');
      added.push({ id: c.id, name: c.name, score: c.score });
    }
    if (added.length) db.activity.push({ id: id('a_'), companyId: co.id, roleId: r.id, ts: now(), kind: 'capture', portal: 'linkedin', title: `Imported ${added.length} LinkedIn applicant(s)`, detail: String(b.note || '').slice(0, 500), url: '', viewed: 0, captured: added.length });
    save(); return send(res, 200, { added, duplicates: dups });
  }
  // Outreach queue: sourced profiles with a personal draft, best score first.
  if (m === 'GET' && p === '/api/outreach') {
    if (needCopilot()) return;
    return send(res, 200, { cap: dailyCap(co), sentToday: sentToday(co), items: mine(db.candidates).filter((c) => c.sourced && !c.outreachSent && c.score >= 40).sort((a, b) => b.score - a.score).slice(0, 100).map((c) => ({ id: c.id, roleId: c.roleId, name: c.name, score: c.score, profileUrl: c.profileUrl, source: c.source, draft: c.draft, approved: c.outreachOk })) });
  }
  if (m === 'POST' && (rg0 = p.match(/^\/api\/candidates\/(\w+)\/outreach-sent$/))) {
    const c = cand(rg0[1]); if (!c) return send(res, 404, { error: 'not found' });
    if (needCopilot()) return;
    const b = await body(req);
    if (!c.outreachOk) return send(res, 403, { error: 'approve outreach first' });
    if (sentToday(co) >= dailyCap(co)) return send(res, 429, { error: `daily portal outreach cap (${dailyCap(co)}) reached; stop and resume tomorrow` });
    const ch = 'portal:' + String(b.portal || 'linkedin').slice(0, 20);
    db.messages.push({ id: id('m_'), companyId: co.id, candidateId: c.id, channel: ch, to: c.profileUrl || c.name, subject: 'outreach', body: String(b.text || c.draft).slice(0, 2000), ts: now(), status: 'sent', note: 'sent by ' + (b.by || 'user') + ' inside the portal' });
    c.outreachSent = true; c.history.push({ ts: now(), event: 'Outreach sent on ' + ch }); save();
    return send(res, 200, pubCand(c));
  }
  // Candidate briefs: an agent reads the conversation + resume + scoring and writes a short, forwardable brief.
  if (m === 'GET' && p === '/api/briefs/pending') {
    const rs = new Map(mine(db.roles).map((r) => [r.id, r]));
    return send(res, 200, mine(db.candidates).filter((c) => c.talk && c.talk.submittedAt && !c.brief && rs.has(c.roleId)).slice(0, 25).map((c) => { const r = rs.get(c.roleId); return {
      id: c.id, name: c.name, role: r.title, company: pubName(r, co), score: c.score, reasons: c.reasons, location: c.location, years: c.years, notice: c.notice, title: c.title, headline: c.headline,
      roleNeeds: { mustHave: r.form.mustHave, hardRequirements: r.form.hardRequirements || '', niceToHave: r.form.niceToHave, minYears: r.form.minYears, description: String(r.form.description || '').slice(0, 3000) },
      talk: c.talk.answers, resumeText: String(c.resumeText || c.text || '').slice(0, 12000), resumeUrl: c.resumeUrl || '', keywords: c.keywords || [], notes: c.notes.map((n) => n.text).slice(-5), link: `${BASE}/#role=${r.id}` }; }));
  }
  if (m === 'POST' && (rg0 = p.match(/^\/api\/candidates\/(\w+)\/brief$/))) {
    const c = cand(rg0[1]); if (!c) return send(res, 404, { error: 'not found' });
    const b = await body(req), text = String(b.text || '').trim().slice(0, 3500);
    if (text.length < 80) return send(res, 400, { error: 'brief too short' });
    const first = !c.brief;
    c.brief = { text, at: now(), by: String(b.by || 'agent').slice(0, 40) };
    if (['fit', 'maybe', 'not-fit'].includes(b.verdict) && !c.verdict) { c.verdict = b.verdict; c.verdictNote = String(b.verdictNote || '').slice(0, 300); }
    c.history.push({ ts: now(), event: 'Candidate brief written' + (b.by ? ' by ' + b.by : '') });
    save(); if (first || b.resend) alertOwner(text);
    return send(res, 200, { ok: true, brief: c.brief });
  }
  // Email every applicant who hasn't shared their story yet an invitation to the conversation on their page.
  // Score 40+: "next step". Below 40: an honest, kind note that still invites them (freshers included).
  if (m === 'POST' && (rg0 = p.match(/^\/api\/roles\/(\w+)\/invite-talk$/))) {
    const r = role(rg0[1]); if (!r) return send(res, 404, { error: 'not found' });
    const b = await body(req);
    const list = db.candidates.filter((c) => c.roleId === r.id && !c.sourced && c.email && c.outreachOk && !(c.talk && c.talk.submittedAt) && !c.talkInvitedAt && c.verdict !== 'not-fit' && (r.journey.find((s) => s.id === c.stageId) || {}).type !== 'end');
    if (b.preview) return send(res, 200, { count: list.length, strong: list.filter((c) => c.score >= 40).length, samples: [list.find((c) => c.score >= 40), list.find((c) => c.score < 40)].filter(Boolean).map((c) => ({ name: c.name, score: c.score, ...talkInvite(r, c, co) })) });
    if (!zohoReady(co.settings || {}) && !(co.settings || {}).resendKey) return send(res, 400, { error: 'Connect an email sender first (Settings → Email from your Zoho mailbox).' });
    let sent = 0, failed = 0;
    for (const c of list.slice(0, 120)) {
      const t = talkInvite(r, c, co);
      await sendMessage(co, c, 'email', c.email, t.subject, t.body);
      const msg = db.messages[db.messages.length - 1];
      if (msg && msg.status === 'sent') { c.talkInvitedAt = now(); sent++; } else failed++;
      await new Promise((ok) => setTimeout(ok, 400)); // gentle on the mailbox
    }
    db.activity.push({ id: id('a_'), companyId: co.id, roleId: r.id, ts: now(), kind: 'note', portal: 'email', title: `Invited ${sent} applicant(s) to the hiring-team conversation by email`, detail: failed ? failed + ' failed' : '', url: '', viewed: 0, captured: 0 });
    save(); return send(res, 200, { sent, failed, left: list.length - sent });
  }
  // Job Q&A: questions applicants ask on their page. Answered + public ones form the job's FAQ for all applicants.
  if (m === 'GET' && (rg0 = p.match(/^\/api\/roles\/(\w+)\/questions$/))) {
    const r = role(rg0[1]); if (!r) return send(res, 404, { error: 'not found' });
    return send(res, 200, db.questions.filter((q) => q.roleId === r.id && q.status !== 'hidden').map((q) => { const c = db.candidates.find((x) => x.id === q.candidateId); return { ...q, name: c ? c.name : '(withdrawn)', score: c ? c.score : null }; }).sort((a, b) => (b.status === 'open') - (a.status === 'open') || new Date(b.ts) - new Date(a.ts)));
  }
  if (m === 'POST' && (rg0 = p.match(/^\/api\/questions\/(\w+)$/))) {
    const q = db.questions.find((x) => x.id === rg0[1] && x.companyId === co.id); if (!q) return send(res, 404, { error: 'not found' });
    const b = await body(req);
    if (b.hide) { q.status = 'hidden'; save(); return send(res, 200, q); }
    const a = String(b.answer || '').trim().slice(0, 2000);
    if (!a) return send(res, 400, { error: 'write an answer' });
    const first = q.status !== 'answered';
    Object.assign(q, { a, status: 'answered', public: b.public !== false, answeredAt: now(), answeredBy: String(b.by || co.email).slice(0, 80) });
    const c = db.candidates.find((x) => x.id === q.candidateId), r = role(q.roleId);
    if (c && first) { // tell the person who asked
      c.history.push({ ts: now(), event: 'Question answered' });
      if (c.email) await sendMessage(co, c, 'email', c.email, `Your question about ${r.title}`, `Hi ${firstNameOf(c) || 'there'},\n\nYou asked: "${q.q}"\n\n${a}\n\nSee all answers about this role, and ask more, on your application page: ${BASE}/c/${c.token}\n\nThanks,\nThe hiring team`);
    }
    save(); return send(res, 200, q);
  }
  // LinkedIn tracker: today's plan (who to invite, who to greet, limits left), events, settings
  if (m === 'GET' && p === '/api/linkedin/plan') return send(res, 200, liPlan(co));
  if (m === 'PUT' && p === '/api/linkedin/settings') {
    const b = await body(req); co.settings = co.settings || {}; const cur = (co.settings.li = co.settings.li || {});
    for (const k of Object.keys(LI_DEFAULTS)) if (b[k] != null) cur[k] = Math.max(1, Math.min(+b[k] || LI_DEFAULTS[k], LI_MAX[k]));
    if ('paused' in b) cur.paused = !!b.paused;
    save(); return send(res, 200, liPlan(co));
  }
  if (m === 'POST' && (rg0 = p.match(/^\/api\/candidates\/(\w+)\/linkedin$/))) {
    const c = cand(rg0[1]); if (!c) return send(res, 404, { error: 'not found' });
    const b = await body(req), r = role(c.roleId);
    if (b.greeting != null && !b.event) { c.li = { ...liOf(c), greeting: String(b.greeting).slice(0, 2000) }; save(); return send(res, 200, { li: c.li }); }
    const [s, err] = liEvent(co, r, c, String(b.event || ''), b);
    if (s !== 200) return send(res, s, { error: err });
    db.activity.push({ id: id('a_'), companyId: co.id, roleId: r.id, ts: now(), kind: 'linkedin', portal: 'linkedin', title: `${c.name}: ${b.event}`, detail: String(b.by || ''), url: liUrl(c), viewed: 0, captured: 0 });
    save(); return send(res, 200, { li: c.li, usage: liUsage(co) });
  }
  if (m === 'PUT' && p === '/api/outreach-settings') { const b = await body(req); co.settings = co.settings || {}; co.settings.dailyPortalCap = Math.max(1, Math.min(+b.cap || 20, 40)); save(); return send(res, 200, { cap: dailyCap(co) }); }
  if (p === '/api/settings/zoho') {
    co.settings = co.settings || {};
    if (m === 'DELETE') { for (const k of ['zohoDc', 'zohoClientId', 'zohoSecretKey', 'zohoRefreshToken', 'zohoAccountId', 'zohoFrom']) delete co.settings[k]; zohoCache.delete(co.id); save(); return send(res, 200, { company: pubCompany(co) }); }
    if (m === 'POST') { // exchange the one-time grant code, find the mailbox that matches the From address
      const b = await body(req);
      const dc = ZOHO_DCS.includes(b.dc) ? b.dc : 'in', from = norm(b.from).trim(), cid = String(b.clientId || '').trim(), sec = String(b.clientSecret || '').trim(), code = String(b.code || '').trim();
      if (!/^\S+@\S+\.\S+$/.test(from) || !cid || !sec || !code) return send(res, 400, { error: 'From address, client ID, client secret and grant code are all needed' });
      try {
        const t = await zohoTokenRequest(dc, { grant_type: 'authorization_code', client_id: cid, client_secret: sec, code });
        if (!t.refresh_token) throw new Error('Zoho returned no refresh token. Generate a new grant code and try again.');
        const ar = await fetch(zohoUrl('mail', dc, '/api/accounts'), { headers: { Authorization: 'Zoho-oauthtoken ' + t.access_token } });
        const aj = await ar.json().catch(() => ({}));
        if (!ar.ok) throw new Error('Could not read Zoho Mail accounts (' + ((aj.status && aj.status.description) || ar.status) + '). Check the scopes include ZohoMail.accounts.READ.');
        const addrs = (a) => [a.primaryEmailAddress, a.mailboxAddress, ...(a.emailAddress || []).map((e) => e.mailId), ...(a.sendMailDetails || []).map((e) => e.fromAddress)].filter(Boolean).map(norm);
        const acct = (aj.data || []).find((a) => addrs(a).includes(from));
        if (!acct) throw new Error(`${from} is not a mailbox or send-as address of this Zoho account. Found: ${(aj.data || []).flatMap(addrs).join(', ') || 'none'}`);
        Object.assign(co.settings, { zohoDc: dc, zohoClientId: cid, zohoSecretKey: sec, zohoRefreshToken: t.refresh_token, zohoAccountId: String(acct.accountId), zohoFrom: from });
        zohoCache.set(co.id, { token: t.access_token, exp: Date.now() + (+t.expires_in || 3600) * 1000 });
        save(); return send(res, 200, { company: pubCompany(co) });
      } catch (e) { return send(res, 400, { error: e.message }); }
    }
  }
  if (m === 'POST' && p === '/api/settings/zoho/test') {
    const s = co.settings || {};
    if (!zohoReady(s)) return send(res, 400, { error: 'Connect Zoho Mail first' });
    const b = await body(req), to = /^\S+@\S+\.\S+$/.test(b.to || '') ? b.to : s.zohoFrom;
    try { await zohoSend(co, to, 'Hirewith test email', `This is a test from Hirewith for ${co.name}. Candidate emails will be sent from ${s.zohoFrom}.`); return send(res, 200, { ok: true, to }); }
    catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (m === 'PUT' && p === '/api/settings') {
    const b = await body(req); co.settings = co.settings || {};
    for (const k of ['fromEmail', 'resendKey', 'waToken', 'waPhoneId']) if (k in b && !String(b[k]).startsWith('••••')) co.settings[k] = String(b[k]).trim();
    save(); return send(res, 200, { company: pubCompany(co) });
  }
  if (m === 'GET' && p === '/api/roles') return send(res, 200, mine(db.roles).map((r) => {
    const cs = db.candidates.filter((c) => c.roleId === r.id), applied = cs.filter((c) => !c.sourced), dayAgo = Date.now() - 864e5;
    return { ...r, counts: cs.length, stats: { applications: applied.length, newToday: applied.filter((c) => new Date(c.createdAt).getTime() > dayAgo).length, waiting: applied.filter((c) => c.stageId === (r.journey[0] || {}).id && new Date(c.createdAt).getTime() < Date.now() - 3 * 864e5).length, sourced: cs.length - applied.length, fits: cs.filter((c) => c.verdict === 'fit').length, needsApproval: cs.filter((c) => c.sourced && !c.outreachOk).length } };
  }));
  if (m === 'GET' && p === '/api/role-templates') return send(res, 200, db.templates.filter((t) => t.companyId === co.id).map(({ id, name, title, createdAt }) => ({ id, name, title, createdAt })));
  if (m === 'POST' && p === '/api/role-templates') {
    const b = await body(req), r = role(String(b.fromRole || ''));
    if (!r) return send(res, 404, { error: 'role not found' });
    const t = { id: id('t_'), companyId: co.id, name: String(b.name || r.title).slice(0, 120), title: r.title, form: Object.fromEntries(FORM_KEYS.map((k) => [k, String(r.form[k] ?? '')])), createdAt: now() };
    db.templates.push(t); save(); return send(res, 201, t);
  }
  if ((rg0 = p.match(/^\/api\/role-templates\/(\w+)$/))) {
    const t = db.templates.find((x) => x.id === rg0[1] && x.companyId === co.id); if (!t) return send(res, 404, { error: 'not found' });
    if (m === 'GET') return send(res, 200, t);
    if (m === 'DELETE') { db.templates = db.templates.filter((x) => x !== t); save(); return send(res, 200, { ok: true }); }
  }
  if (m === 'GET' && (rg0 = p.match(/^\/api\/roles\/(\w+)\/check$/))) { const r = role(rg0[1]); return r ? send(res, 200, jdCheck(r)) : send(res, 404, { error: 'not found' }); }
  if (m === 'POST' && p === '/api/roles/from-jd') {
    try {
      const b = await body(req, 7.5e6), text = b.data ? jdFileText(b) : String(b.text || '');
      if (text.trim().length < 20) return send(res, 400, { error: 'No readable text found. A scanned PDF has none; paste the text instead' });
      return send(res, 200, roleFromText(text));
    } catch (e) { return send(res, 400, { error: /zip|document\.xml|offset|header|invalid/i.test(e.message) ? 'Could not read this file. Save it again as DOCX, XLSX or PDF' : e.message }); }
  }
  if (m === 'POST' && p === '/api/roles') {
    const b = await body(req);
    const tpl = b.template ? db.templates.find((t) => t.id === b.template && t.companyId === co.id) : null;
    if (b.template && !tpl) return send(res, 404, { error: 'template not found' });
    if (tpl) { b.title = b.title || tpl.title; b.form = { ...tpl.form, ...Object.fromEntries(Object.entries(b.form || {}).filter(([, v]) => String(v ?? '').trim())) }; }
    if (!b.title) return send(res, 400, { error: 'title required' });
    if (db.roles.filter((r) => r.companyId === co.id && r.status === 'open').length >= planOf(co).roles) return send(res, 402, { error: `Your ${planOf(co).name} plan allows ${planOf(co).roles} open role(s). Close one or upgrade (see /pricing).`, upgrade: true });
    const f = b.form || {};
    const r = {
      id: id('r_'), companyId: co.id, slug: slugify(b.title), title: String(b.title).slice(0, 120), status: 'open', createdAt: now(),
      form: Object.fromEntries(FORM_KEYS.map((k) => [k, String(f[k] ?? '').slice(0, 4000)])),
      journey: JSON.parse(JSON.stringify(DEFAULT_JOURNEY)),
      sources: [{ type: 'github', enabled: false, token: '' }],
      agent: { target: 20, minScore: 65, maxRounds: 5 },
    };
    ensureIntro(r); // every new role gets its intro message and details-to-request automatically
    db.roles.push(r); save(); return send(res, 201, r);
  }
  // Setup form helper: the details to request, worked out from what the hiring manager has typed so far.
  if (m === 'POST' && p === '/api/intro/suggest') {
    const b = await body(req);
    return send(res, 200, { introDetails: suggestIntroDetails(String(b.title || ''), b.form || {}), introTemplate: DEFAULT_INTRO });
  }
  let rg;
  if ((rg = p.match(/^\/api\/roles\/(\w+)$/))) {
    const r = role(rg[1]); if (!r) return send(res, 404, { error: 'not found' });
    if (m === 'GET') {
      if (ensureIntro(r)) save();
      const withIntro = (c) => ({ ...pubCand(c), intro: c.outreachOk ? introMessage(r, c, co) : '' });
      return send(res, 200, { role: r, candidates: db.candidates.filter((c) => c.roleId === r.id).map(withIntro).sort((a, b) => b.score - a.score), applyUrl: `${BASE}/apply/${r.slug}`, activity: db.activity.filter((a) => a.roleId === r.id).reverse() });
    }
    if (m === 'PUT') {
      const b = await body(req);
      if (b.form) Object.assign(r.form, b.form);
      if (b.title) r.title = String(b.title).slice(0, 120);
      if (b.status) r.status = b.status === 'closed' ? 'closed' : 'open';
      if (Array.isArray(b.journey) && b.journey.length >= 2) {
        r.journey = b.journey.map((s, i) => ({ id: s.id || 's' + crypto.randomBytes(3).toString('hex'), name: String(s.name || 'Stage').slice(0, 40), type: ['start', 'stage', 'assignment', 'end'].includes(s.type) ? s.type : 'stage', autoAdvanceMin: s.autoAdvanceMin ? +s.autoAdvanceMin : undefined, message: s.message && s.message.template ? { channels: (s.message.channels || []).filter((c) => ['email', 'whatsapp'].includes(c)), template: String(s.message.template).slice(0, 1500) } : undefined }));
        r.journey[0].type = 'start';
        for (const c of db.candidates.filter((c) => c.roleId === r.id)) if (!r.journey.some((s) => s.id === c.stageId)) c.stageId = r.journey[0].id;
      }
      if (b.agent) r.agent = { target: Math.min(+b.agent.target || 20, 200), minScore: Math.min(+b.agent.minScore || 65, 100), maxRounds: Math.min(+b.agent.maxRounds || 5, 20) };
      if (Array.isArray(b.sources)) r.sources = b.sources.filter((s) => connectors[s.type]).map((s) => ({ type: s.type, name: s.name || '', url: s.url || '', bearer: s.bearer || '', token: s.token || '', enabled: !!s.enabled }));
      for (const c of db.candidates.filter((c) => c.roleId === r.id)) Object.assign(c, (({ score, reasons, matched }) => ({ score, reasons, matched }))(scoreCandidate(r, c)));
      save(); return send(res, 200, r);
    }
    if (m === 'DELETE') {
      const ids = new Set(db.candidates.filter((c) => c.roleId === r.id).map((c) => c.id));
      for (const cid of ids) await dropResume(cid);
      db.roles = db.roles.filter((x) => x !== r); db.candidates = db.candidates.filter((c) => c.roleId !== r.id); db.messages = db.messages.filter((x) => !ids.has(x.candidateId));
      save(); return send(res, 200, { ok: true });
    }
  }
  if (m === 'POST' && (rg = p.match(/^\/api\/roles\/(\w+)\/import$/))) {
    const r = role(rg[1]); if (!r) return send(res, 404, { error: 'not found' });
    const b = await body(req); let n = 0, skipped = 0;
    for (const x of (b.candidates || []).slice(0, 500)) {
      const outreachOk = !!b.consent; // import only grants outreach when you confirm you have the candidates' consent
      const c = addCandidate(r, x, 'import', { outreachOk, consent: outreachOk || undefined });
      c ? n++ : skipped++;
    }
    save(); return send(res, 200, { added: n, duplicates: skipped });
  }
  if (m === 'POST' && (rg = p.match(/^\/api\/roles\/(\w+)\/agent$/))) {
    const r = role(rg[1]); if (!r) return send(res, 404, { error: 'not found' });
    if (needCopilot()) return;
    if (db.runs.some((x) => x.roleId === r.id && x.status === 'running')) return send(res, 409, { error: 'agent already running' });
    if (!r.sources.some((s) => s.enabled)) return send(res, 400, { error: 'enable at least one source first' });
    const run = { id: id('run_'), companyId: co.id, roleId: r.id, status: 'running', found: 0, log: [], startedAt: now() };
    db.runs.push(run); runAgent(co, r, run.id); return send(res, 202, run);
  }
  if (m === 'POST' && (rg = p.match(/^\/api\/runs\/(\w+)\/cancel$/))) {
    const run = db.runs.find((x) => x.id === rg[1] && x.companyId === co.id); if (!run) return send(res, 404, { error: 'not found' });
    run.cancel = true; return send(res, 200, { ok: true });
  }
  if (m === 'GET' && (rg = p.match(/^\/api\/roles\/(\w+)\/runs$/))) return send(res, 200, mine(db.runs).filter((x) => x.roleId === rg[1]).slice(-5).reverse());
  if (m === 'POST' && (rg = p.match(/^\/api\/candidates\/(\w+)\/move$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    const b = await body(req); const r = role(c.roleId);
    try { await moveCandidate(co, r, c, b.stageId, co.email); } catch (e) { return send(res, 400, { error: e.message }); }
    return send(res, 200, pubCand(c));
  }
  // Verification by a person or an agent: evidence links, verified facts, and a verdict. Re-scores the candidate.
  if (m === 'POST' && (rg = p.match(/^\/api\/candidates\/(\w+)\/evidence$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    const b = await body(req), r = role(c.roleId);
    c.evidence = (c.evidence || []).concat((Array.isArray(b.evidence) ? b.evidence : []).slice(0, 10).map((e) => ({ label: String(e.label || 'link').slice(0, 80), url: /^https?:\/\//.test(e.url || '') ? String(e.url).slice(0, 500) : '' }))).slice(-20);
    if (b.note) c.text = (c.text ? c.text + '\n' : '') + 'Verified: ' + String(b.note).slice(0, 1500);
    if (['fit', 'maybe', 'not-fit'].includes(b.verdict)) { c.verdict = b.verdict; c.verdictNote = String(b.verdictNote || '').slice(0, 300); }
    for (const k of ['years', 'notice', 'location', 'title', 'headline']) if (b[k]) c[k] = k === 'years' ? +b[k] || 0 : String(b[k]).slice(0, 300);
    c.history.push({ ts: now(), event: `Verified${b.verdict ? ': ' + b.verdict : ''} by ${b.by || 'user'}` });
    Object.assign(c, (({ score, reasons, matched }) => ({ score, reasons, matched }))(scoreCandidate(r, c)));
    c.draft = draftOutreach(r, c); save(); return send(res, 200, pubCand(c));
  }
  if (m === 'POST' && (rg = p.match(/^\/api\/candidates\/(\w+)\/approve-outreach$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    c.outreachOk = true; c.history.push({ ts: now(), event: 'Outreach approved by ' + co.email }); save();
    return send(res, 200, pubCand(c));
  }
  if (m === 'GET' && (rg = p.match(/^\/api\/candidates\/(\w+)\/resume$/))) {
    const c = cand(rg[1]); if (!c || !c.resume) return send(res, 404, { error: 'no resume' });
    const buf = await loadResume(c.id);
    if (!buf) return send(res, 404, { error: 'resume file not found' });
    res.writeHead(200, { ...SEC, 'Content-Type': RES_TYPES[c.resume.kind] || 'application/octet-stream', 'Content-Length': buf.length, 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="${c.resume.name.replace(/"/g, '')}"` });
    return res.end(buf);
  }
  // Resume text for the viewer and for search. DOCX is read on the server; PDF text comes from the recruiter's browser (pdf.js).
  if ((rg = p.match(/^\/api\/candidates\/(\w+)\/resume-text$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    if (m === 'GET') {
      if (!c.resumeText && c.resume && c.resume.kind === 'docx') { const buf = await loadResume(c.id); if (buf) try { c.resumeText = docxText(buf); save(); } catch {} }
      return send(res, 200, { text: c.resumeText || '', kind: c.resume ? c.resume.kind : '' });
    }
    if (m === 'POST') {
      if (!c.resume || c.resume.kind !== 'pdf') return send(res, 400, { error: 'only PDF text is sent from the browser' });
      const b = await body(req, 400000);
      c.resumeText = String(b.text || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 60000); save();
      return send(res, 200, { ok: true, chars: c.resumeText.length });
    }
  }
  // Keywords a recruiter highlights in a resume (or types), for quick search and filtering later.
  if (m === 'POST' && (rg = p.match(/^\/api\/candidates\/(\w+)\/keywords$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    const b = await body(req), clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    c.keywords = Array.isArray(c.keywords) ? c.keywords : [];
    for (const k of [].concat(b.add || []).map(clean).filter((k) => k.length >= 2)) if (!c.keywords.some((x) => norm(x) === norm(k)) && c.keywords.length < 100) c.keywords.push(k);
    for (const k of [].concat(b.remove || []).map(clean)) c.keywords = c.keywords.filter((x) => norm(x) !== norm(k));
    save(); return send(res, 200, { keywords: c.keywords });
  }
  if (m === 'POST' && (rg = p.match(/^\/api\/candidates\/(\w+)\/message$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    const b = await body(req); const r = role(c.roleId);
    if (!c.outreachOk) return send(res, 403, { error: 'approve outreach for this candidate first (sourced profiles need your approval)' });
    if (b.manual) { // sent by the recruiter from their own WhatsApp or email app: record it
      const ch = b.manual === 'email' ? 'email' : 'whatsapp';
      db.messages.push({ id: id('m_'), companyId: co.id, candidateId: c.id, channel: ch, to: ch === 'email' ? c.email : waNumber(c.phone), subject: `${r.title} at ${pubName(r, co)}`, body: String(b.text || '').slice(0, 2000), ts: now(), status: 'sent (own ' + (ch === 'email' ? 'email' : 'WhatsApp') + ')', note: 'opened in the recruiter\'s own app by ' + co.email });
      c.history.push({ ts: now(), event: `${ch} opened in own app` }); save(); return send(res, 200, pubCand(c));
    }
    for (const ch of (b.channels || []).filter((x) => ['email', 'whatsapp'].includes(x))) { const to = ch === 'email' ? c.email : c.phone; if (to) await sendMessage(co, c, ch, to, `${r.title} at ${pubName(r, co)}`, String(b.text || '').slice(0, 2000)); }
    save(); return send(res, 200, pubCand(c));
  }
  // The name the intro greets them by (for names written surname first, like "Doddi Rakesh"). Empty resets to automatic.
  if (m === 'POST' && (rg = p.match(/^\/api\/candidates\/(\w+)\/greeting$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    const b = await body(req); c.firstName = String(b.firstName || '').replace(/[^\p{L}\p{M} .'-]/gu, '').trim().slice(0, 40);
    if (!c.firstName) delete c.firstName;
    save(); const r = role(c.roleId); return send(res, 200, { ...pubCand(c), intro: c.outreachOk ? introMessage(r, c, co) : '' });
  }
  // One-click intro: the browser opens the recruiter's own WhatsApp or email with the intro filled in; this records it.
  if (m === 'POST' && (rg = p.match(/^\/api\/candidates\/(\w+)\/intro$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    if (!c.outreachOk) return send(res, 403, { error: 'approve outreach for this candidate first (sourced profiles need your approval)' });
    const b = await body(req), r = role(c.roleId), ch = b.channel === 'email' ? 'email' : 'whatsapp';
    const to = ch === 'email' ? c.email : waNumber(c.phone);
    if (!to) return send(res, 400, { error: ch === 'email' ? 'no email on file' : 'no valid WhatsApp number on file' });
    const text = introMessage(r, c, co);
    db.messages.push({ id: id('m_'), companyId: co.id, candidateId: c.id, channel: ch, to, subject: `${r.title} at ${pubName(r, co)}`, body: text, ts: now(), status: 'sent (own ' + (ch === 'email' ? 'email' : 'WhatsApp') + ')', note: 'intro, opened in the recruiter\'s own app by ' + co.email });
    c.introSentAt = now(); c.introChannel = ch; c.outreachSent = true;
    c.history.push({ ts: now(), event: `Intro sent on ${ch === 'email' ? 'email' : 'WhatsApp'} (own app)` });
    save(); return send(res, 200, { ...pubCand(c), intro: text });
  }
  // Recruiter adds or corrects a candidate's phone or email (e.g. found on their resume).
  if (m === 'PUT' && (rg = p.match(/^\/api\/candidates\/(\w+)\/contact$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    const b = await body(req);
    if (b.phone !== undefined) { const ph = normPhone(String(b.phone || '')); if (b.phone && !waNumber(ph)) return send(res, 400, { error: 'invalid phone number' }); c.phone = ph; }
    if (b.email !== undefined) { const em = String(b.email || '').trim().toLowerCase(); if (em && !/^\S+@\S+\.\S+$/.test(em)) return send(res, 400, { error: 'invalid email' }); c.email = em; }
    c.history.push({ ts: now(), event: 'Contact details updated by ' + co.email });
    save(); return send(res, 200, pubCand(c));
  }
  // Interviews: schedule, update, list. GET /api/interviews?days=7 returns the coming days across all roles.
  if ((rg = p.match(/^\/api\/candidates\/(\w+)\/interviews(?:\/(\w+))?(\/message)?$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    const r = role(c.roleId); c.interviews = c.interviews || [];
    const iv = rg[2] ? c.interviews.find((x) => x.id === rg[2]) : null;
    if (rg[2] && !iv) return send(res, 404, { error: 'interview not found' });
    if (rg[3] && m === 'GET') return send(res, 200, { text: interviewMessage(r, c, iv, co), gcal: gcalLink(r, c, iv) });
    if (!rg[2] && m === 'POST') {
      const b = await body(req), x = { id: id('i_'), ...cleanInterview(b), createdAt: now(), by: co.email };
      c.interviews.push(x); c.history.push({ ts: now(), event: `Interview ${x.status}: ${x.at ? fmtIST(x.at) : 'time to be confirmed'} (${x.mode})` });
      save(); return send(res, 201, { ...pubCand(c), interview: x });
    }
    if (rg[2] && m === 'PUT') {
      const b = await body(req); Object.assign(iv, cleanInterview(b, iv), { updatedAt: now() });
      c.history.push({ ts: now(), event: `Interview updated: ${iv.status}${iv.rating ? ', rated ' + iv.rating + '/5' : ''}` });
      save(); return send(res, 200, { ...pubCand(c), interview: iv });
    }
    if (rg[2] && m === 'DELETE') { c.interviews = c.interviews.filter((x) => x !== iv); save(); return send(res, 200, pubCand(c)); }
  }
  if (m === 'GET' && p === '/api/calendar') {
    const q = new URL(req.url, 'http://x').searchParams;
    const from = q.get('from') ? new Date(q.get('from')) : new Date(Date.now() - 86400e3), to = q.get('to') ? new Date(q.get('to')) : new Date(from.getTime() + 8 * 86400e3);
    if (isNaN(from) || isNaN(to) || to - from > 62 * 86400e3) return send(res, 400, { error: 'bad range' });
    return send(res, 200, { items: calendarItems(co, from, to, q.get('roleId') || ''), roles: db.roles.filter((r) => r.companyId === co.id).map((r) => ({ id: r.id, title: r.title, status: r.status })) });
  }
  if (m === 'POST' && p === '/api/tasks') { const b = await body(req); const t = { id: id('k_'), companyId: co.id, ...cleanTask(b), createdAt: now(), by: co.email }; if (t.roleId && !role(t.roleId)) t.roleId = ''; db.tasks.push(t); save(); return send(res, 201, t); }
  if ((rg0 = p.match(/^\/api\/tasks\/(\w+)$/))) {
    const t = db.tasks.find((x) => x.id === rg0[1] && x.companyId === co.id); if (!t) return send(res, 404, { error: 'not found' });
    if (m === 'PUT') { Object.assign(t, cleanTask(await body(req), t), { updatedAt: now() }); save(); return send(res, 200, t); }
    if (m === 'DELETE') { db.tasks = db.tasks.filter((x) => x !== t); save(); return send(res, 200, { ok: true }); }
  }
  if (p === '/api/interviews/feed' && (m === 'GET' || m === 'POST')) {
    co.settings = co.settings || {};
    if (!co.settings.icsToken || m === 'POST') { co.settings.icsToken = crypto.randomBytes(20).toString('hex'); save(); }
    return send(res, 200, { url: `${BASE}/ics/${co.settings.icsToken}.ics`, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(`webcal://${BASE.replace(/^https?:\/\//, '')}/ics/${co.settings.icsToken}.ics`)}` });
  }
  if (m === 'GET' && p === '/api/interviews') {
    const days = Math.min(+new URL(req.url, 'http://x').searchParams.get('days') || 14, 90);
    const from = new Date(Date.now() - 18 * 3600e3), to = new Date(Date.now() + days * 86400e3);
    const rows = [];
    for (const c of db.candidates.filter((x) => x.companyId === co.id && (x.interviews || []).length)) {
      const r = role(c.roleId); if (!r) continue;
      for (const iv of c.interviews) {
        if (iv.at && (new Date(iv.at) < from || new Date(iv.at) > to) && iv.status !== 'tbd') continue;
        rows.push({ ...iv, when: iv.at ? fmtIST(iv.at) : 'to be confirmed', gcal: gcalLink(r, c, iv), candidate: { id: c.id, name: c.name, phone: c.phone, waNumber: waNumber(c.phone), email: c.email, score: c.score, selfLink: `${BASE}/c/${c.token}`, hasResume: !!(c.resume || c.resumeUrl) }, role: { id: r.id, title: r.title } });
      }
    }
    rows.sort((a, b) => (a.at ? new Date(a.at).getTime() : 9e15) - (b.at ? new Date(b.at).getTime() : 9e15));
    return send(res, 200, rows);
  }
  // WhatsApp Cloud API (the hiring desk's business number): is it set up? No secrets are returned.
  if (m === 'GET' && p === '/api/wa/status') return send(res, 200, { configured: !!(WA.token && WA.phoneId) });
  // Send an approved WhatsApp template to a candidate from the business number. The token stays on the server.
  // Body: { template: 'hirewith_interview_invite', params: ['Asha', 'Content & SEO Lead', '…', 'https://…'] }
  if (m === 'POST' && (rg = p.match(/^\/api\/candidates\/(\w+)\/wa-template$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    if (!WA.token || !WA.phoneId) return send(res, 400, { error: 'WhatsApp Cloud API is not set up on the server (HIRING_WA_TOKEN, HIRING_WA_PHONE_ID)' });
    const to = waNumber(c.phone); if (!to) return send(res, 400, { error: 'no valid WhatsApp number on file' });
    const b = await body(req), tpl = String(b.template || '').trim();
    if (!/^[a-z0-9_]{1,512}$/.test(tpl)) return send(res, 400, { error: 'template name required' });
    const params = (Array.isArray(b.params) ? b.params : []).slice(0, 10).map((x) => String(x ?? '').replace(/\s*\n+\s*/g, ' ').slice(0, 900));
    let r;
    try { r = await waPost({ type: 'template', template: { name: tpl, language: { code: String(b.lang || WA.lang) }, components: params.length ? [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }] : [] } }, to); }
    catch (e) { r = { ok: false, msg: 'could not reach WhatsApp: ' + e.message }; }
    const msg = { id: id('m_'), companyId: co.id, candidateId: c.id, channel: 'whatsapp', to, subject: tpl, body: `[template ${tpl}] ${params.join(' | ')}`, ts: now(), status: r.ok ? 'sent' : 'failed', note: r.ok ? 'WhatsApp Cloud API template' : `${r.code || ''} ${r.msg || ''}`.trim().slice(0, 300) };
    db.messages.push(msg); c.history.push({ ts: now(), event: `WhatsApp template ${tpl} ${msg.status}` });
    save(); return send(res, r.ok ? 200 : 502, { status: msg.status, error: r.ok ? '' : msg.note });
  }
  if (m === 'POST' && (rg = p.match(/^\/api\/candidates\/(\w+)\/note$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    const b = await body(req); c.notes.push({ ts: now(), by: co.email, text: String(b.text || '').slice(0, 2000) }); save();
    return send(res, 200, pubCand(c));
  }
  if (m === 'DELETE' && (rg = p.match(/^\/api\/candidates\/(\w+)$/))) {
    const c = cand(rg[1]); if (!c) return send(res, 404, { error: 'not found' });
    await dropResume(c.id);
    db.candidates = db.candidates.filter((x) => x !== c); db.messages = db.messages.filter((x) => x.candidateId !== c.id); save();
    return send(res, 200, { ok: true });
  }
  if (m === 'GET' && p === '/api/outbox') return send(res, 200, mine(db.messages).slice(-200).reverse());
  return send(res, 404, { error: 'not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, BASE);
    if (handover) { // just deployed: make sure we serve, and change, the previous instance's latest data
      const writes = req.method !== 'GET' && req.method !== 'HEAD';
      if (writes || Date.now() - lastPull > 1000) await pullIfNewer();
      if (writes) { handover = false; console.log('Backup: handover complete, this instance now owns the data'); }
    }
    if (url.pathname.startsWith('/api/') || /^\/ics\/[a-f0-9]{40}\.ics$/.test(url.pathname)) return await api(req, res, url);
    const SECH = { ...SEC, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' };
    if (url.pathname === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(`User-agent: *\nAllow: /apply/\nDisallow: /c/\nDisallow: /api/\nSitemap: ${BASE}/sitemap.xml\n`); }
    if (url.pathname === '/sitemap.xml') {
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      return res.end(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${db.roles.filter((r) => r.status === 'open').map((r) => `<url><loc>${BASE}/apply/${r.slug}</loc><lastmod>${r.createdAt.slice(0, 10)}</lastmod></url>`).join('')}</urlset>`);
    }
    let ap;
    if ((ap = url.pathname.match(/^\/apply\/([\w-]+)$/))) { // server-render title, description and Google Jobs markup
      const r = db.roles.find((x) => x.slug === ap[1] && x.status === 'open');
      if (!r) { res.writeHead(410, SECH); return res.end('<!doctype html><meta charset="utf-8"><title>Role closed</title><p style="font:16px system-ui;padding:40px">This role is no longer open.</p>'); }
      const co = db.companies.find((c) => c.id === r.companyId), ld = JSON.stringify(jobLd(r)).replace(/</g, '\\u003c');
      const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
      const html = fs.readFileSync(path.join(PUB, 'apply.html'), 'utf8').replace('<title>Apply</title>', `<title>${esc(r.title)}, ${esc(pubName(r, co))}. Apply</title><meta name="description" content="${esc(String(r.form.description || '').slice(0, 150))}"><meta property="og:title" content="${esc(r.title)}, ${esc(pubName(r, co))}"><meta property="og:description" content="${esc(String(r.form.description || '').slice(0, 150))}"><meta property="og:url" content="${BASE}/apply/${r.slug}"><script type="application/ld+json">${ld}</script>`);
      res.writeHead(200, SECH); return res.end(html);
    }
    let f = url.pathname === '/' ? 'index.html' : url.pathname === '/pricing' ? 'pricing.html' : url.pathname === '/signup' ? 'index.html' : url.pathname === '/admin' ? 'admin.html' : /^\/apply\/[\w-]+$/.test(url.pathname) ? 'apply.html' : /^\/c\/\w+$/.test(url.pathname) ? 'candidate.html' : url.pathname.slice(1);
    const full = path.normalize(path.join(PUB, f));
    if (!full.startsWith(PUB + path.sep) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404, SEC); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', ...SEC, ...(f.startsWith('vendor/') ? { 'Cache-Control': 'public, max-age=604800' } : {}) });
    fs.createReadStream(full).pipe(res);
  } catch (e) { send(res, 500, { error: e.message }); }
});
// bind to localhost only; put behind HTTPS reverse proxy to expose to partner companies
restoreBackup().then(() => { loadDb(); server.listen(PORT, process.env.HOST || '127.0.0.1', () => {
  save();
  console.log(`Whhoohh Hiring on ${BASE}\nInvite code for new company accounts: ${db.invite}`);
}); }).catch((e) => { console.error(e.message); process.exit(1); });
