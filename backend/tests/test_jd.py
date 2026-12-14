"""The Python job-description reader and server.js must agree, on text and on real files."""
import base64
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app.jdreader import file_text, role_from_text  # noqa: E402

NODE = r"""
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const src = fs.readFileSync(process.argv[1], 'utf8').replace(/\r\n/g, '\n');
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to); if (a < 0 || b <= a) throw new Error('not found: ' + from); return src.slice(a, b); };
const code = cut('function splitList(v)', 'function hasTerm') + cut('// One file out of a zip', 'const resUrl =');
const { jdFileText, roleFromText } = new Function('zlib', code + 'return { jdFileText, roleFromText }')(zlib);
let seed = 11; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
const pick = (l) => l[rnd(l.length)];
const lines = ['Job Title: Data Analyst', 'role:- developer', 'Position - QA Engineer', 'Senior Sales Executive', 'Acme Technologies Private Limited', 'Subject: Hiring request',
  'Dear Team,', 'Hi all,', 'Kind regards,', 'Location', 'Location: Hyderabad, Telangana (Hybrid)', 'Work Mode: Office', 'Experience: 2 to 4 years', 'exp min:- 2years', 'atleast 3 yeaars of experience',
  'Experience', 'Fresher', '5', 'Responsibilities:', 'Key Responsibilities', '• Build and test APIs', '- Write reports', '1. Explain findings', 'What you will do', 'About Us', 'We make software.',
  'Must-have skills:', 'Skills:-python,java', 'Strong knowledge of Python, SQL and Git', 'Experience building REST APIs with many large teams', 'Good to have', 'Docker, AWS',
  'Nice to have: Tableau', 'Salary: 6 LPA', 'Pay is Rs. 8,00,000 per annum. Write tests.', 'Budget - 9 lakhs', 'Openings: 3', 'We have 2 openings.', 'Screening questions:', 'What is a join?',
  'Answer rubric', 'tables; matching', 'Hard requirements', 'CFA or FRM', 'NISM Series VIII certification is mandatory.', 'Office location: 12 Main Road, Pune', 'Hiring manager:',
  'Intro message template:-', 'Hi {{firstName}},', 'Thanks,', 'Assignment', 'Reconcile the sheet', 'Selection Process', 'Two calls.', 'Our role is remote and you should know Excel.',
  'We are looking for an HR Recruiter to join us.', 'developer and need to be atleast 2 years of experience and must have skills such as python,java .', 'Docker is a plus.', 'Job Title\tAnalyst', 'Vacancies | 4', ''];
const cases = [];
for (let i = 0; i < 1500; i++) {
  const text = Array.from({ length: 1 + rnd(12) }, () => pick(lines)).join(pick(['\n', '\n', '\n', ' ']));
  cases.push({ text, expected: roleFromText(text) });
}
const files = [];
for (const dir of process.argv.slice(2)) {
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir)) {
    if (!/\.(docx|xlsx|csv|txt)$/.test(name)) continue;
    const data = fs.readFileSync(path.join(dir, name)).toString('base64');
    const text = jdFileText({ name, data });
    files.push({ name, data, text, expected: roleFromText(text) });
  }
}
process.stdout.write(JSON.stringify({ cases, files }));
"""


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node to compare with server.js")
def test_same_reading_as_server_js():
    folders = [str(ROOT / "public" / "templates"), r"D:\Local_Drive_Data\Job Descriptions"]
    out = subprocess.run(["node", "-e", NODE, str(ROOT / "server.js"), *folders], capture_output=True, encoding="utf-8", check=False)
    assert out.returncode == 0, out.stderr[-2000:]
    result = json.loads(out.stdout)
    for case in result["cases"]:
        assert role_from_text(case["text"]) == case["expected"], case["text"]
    assert len(result["files"]) >= 2
    for f in result["files"]:
        assert file_text(f["name"], f["data"]) == f["text"], f["name"]
        assert role_from_text(f["text"]) == f["expected"], f["name"]


def test_unreadable_files_are_explained():
    for name, data, message in (("a.doc", b"\xd0\xcf\x11\xe0", "PDF, DOCX, XLSX"), ("a.xlsx", b"PK not a zip", "Could not read"), ("a.txt", b"", "empty")):
        with pytest.raises(ValueError, match=message):
            file_text(name, base64.b64encode(data).decode())
