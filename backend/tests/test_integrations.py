"""Telegram posts and candidate export, against stand-ins for Telegram and Google."""
import csv
import io
from urllib.parse import parse_qs, urlsplit

from test_api import account  # sets up the test database first
from test_apply import application, role_for
from test_stage5 import applicant

from app import google, telegram


class Reply:
    def __init__(self, status=200, body=None):
        self.status_code, self.body = status, body or {}

    def json(self):
        return self.body


def test_telegram_test_and_post(monkeypatch):
    company, _ = account()
    role = role_for(company)
    assert "Save the bot token" in company.post("/api/settings/telegram/test").json()["error"]
    saved = company.put("/api/settings", json={"telegramToken": "123456:SECRET-token", "telegramChat": "@my_channel"})
    assert "SECRET-token" not in saved.text and company.get("/api/telegram/status").json() == {"configured": True}

    sent = []
    monkeypatch.setattr(telegram.httpx, "post", lambda url, **kw: sent.append((url, kw["json"])) or Reply(body={"ok": True, "result": {"message_id": 7}}))
    assert company.post("/api/settings/telegram/test").json() == {"ok": True}
    assert sent[-1][0].endswith("/bot123456:SECRET-token/sendMessage") and sent[-1][1]["chat_id"] == "@my_channel"

    assert "only on this computer" in company.post(f"/api/roles/{role['id']}/telegram-post").json()["error"]  # localhost
    monkeypatch.setattr(telegram, "LOCAL", False)
    done = company.post(f"/api/roles/{role['id']}/telegram-post").json()
    assert done["activity"]["url"] == "https://t.me/my_channel/7" and "?src=telegram" in sent[-1][1]["text"]

    monkeypatch.setattr(telegram.httpx, "post", lambda url, **kw: Reply(403, {"ok": False, "description": "Forbidden: bot is not a member of the channel chat"}))
    failed = company.post("/api/settings/telegram/test").json()["error"]
    assert "not a member" in failed and "SECRET-token" not in failed
    company.put("/api/settings", json={"telegramChat": "not a channel"})
    assert company.get("/api/telegram/status").json() == {"configured": False}


def test_csv_download_is_safe_text():
    company, _ = account()
    role = role_for(company)
    applicant(company, role)
    from fastapi.testclient import TestClient
    from app.main import app
    TestClient(app).post(f"/api/public/apply/{role['slug']}", json=application(name="=HYPERLINK(\"http://x\")", email="evil@example.test"))
    reply = company.get(f"/api/roles/{role['id']}/export.csv")
    assert reply.headers["content-disposition"].endswith('-candidates.csv"') and reply.content.startswith(b"\xef\xbb\xbf")
    rows = list(csv.reader(io.StringIO(reply.text.lstrip("﻿"))))
    assert rows[0][:3] == ["Name", "Email", "Phone"] and len(rows) == 3
    assert "'=HYPERLINK" in rows[1][0] + rows[2][0]  # never a formula
    stranger, _ = account()
    assert stranger.get(f"/api/roles/{role['id']}/export.csv").status_code == 404


def test_export_to_google_sheets(monkeypatch):
    company, _ = account()
    role = role_for(company)
    applicant(company, role)
    assert "Connect Google" in company.post(f"/api/roles/{role['id']}/export/sheets").json()["error"]

    monkeypatch.setenv("HIRING_GOOGLE_CLIENT_ID", "id")
    monkeypatch.setenv("HIRING_GOOGLE_CLIENT_SECRET", "secret")
    scope = {"value": google.SCOPE}
    calls = []

    def post(url, **kw):
        calls.append((url, kw.get("json")))
        if url == google.TOKEN:
            return Reply(body={"refresh_token": "rt", "access_token": "at", "scope": scope["value"]})
        return Reply(body={"spreadsheetId": "sheet1", "spreadsheetUrl": "https://docs.google.com/spreadsheets/d/sheet1/edit"})

    monkeypatch.setattr(google.httpx, "post", post)
    monkeypatch.setattr(google.httpx, "get", lambda url, **kw: Reply(body={"email": "hr@co.test"}))
    monkeypatch.setattr(google.httpx, "put", lambda url, **kw: calls.append((url, kw["json"], kw["params"])) or Reply())
    state = parse_qs(urlsplit(company.get("/api/google/auth/start", follow_redirects=False).headers["location"]).query)["state"][0]
    company.get(f"/api/google/callback?state={state}&code=x", follow_redirects=False)

    done = company.post(f"/api/roles/{role['id']}/export/sheets").json()
    assert done == {"url": "https://docs.google.com/spreadsheets/d/sheet1/edit"}
    url, body, params = calls[-1]
    assert url.endswith("/sheet1/values/A1") and params == {"valueInputOption": "RAW"} and body["values"][0][0] == "Name" and body["values"][1][0] == "Asha"

    scope["value"] = "openid email https://www.googleapis.com/auth/calendar.events"  # connected before this permission was asked for
    google.grants.clear()
    assert "allow Google Sheets" in company.post(f"/api/roles/{role['id']}/export/sheets").json()["error"]


def test_delete_several_candidates_only_your_own():
    company, _ = account()
    role = role_for(company)
    from fastapi.testclient import TestClient
    from app.main import app
    from app.deps import throttle

    def apply(co, rl, n):
        throttle.tries.clear()
        assert TestClient(app).post(f"/api/public/apply/{rl['slug']}", json=application(name=f"Person {n}", email=f"p{n}@example.test", phone=f"98765000{n:02d}")).status_code == 200

    for n in (1, 2, 3):
        apply(company, role, n)
    stranger, _ = account()
    stranger_role = role_for(stranger)
    apply(stranger, stranger_role, 9)
    mine = company.get(f"/api/roles/{role['id']}").json()["candidates"]
    ids = [c["id"] for c in mine[:2]]
    theirs = stranger.get(f"/api/roles/{stranger_role['id']}").json()["candidates"][0]
    their_id = theirs["id"]
    done = company.post("/api/candidates/delete", json={"ids": ids + [their_id, "nope"]}).json()
    assert sorted(done["deleted"]) == sorted(ids)  # the stranger's candidate is not touched
    left = [c["id"] for c in company.get(f"/api/roles/{role['id']}").json()["candidates"]]
    assert not set(ids) & set(left) and len(left) == 1
    assert len(stranger.get(f"/api/roles/{stranger_role['id']}").json()["candidates"]) == 1
