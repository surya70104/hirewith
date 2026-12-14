"""Pricing, request access, the staff console, sealed keys, and moving and backing up data."""
import json
import shutil
import subprocess

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from test_api import account  # sets up the test database first

import backup
import from_backup
from app import db as database_module
from app.db import CompanySettings, Session
from app.deps import throttle
from app.main import app
from app.vault import seal, unseal

ADMIN = {"X-Admin-Key": "admin-test-key"}


@pytest.fixture(autouse=True)
def settings(monkeypatch):
    monkeypatch.setenv("HIRING_ADMIN_KEY", "admin-test-key")
    throttle.tries.clear()


def test_request_access_and_invite():
    visitor = TestClient(app)
    assert [p["id"] for p in visitor.get("/api/public/plans").json()] == ["free", "perhire", "growth", "agency"]
    assert visitor.post("/api/public/request-access", json={"company": "New"}).status_code == 400
    assert visitor.post("/api/public/request-access", json={"company": "New Co", "name": "N", "email": "N@new.test", "plan": "growth"}).json() == {"ok": True}
    assert visitor.get("/api/admin/requests").status_code == 403
    assert visitor.get("/api/admin/requests", headers=ADMIN).json()[0]["email"] == "n@new.test"

    invite = visitor.post("/api/admin/invites", json={"plan": "growth", "note": "New Co", "days": "7"}, headers=ADMIN).json()
    assert invite["link"].endswith("/signup?code=" + invite["code"])
    company, email = account(invite["code"])
    assert company.get("/api/me").json()["usage"]["plan"] == "growth"
    assert visitor.get("/api/admin/invites", headers=ADMIN).json()[0]["usedBy"] == email
    throttle.tries.clear()
    again = visitor.post("/api/register", json={"name": "X", "email": "x@x.test", "password": "password1", "invite": invite["code"]})
    assert again.status_code == 403


def test_console(monkeypatch):
    company, email = account()
    visitor = TestClient(app)
    assert visitor.post("/api/admin/plan", json={"email": email, "plan": "gold"}, headers=ADMIN).status_code == 400
    assert visitor.post("/api/admin/plan", json={"email": email, "plan": "agency"}, headers=ADMIN).json()["dueThisMonthInr"] == 9999
    assert visitor.get("/api/admin/plan-log", headers=ADMIN).json()[0]["to"] == "agency"
    assert any(c["email"] == email and c["plan"] == "agency" for c in visitor.get("/api/admin/summary", headers=ADMIN).json())
    assert visitor.get("/api/admin/calendar", headers=ADMIN).status_code == 200
    assert "alerts" in visitor.get("/api/admin/alerts", headers=ADMIN).json()
    assert visitor.post("/api/admin/open-as", json={"email": email, "reason": "support"}, headers=ADMIN).status_code == 200
    assert visitor.get("/api/me").json()["company"]["email"] == email

    for _ in range(8):
        assert TestClient(app).get("/api/admin/summary", headers={"X-Admin-Key": "wrong"}).status_code == 403
    assert TestClient(app).get("/api/admin/summary", headers=ADMIN).status_code == 429  # guessing is stopped
    throttle.tries.clear()
    monkeypatch.delenv("HIRING_ADMIN_KEY")
    assert TestClient(app).get("/api/admin/summary", headers={"X-Admin-Key": ""}).status_code == 403  # no key set: off


def test_saved_keys_are_sealed(monkeypatch):
    monkeypatch.setenv("HIRING_SECRET_KEY", "a long test secret")
    company, _ = account()
    reply = company.put("/api/settings", json={"resendKey": "re_plain_123", "fromEmail": "a@b.test"}).json()
    assert reply["settings"]["resendKey"].endswith("123")
    feed = company.get("/api/interviews/feed").json()["url"]
    assert TestClient(app).get(feed[feed.index("/ics/"):]).status_code == 200
    me = company.get("/api/me").json()["company"]["id"]
    with Session() as db:
        stored = db.get(CompanySettings, me).data
    assert "re_plain_123" not in json.dumps(stored) and stored["resendKey"].startswith("enc:") and stored["fromEmail"] == "a@b.test"
    assert unseal(stored["resendKey"]) == "re_plain_123"
    monkeypatch.setenv("HIRING_SECRET_KEY", "another secret")
    assert unseal(stored["resendKey"]) == "" and seal("") == ""


def test_big_requests_are_refused():
    visitor = TestClient(app)
    reply = visitor.post("/api/login", content=b"x" * 10_000_001, headers={"Content-Type": "application/json"})
    assert reply.status_code == 413


@pytest.mark.skipif(not shutil.which("node"), reason="node writes the old app's format")
def test_reading_the_old_apps_backup(tmp_path):
    # encrypt exactly as server.js does
    script = """
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const key = crypto.scryptSync('pass phrase', 'whhoohh-hiring-backup', 32), dir = process.argv[1];
const enc = (text) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]); };
fs.mkdirSync(path.join(dir, 'resumes'));
fs.writeFileSync(path.join(dir, 'db.enc'), enc(JSON.stringify({ candidates: [{ id: 'c_1', name: 'Ünï' }] })));
fs.writeFileSync(path.join(dir, 'resumes', 'c_1.enc'), enc(Buffer.from('%PDF resume').toString('base64')));
"""
    subprocess.run(["node", "-e", script, str(tmp_path)], check=True)
    assert from_backup.main(str(tmp_path), str(tmp_path / "out"), "pass phrase") == (1, 1)
    assert (tmp_path / "out" / "resumes" / "c_1").read_bytes() == b"%PDF resume"
    assert json.loads((tmp_path / "out" / "db.json").read_text(encoding="utf-8"))["candidates"][0]["name"] == "Ünï"


def test_backup_and_restore(tmp_path, monkeypatch):
    monkeypatch.setenv("HIRING_SECRET_KEY", "a long test secret")
    company, email = account()
    file = str(tmp_path / "all.bak")
    saved = backup.save(file)
    assert saved > 0 and email not in (tmp_path / "all.bak").read_text()
    with pytest.raises(SystemExit):
        backup.load(file)  # never on top of existing data
    empty = create_engine(f"sqlite:///{(tmp_path / 'new.db').as_posix()}")
    database_module.Base.metadata.create_all(empty)
    monkeypatch.setattr(backup, "engine", empty)
    assert backup.load(file) == saved


