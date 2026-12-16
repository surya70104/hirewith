"""The Account page: profile and logo, notifications, sessions, connected apps, data download."""
import base64
import json

from fastapi.testclient import TestClient

from test_api import account
from test_apply import application, role_for
from app import notify
from app.deps import throttle
from app.main import app

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 40


def data_url(raw: bytes, kind: str = "png") -> str:
    return f"data:image/{kind};base64," + base64.b64encode(raw).decode()


def apply(role, n=1, **extra):
    throttle.tries.clear()
    reply = TestClient(app).post(f"/api/public/apply/{role['slug']}", json=application(name=f"Person {n}", email=f"p{n}@example.test", phone=f"98765000{n:02d}", **extra))
    assert reply.status_code == 200, reply.text
    return reply


def test_profile_and_logo():
    company, _ = account()
    role = role_for(company)
    got = company.put("/api/account/profile", json={"name": "Acme Ltd", "phone": "+91 98765 43210", "website": "https://acme.test"}).json()
    assert got["name"] == "Acme Ltd" and got["phone"] == "+91 98765 43210"
    assert company.get("/api/me").json()["company"]["name"] == "Acme Ltd"
    for bad in ({"name": ""}, {"name": "A", "phone": "call me"}, {"name": "A", "website": "javascript:alert(1)"}):
        assert company.put("/api/account/profile", json=bad).status_code == 400

    assert company.put("/api/account/logo", json={"data": data_url(b"<svg onload=alert(1)>")}).status_code == 400  # not a picture
    assert company.put("/api/account/logo", json={"data": data_url(b"GIF89a" + b"\x00" * 20, "png")}).status_code == 400  # wrong bytes
    assert company.put("/api/account/logo", json={"data": data_url(PNG + b"\x00" * 200_000)}).status_code == 400  # too big
    assert company.get("/api/public/role/" + role["slug"]).json()["logo"] == ""
    done = company.put("/api/account/logo", json={"data": data_url(PNG)}).json()
    assert len(done["logo"]) == 8 and company.get("/api/me").json()["company"]["logo"] == done["logo"]
    assert "b64" not in company.get("/api/me").text  # the picture itself is not in every page load
    picture = TestClient(app).get(f"/api/public/logo/{company.get('/api/me').json()['company']['id']}")
    assert picture.status_code == 200 and picture.headers["content-type"] == "image/png" and picture.content == PNG
    assert picture.headers["x-content-type-options"] == "nosniff"
    assert company.get("/api/public/role/" + role["slug"]).json()["logo"].startswith("/api/public/logo/")
    # a role that hides the employer shows no logo
    company.put(f"/api/roles/{role['id']}", json={"form": {**role["form"], "publicName": "Confidential"}})
    assert company.get("/api/public/role/" + role["slug"]).json()["logo"] == ""
    assert company.delete("/api/account/logo").json()["logo"] == ""
    assert TestClient(app).get(f"/api/public/logo/{company.get('/api/me').json()['company']['id']}").status_code == 404


def test_demo_flag_is_off_unless_asked_for(monkeypatch):
    company, _ = account()
    assert company.get("/api/me").json()["demo"] is False
    monkeypatch.setenv("HIRING_DEMO", "1")
    assert company.get("/api/me").json()["demo"] is True


def test_sessions_list_and_sign_out():
    company, email = account()
    phone = TestClient(app, headers={"user-agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"})
    assert phone.post("/api/login", json={"email": email, "password": "password1"}).status_code == 200
    listed = company.get("/api/account/sessions").json()
    assert len(listed) == 2 and sum(1 for s in listed if s["current"]) == 1
    other = next(s for s in listed if not s["current"])
    assert other["device"] == "Chrome on Android" and other["signedInAt"].endswith("Z")

    stranger, _ = account()
    assert stranger.delete(f"/api/account/sessions/{other['id']}").status_code == 404  # not their session
    assert company.delete(f"/api/account/sessions/{other['id']}").json() == {"ok": True, "current": False}
    assert phone.get("/api/me").status_code == 401 and company.get("/api/me").status_code == 200

    again = TestClient(app)
    again.post("/api/login", json={"email": email, "password": "password1"})
    assert company.post("/api/account/sessions/sign-out-others").json() == {"signedOut": 1}
    assert again.get("/api/me").status_code == 401 and company.get("/api/me").status_code == 200
    mine = company.get("/api/account/sessions").json()
    assert company.delete(f"/api/account/sessions/{mine[0]['id']}").json()["current"] is True
    assert company.get("/api/me").status_code == 401


