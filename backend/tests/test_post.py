"""The job post matches server.js; upload, posting log and LinkedIn (against a stand-in) work."""
import base64
import json
import shutil
import subprocess
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient

from test_api import account  # sets up the test database first
from test_apply import role_for

from app import sharing
from app.main import app
from app.post import share_kit

ROOT = Path(__file__).resolve().parents[2]

NODE = r"""
const fs = require('fs'), src = fs.readFileSync(process.argv[1], 'utf8').replace(/\r\n/g, '\n');
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to); if (a < 0 || b <= a) throw new Error('not found: ' + from); return src.slice(a, b); };
const line = (start) => src.split('\n').find((l) => l.startsWith(start));
const code = ['const norm = (s) => String(s || "").toLowerCase();', cut('function splitList(v)', 'function hasTerm'), line('const hardReqs ='), line('const PAY_RX ='), line('const pubName ='),
  line('const SOURCES ='), line('const sourceLinks ='), cut('function shareKit(r, co)', '// ---------- LinkedIn posting')].join('\n');
const shareKit = new Function('BASE', 'jdCheck', code + 'return shareKit')('https://x.test', () => 0);
let seed = 5; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
const pick = (l) => l[rnd(l.length)];
const cases = [];
for (let i = 0; i < 500; i++) {
  const form = {
    locations: pick(['', 'Pune', 'Hyderabad, Chennai']), mustHave: pick(['', 'SQL', 'python, C++, sales, excel']), niceToHave: pick(['', 'Tableau, AWS']),
    minYears: pick(['', '0', '2', '2.5']), maxYears: pick(['', '5']), headcount: pick(['', '1', '3', 'two']), workMode: pick(['', 'hybrid', 'remote']),
    publicName: pick(['', '', 'a finance startup']), hardRequirements: pick(['', 'CFA | FRM', 'B.Com\nNISM']), screeningQuestion: pick(['', 'Why?', 'Why?\nHow?']),
    description: Array.from({ length: rnd(9) }, () => pick(['Role Overview:', 'You will build reports. Pay is 9 LPA.', 'Key Responsibilities:', '- Write tests', 'Explain findings', 'What you need:', '- SQL', '- A degree', 'Immediate joiners only.', '', 'What We Offer:', 'x'.repeat(900)])).join('\n'),
  };
  const title = pick(['Data Analyst', 'Sales Executive (B2B)']);
  const journey = pick([[{ name: 'Applied' }, { name: 'Interview' }, { name: 'Hired' }, { name: 'Not moving forward' }], [{ name: 'Applied' }]]);
  const kit = shareKit({ slug: 's', title, form, journey }, { name: pick(['abc', 'Demo Co']) });
  const company = /Company: (.*)/.exec(kit.text)[1];
  cases.push({ title, form, journey, company, expected: { text: kit.text, url: kit.url, whatsapp: kit.whatsapp } });
}
process.stdout.write(JSON.stringify(cases));
"""


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node to compare with server.js")
def test_same_post_as_server_js():
    out = subprocess.run(["node", "-e", NODE, str(ROOT / "server.js")], capture_output=True, encoding="utf-8", check=False)
    assert out.returncode == 0, out.stderr[-2000:]
    cases = json.loads(out.stdout)
    assert len(cases) == 500
    for case in cases:
        name = case["form"]["publicName"] or case["company"]
        assert share_kit(case["title"], case["form"], case["journey"], name, "https://x.test/apply/s") == case["expected"], case["form"]


def test_upload_reads_a_file_and_needs_sign_in():
    company, _ = account()
    data = base64.b64encode(b"Job Title,Location,Skills,Budget\nAccountant,Mumbai,\"Tally, GST\",9 LPA\n").decode()
    read = company.post("/api/roles/from-jd", json={"name": "jd.csv", "data": data}).json()
    assert read["title"] == "Accountant" and read["form"]["mustHave"] == "Tally, GST" and "LPA" not in json.dumps(read["form"])
    assert "DOCX" in company.post("/api/roles/from-jd", json={"name": "a.doc", "data": data}).json()["error"]
    assert TestClient(app).post("/api/roles/from-jd", json={"text": "x" * 40}).status_code == 401


def test_post_text_and_posting_log():
    company, _ = account()
    role = role_for(company, salary="9 LPA", headcount="3")
    kit = company.post(f"/api/roles/{role['id']}/sharekit").json()
    assert kit["text"].endswith(kit["url"]) and "• Openings: 3" in kit["text"] and "LPA" not in kit["text"]
    assert kit["check"]["total"] == 7 and not kit["check"]["ok"] and any(i.get("optional") for i in kit["check"]["items"])
    url = f"/api/roles/{role['id']}/activity"
    company.post(url, json={"kind": "post", "portal": "Indeed", "title": "Posted on Indeed", "url": "javascript:alert(1)"})
    assert company.get(f"/api/roles/{role['id']}").json()["activity"][0]["url"] == ""
    stranger, _ = account()
    assert stranger.post(url, json={"kind": "post"}).status_code == 404
    assert stranger.post(f"/api/roles/{role['id']}/sharekit").status_code == 404


def test_linkedin_connect_and_publish(monkeypatch):
    company, _ = account()
    role = role_for(company)
    assert company.get("/api/linkedin/auth/status").json()["available"] is False
    assert company.get("/api/linkedin/auth/start").status_code == 400
    sent = []

    class Reply:
        def __init__(self, status, body, headers=None):
            self.status_code, self.body, self.headers = status, body, headers or {}

        def json(self):
            return self.body

    def post(url, **kw):
        if url.endswith("/accessToken"):
            return Reply(200, {"access_token": "tok-secret", "expires_in": 3600}) if kw["data"]["code"] == "good" else Reply(400, {})
        sent.append(kw)
        return Reply(201, {}, {"x-restli-id": "urn:li:share:42"})

    monkeypatch.setattr(sharing, "CLIENT_ID", "cid")
    monkeypatch.setattr(sharing, "CLIENT_SECRET", "sec")
    monkeypatch.setattr(sharing.httpx, "post", post)
    monkeypatch.setattr(sharing.httpx, "get", lambda url, **kw: Reply(200, {"sub": "abc", "name": "Test Recruiter"}))

    def state():
        go = company.get("/api/linkedin/auth/start", follow_redirects=False)
        return parse_qs(urlsplit(go.headers["location"]).query)["state"][0]

    other, _ = account()
    stolen = state()
    reply = other.get(f"/api/linkedin/auth/callback?state={stolen}&code=good", follow_redirects=False)
    assert reply.headers["location"] == "/?linkedin=failed"
    reply = company.get(f"/api/linkedin/auth/callback?state={state()}&code=good", follow_redirects=False)
    assert reply.headers["location"] == "/?linkedin=connected"
    status = company.get("/api/linkedin/auth/status")
    assert status.json()["name"] == "Test Recruiter" and "tok-secret" not in status.text

    publish = f"/api/roles/{role['id']}/linkedin-post"
    assert "only on this computer" in company.post(publish).json()["error"]
    monkeypatch.setattr(sharing, "LOCAL", False)
    done = company.post(publish)
    assert done.status_code == 200 and done.json()["activity"]["url"].endswith("urn:li:share:42/")
    assert sent[0]["json"]["specificContent"]["com.linkedin.ugc.ShareContent"]["shareCommentary"]["text"].endswith("?src=linkedin")
    company.post("/api/linkedin/auth/disconnect")
    assert company.post(publish).json()["error"] == "Connect LinkedIn first"
