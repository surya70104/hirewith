// FEAT-027: fill a new role from a job description file or pasted text.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 9600 + Math.floor(Math.random() * 50);
const B = `http://127.0.0.1:${PORT}`;
let proc, dir, ck;
async function call(u, b, cookie = ck) {
  const r = await fetch(B + u, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(b) });
  const sc = r.headers.get('set-cookie');
  return { s: r.status, j: await r.json().catch(() => ({})), ck: sc && sc.split(';')[0] };
}
// A zip with stored (uncompressed) entries, enough to stand in for .docx and .xlsx files.
function zip(files) {
  const locals = [], central = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt32LE(d.length, 18); l.writeUInt32LE(d.length, 22); l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    locals.push(l, n, d); central.push(c, n); off += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
const upload = (name, buf) => call('/api/roles/from-jd', { name, data: buf.toString('base64') });

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whjd-'));
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT, HIRING_INVITE: 'inv', HIRING_DATA: dir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  ck = (await call('/api/register', { name: 'Co', email: 'a@co.test', password: 'password1', invite: 'inv' }, null)).ck;
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const JD = `Junior Python Developer
Location: Hyderabad (Hybrid)
Experience: 1-3 years
Salary: 6 LPA
Openings: 2

Responsibilities:
• Build APIs
• Write tests. CTC up to 8 LPA for the right person

Must-have skills:
• Strong knowledge of Python
• REST APIs, SQL
• You enjoy explaining your work clearly to other people

Nice to have: Docker, AWS

Screening questions:
1. What is a list comprehension?
2. What is your current and expected CTC?`;

test('pasted text fills the form and leaves pay out', async () => {
  const { s, j } = await call('/api/roles/from-jd', { text: JD });
  assert.equal(s, 200);
  assert.equal(j.title, 'Junior Python Developer');
  assert.equal(j.form.locations, 'Hyderabad');
  assert.equal(j.form.workMode, 'hybrid');
  assert.equal(j.form.minYears, '1');
  assert.equal(j.form.maxYears, '3');
  assert.equal(j.form.headcount, '2');
  assert.equal(j.form.mustHave, 'Python, REST APIs, SQL');
  assert.equal(j.form.niceToHave, 'Docker, AWS');
  assert.match(j.form.description, /Build APIs[\s\S]*What you need:/);
  assert.doesNotMatch(j.form.description, /LPA|salary|CTC/i);
  assert.equal(j.form.salary, undefined);
  assert.match(j.form.screeningQuestion, /expected CTC/); // asking the applicant is allowed
  assert.ok(j.notes.some((n) => /Salary or budget/.test(n)));
});

test('certificates marked mandatory become hard requirements', async () => {
  const { j } = await call('/api/roles/from-jd', { text: 'Equity Dealer\nNISM Series VIII or NISM Series I is mandatory for this job.' });
  assert.equal(j.form.hardRequirements, 'NISM Series VIII | NISM Series I');
});

test('short "label:- value" lines and plain sentences are understood', async () => {
  const short = (await call('/api/roles/from-jd', { text: 'role:- developer\nexp min:- 2years\nskills:-python,java' })).j;
  assert.equal(short.title, 'developer');
  assert.equal(short.form.minYears, '2');
  assert.equal(short.form.mustHave, 'python, java');

  const said = (await call('/api/roles/from-jd', { text: 'developer and need to be atleast 2 yeaars of experience and must have skills such as python,java . Docker is a plus. Salary is 6 LPA.' })).j;
  assert.equal(said.title, 'Developer');
  assert.equal(said.form.minYears, '2');
  assert.equal(said.form.mustHave, 'python, java');
  assert.equal(said.form.niceToHave, 'Docker');
  assert.match(said.form.description, /Docker is a plus/);
  assert.doesNotMatch(said.form.description, /LPA/);

  const hi = (await call('/api/roles/from-jd', { text: 'Hi team,\nWe are hiring a Content Writer. Required skills are SEO and editing.\nThanks' })).j;
  assert.equal(hi.title, 'Content Writer');
});

test('a covering letter and company headings are not mistaken for the job', async () => {
  const letter = (await call('/api/roles/from-jd', { text: 'Harbourline Foods Private Limited\nSubject: Hiring request\nDear Team,\nWe are looking for an HR Recruiter to join us. Please do not publish this.\nKind regards,\nHead of HR' })).j;
  assert.equal(letter.title, 'HR Recruiter');
  assert.equal(letter.form.description, 'We are looking for an HR Recruiter to join us.');

  const formal = (await call('/api/roles/from-jd', { text: 'Job Title\tAnalyst\nLocation\tHyderabad, Telangana\nEssential Skills\nValuation\nExperience with tools used across our many finance teams\nDesirable\nCFA\nSelection Process\nTwo calls.' })).j;
  assert.equal(formal.form.locations, 'Hyderabad');
  assert.equal(formal.form.mustHave, 'Valuation');
  assert.equal(formal.form.niceToHave, 'CFA');
  assert.doesNotMatch(JSON.stringify(formal.form), /Two calls/);
});

// The labels the templates carry, read from the script that builds them.
const TEMPLATE = [...fs.readFileSync('tools/make-jd-templates.py', 'utf8').matchAll(/^    \("([^"]+)", "(\w+)"\),$/gm)].map((m) => ({ label: m[1], key: m[2] }));

test('the templates ask for every New role field except salary', () => {
  const page = fs.readFileSync('public/index.html', 'utf8');
  const line = page.split('\n').find((l) => l.startsWith('const FIELDS='));
  const keys = [...line.matchAll(/\['(\w+)',/g)].map((m) => m[1]).filter((k) => k !== 'salary');
  assert.deepEqual(TEMPLATE.map((f) => f.key).sort(), ['title', ...keys].sort());
});

test('a blank template fills nothing', async () => {
  for (const ext of ['docx', 'xlsx']) {
    const res = await fetch(`${B}/templates/job-description-template.${ext}`);
    assert.match(res.headers.get('content-type'), /officedocument/);
    const { j } = await upload('t.' + ext, Buffer.from(await res.arrayBuffer()));
    assert.deepEqual(j.filled, [], ext);
  }
  assert.deepEqual((await call('/api/roles/from-jd', { text: TEMPLATE.map((f) => f.label + ':-').join('\n') })).j.filled, []);
});

test('a filled template fills every field, typed beside the label or in the next column', async () => {
  const value = {
    title: 'Accounts Executive', description: 'You will keep our books accurate.', mustHave: 'Tally, GST', niceToHave: 'SAP',
    minYears: '2', maxYears: '4', locations: 'Hyderabad', workMode: 'hybrid', headcount: '3', hiringManager: 'Asha Rao',
    onBehalfOf: 'Partner Firm', publicName: 'A finance company', preferredCompanies: 'Acme, Globex', excludeTerms: 'freelancer',
    hardRequirements: 'B.Com | M.Com', knowledgeMin: '60', scoreWeights: 'must 25, knowledge 30', screeningQuestion: 'What is GST?',
    screeningRubric: 'tax; goods', assignmentQuestions: 'Reconcile the sheet', assignmentKeywords: 'ledger, bank',
    assignmentDueDays: '3', officeLocation: '12 Main Road, Hyderabad', introDetails: 'Your notice period', introTemplate: 'Hi {{firstName}},',
  };
  const typed = (await call('/api/roles/from-jd', { text: TEMPLATE.map((f) => `${f.label}:- ${value[f.key]}`).join('\n') })).j;
  const csv = TEMPLATE.map((f) => `"${f.label}","${value[f.key]}"`).join('\n');
  const sheet = (await upload('t.csv', Buffer.from(csv))).j;
  for (const j of [typed, sheet]) {
    assert.equal(j.title, value.title);
    // the description also gets the "What you need" list made from the must-haves
    assert.equal(j.form.description, value.description + '\n\nWhat you need:\n- ' + value.mustHave);
    for (const { key } of TEMPLATE.filter((f) => !['title', 'description'].includes(f.key))) assert.equal(j.form[key], value[key], key);
  }
});

test('Word, Excel and CSV files are read', async () => {
  const para = (t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const docx = zip({ 'word/document.xml': `<w:document>${['Job Title: Data Analyst', 'Location', 'Pune', 'Requirements', 'SQL', 'Excel'].map(para).join('')}</w:document>` });
  const d = (await upload('jd.docx', docx)).j;
  assert.equal(d.title, 'Data Analyst');
  assert.equal(d.form.locations, 'Pune');
  assert.equal(d.form.mustHave, 'SQL, Excel');

  const cell = (ref, t) => `<c r="${ref}" t="inlineStr"><is><t>${t}</t></is></c>`;
  const sheet = [['Job Title', 'QA Engineer'], ['Location', 'Chennai'], ['Must-have skills', 'Selenium, Java'], ['', 'API testing'], ['Budget', '900000']]
    .map(([a, b], i) => `<row>${a ? cell('A' + (i + 1), a) : ''}${cell('B' + (i + 1), b)}</row>`).join('');
  const x = (await upload('jd.xlsx', zip({ 'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>` }))).j;
  assert.equal(x.title, 'QA Engineer');
  assert.equal(x.form.mustHave, 'Selenium, Java, API testing');
  assert.doesNotMatch(JSON.stringify(x.form), /900000/);

  const c = (await upload('jd.csv', Buffer.from('Job Title,Location,Skills,Openings\r\nAccountant,Mumbai,"Tally, GST",3\r\n'))).j;
  assert.equal(c.title, 'Accountant');
  assert.equal(c.form.mustHave, 'Tally, GST');
  assert.equal(c.form.headcount, '3');
});

test('unreadable input gets a clear message, and sign-in is required', async () => {
  const old = await upload('jd.doc', Buffer.from('d0cf11e0a1b11ae1', 'hex'));
  assert.equal(old.s, 400);
  assert.match(old.j.error, /PDF, DOCX, XLSX/);
  assert.match((await upload('jd.xlsx', Buffer.from('PK not really a zip file'))).j.error, /Could not read/);
  assert.equal((await call('/api/roles/from-jd', { text: '' })).s, 400);
  assert.equal((await call('/api/roles/from-jd', { text: JD }, null)).s, 401);
});