def test_download_my_data_has_no_secrets_and_only_my_data():
    company, _ = account()
    role = role_for(company)
    apply(role, 1)
    company.put("/api/settings", json={"telegramToken": "123456:SECRET-token", "telegramChat": "@my_channel"})
    stranger, _ = account()
    apply(role_for(stranger), 2)
    reply = company.get("/api/account/export")
    assert reply.headers["content-disposition"].startswith('attachment; filename="hirewith-data-')
    assert "SECRET-token" not in reply.text and '"token"' not in reply.text
    data = json.loads(reply.text)
    assert [c["name"] for c in data["candidates"]] == ["Person 1"] and len(data["roles"]) == 1
    assert data["resumes"][0]["name"] and "data" not in data["resumes"][0]
    assert "hash" not in reply.text and "salt" not in reply.text


def test_connected_apps_list(monkeypatch):
    company, _ = account()
    first = {c["id"]: c for c in company.get("/api/account/connections").json()}
    assert list(first) == ["linkedin", "google", "email", "whatsapp", "telegram"] and not any(c["connected"] for c in first.values())
    company.put("/api/settings", json={"waToken": "tok", "waPhoneId": "123", "waInterviewTemplate": "interview_invite_details", "telegramToken": "123456:abc", "telegramChat": "@chan_nel"})
    now = {c["id"]: c for c in company.get("/api/account/connections").json()}
    assert now["whatsapp"]["connected"] and "interview messages on" in now["whatsapp"]["detail"] and now["telegram"]["connected"]
    assert "tok" not in json.dumps(now) and "abc" not in json.dumps(now)


def test_notifications(monkeypatch):
    company, _ = account()
    role = role_for(company)
    assert company.get("/api/account").json()["notify"] == {"applicant": True, "question": True, "withdrew": False, "activity": False, "remindMe": True, "remindCandidates": True}
    sent = []
    monkeypatch.setattr(notify, "send_now", lambda company_id, subject, text: sent.append((subject, text)) or "sent")
    monkeypatch.setattr(notify.threading, "Timer", lambda delay, fn, args=(): type("T", (), {"start": lambda self: fn(*args)})())
    reply = apply(role, 1).json()
    assert len(sent) == 1 and sent[0][0].startswith("Hirewith: New applicant: Person 1")

    company.put("/api/account/notify", json={"applicant": False})
    apply(role, 2)
    assert len(sent) == 1  # switched off
    token = reply["link"].rsplit("/", 1)[1]
    throttle.tries.clear()
    assert TestClient(app).post(f"/api/public/cand/{token}/question", json={"q": "Is the role remote?"}).status_code == 200
    assert len([s for s in sent if "Question from" in s[0]]) == 1  # on by default
    company.put("/api/account/notify", json={"withdrew": True})
    assert TestClient(app).delete(f"/api/public/cand/{token}").status_code == 200
    assert len([s for s in sent if "withdrew" in s[0]]) == 1


def test_notification_test_needs_a_way_to_send(monkeypatch):
    company, _ = account()
    assert "Nothing is set up" in company.post("/api/account/notify/test").json()["error"]
    monkeypatch.setattr(notify, "send_now", lambda *a: "sent")
    assert company.post("/api/account/notify/test").json()["ok"] is True
    monkeypatch.setattr(notify, "send_now", lambda *a: "failed")
    assert "could not be sent" in company.post("/api/account/notify/test").json()["error"]
