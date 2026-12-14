"""Interviews, calendar, sending, sourcing, import and the LinkedIn tracker."""
import time
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from test_api import account  # sets up the test database first
from test_apply import application, role_for

from app import messaging, sourcing
from app.core import hash_password  # noqa: F401
from app.db import Company, Session
from app.deps import throttle
from app.main import app


def paid():
    """An account on a plan that includes the copilot and WhatsApp."""
    client, email = account()
    with Session() as db:
        db.query(Company).filter(Company.email == email).update({"plan": "growth"})
        db.commit()
    return client


def applicant(company, role):
    throttle.tries.clear()
    reply = TestClient(app).post(f"/api/public/apply/{role['slug']}", json=application())
    assert reply.status_code == 200, reply.text
    return company.get(f"/api/roles/{role['id']}").json()["candidates"][0]


def test_interviews_calendar_and_feed():
    company, _ = account()
    role = role_for(company)
    person = applicant(company, role)
    base = f"/api/candidates/{person['id']}/interviews"
    soon = (datetime.now(timezone.utc) + timedelta(days=2)).replace(hour=5, minute=30, second=0, microsecond=0).isoformat()
    made = company.post(base, json={"at": soon, "mode": "online", "link": "https://meet.example.test/x", "rating": 9}).json()["interview"]
    assert made["status"] == "scheduled" and made["rating"] is None
    listed = company.get("/api/interviews").json()
    assert listed[0]["when"].endswith("11:00 AM IST") and "Join here: https://meet.example.test/x" in listed[0]["message"]
    assert "calendar.google.com" in listed[0]["gcal"]
    assert company.put(f"{base}/{made['id']}", json={"status": "done", "rating": 4}).json()["interview"]["rating"] == 4

    task = company.post("/api/tasks", json={"title": "Call client", "at": soon, "minutes": 9999, "roleId": role["id"]}).json()
    assert task["minutes"] == 600
    items = company.get("/api/calendar", params={"from": datetime.now(timezone.utc).isoformat()}).json()["items"]
    assert {"interview", "task"} <= {i["kind"] for i in items}
    assert company.get("/api/calendar", params={"from": "2026-01-01T00:00:00Z", "to": "2026-12-31T00:00:00Z"}).status_code == 400

    stranger, _ = account()
    assert stranger.post(base, json={}).status_code == 404 and stranger.put(f"/api/tasks/{task['id']}", json={}).status_code == 404
    feed = company.get("/api/interviews/feed").json()["url"]
    text = TestClient(app).get(feed[feed.index("/ics/"):]).text
    assert "BEGIN:VEVENT" in text and "Interview: Asha" in text
    company.post("/api/interviews/feed")
    assert TestClient(app).get(feed[feed.index("/ics/"):]).status_code == 404
    assert company.delete(f"{base}/{made['id']}").status_code == 200


def test_settings_hide_keys_and_messages_are_sent(monkeypatch):
    company = paid()
    saved = company.put("/api/settings", json={"resendKey": "re_secret_key_123", "fromEmail": "hr@co.test", "waToken": "wa-token-xyz", "waPhoneId": "55"})
    assert "re_secret_key_123" not in saved.text and saved.json()["settings"]["resendKey"].endswith("123")
    company.put("/api/settings", json={"resendKey": saved.json()["settings"]["resendKey"], "fromEmail": "jobs@co.test"})
    sent = []

    class Reply:
        status_code, text = 200, ""

        def json(self):
            return {}

    monkeypatch.setattr(messaging.httpx, "post", lambda url, **kw: sent.append((url, kw)) or Reply())
    role = role_for(company)
    applicant(company, role)
    assert {m["status"] for m in company.get("/api/outbox").json()} == {"sent"}
    email = next(kw for url, kw in sent if "resend" in url)
    assert email["headers"]["Authorization"] == "Bearer re_secret_key_123" and email["json"]["from"] == "jobs@co.test"

    preview = company.post(f"/api/roles/{role['id']}/invite-talk", json={"preview": True}).json()
    assert preview["count"] == 1 and "next step" in preview["samples"][0]["subject"]
    assert company.post(f"/api/roles/{role['id']}/invite-talk", json={}).json() == {"sent": 1, "failed": 0, "left": 0}
    assert company.post(f"/api/roles/{role['id']}/invite-talk", json={"preview": True}).json()["count"] == 0

    person = company.get(f"/api/roles/{role['id']}").json()["candidates"][0]
    assert "not set up" in company.post(f"/api/candidates/{person['id']}/wa-template", json={"template": "hello"}).json()["error"]
    bare, _ = account()
    other = role_for(bare)
    assert "email sender" in bare.post(f"/api/roles/{other['id']}/invite-talk", json={}).json()["error"]


def test_import_sourcing_queue_and_agent(monkeypatch):
    company = paid()
    role = role_for(company)
    url = f"/api/roles/{role['id']}"
    rows = [{"name": "Imp One", "email": "one@x.test", "skills": "SQL, Excel", "location": "Pune"}, {"name": "Imp One", "email": "ONE@x.test"}]
    assert company.post(url + "/import", json={"candidates": rows}).json() == {"added": 1, "duplicates": 1}
    linked = company.post(url + "/linkedin-applicants", json={"applicants": [{"First Name": "Li", "Last Name": "Person", "Email Address": "li@x.test",
                          "Profile URL": "https://www.linkedin.com/in/li-person?x=1"}, {"Headline": "no name"}]}).json()
    assert len(linked["added"]) == 1 and len(linked["duplicates"]) == 1
    got = company.post(url + "/capture", json={"portal": "naukri", "profiles": [{"name": "Sourced Sam", "skills": "SQL, Excel", "location": "Pune",
                       "profileUrl": "https://www.linkedin.com/in/sam"}]}).json()["added"][0]
    queue = company.get("/api/outreach").json()
    assert queue["items"][0]["name"] == "Sourced Sam" and not queue["items"][0]["approved"] and "quick chat" in queue["items"][0]["draft"]
    assert company.post(f"/api/candidates/{got['id']}/outreach-sent", json={}).status_code == 403
    company.post(f"/api/candidates/{got['id']}/approve-outreach")
    assert company.post(f"/api/candidates/{got['id']}/outreach-sent", json={}).status_code == 200
    assert company.get("/api/outreach").json()["sentToday"] == 1
    assert any(s["portal"] == "google" for s in company.get(url + "/portals").json())

    free, _ = account()
    assert free.post(f"/api/roles/{role_for(free)['id']}/capture", json={"profiles": []}).status_code == 402

    assert company.post(url + "/agent").status_code == 400  # nothing enabled
    saved = company.put(url + "/sourcing", json={"sources": [{"type": "feed", "name": "ats", "url": "https://127.0.0.1/x", "bearer": "zq-feed-secret", "enabled": True}],
                                               "agent": {"target": 3, "minScore": 10, "maxRounds": 1}})
    assert "zq-feed-secret" not in saved.text

    def run_and_wait():
        run = company.post(url + "/agent").json()
        for _ in range(100):
            found = next(r for r in company.get(url + "/sourcing").json()["runs"] if r["id"] == run["id"])
            if found["status"] != "running":
                return found
            time.sleep(0.05)
        raise AssertionError("agent did not finish")

    assert any("public https" in line for line in run_and_wait()["log"])  # its own network is refused
    monkeypatch.setattr(sourcing, "fetch", lambda role, source, page: [{"name": "Feed Fay", "skills": "SQL", "externalId": "ats:1"}])
    done = run_and_wait()
    assert done["found"] == 1 and done["status"] in ("finished", "target reached")


def test_linkedin_tracker_limits_and_api_key(monkeypatch):
    company = paid()
    role = role_for(company)
    url = f"/api/roles/{role['id']}"
    people = company.post(url + "/capture", json={"profiles": [{"name": f"P{i}", "skills": "SQL, Excel", "location": "Pune",
                          "profileUrl": f"https://www.linkedin.com/in/p{i}"} for i in range(2)]}).json()["added"]
    company.put("/api/linkedin/settings", json={"invitesDay": 1})
    monkeypatch.setenv("LI_TEST_WINDOW", "closed")
    first, second = (f"/api/candidates/{p['id']}/linkedin" for p in people)
    assert company.post(first, json={"event": "invited"}).status_code == 425
    monkeypatch.setenv("LI_TEST_WINDOW", "open")
    assert company.post(first, json={"event": "invited"}).status_code == 200
    assert company.post(second, json={"event": "invited"}).status_code == 429
    assert company.post(second, json={"event": "invited", "already": True}).status_code == 200
    assert company.post(first, json={"event": "greeted"}).status_code == 409
    company.post(first, json={"event": "accepted"})
    plan = company.get("/api/linkedin/plan").json()
    assert plan["toGreet"][0]["greeting"].startswith("Hi P0") and plan["usage"]["invitesToday"] == 2
    assert company.post(first, json={"event": "greeted"}).status_code == 200
    assert company.put("/api/linkedin/settings", json={"invitesDay": 999, "paused": True}).json()["limits"]["invitesDay"] == 25

    key = company.post("/api/apikey").json()["apiKey"]
    agent = TestClient(app)
    auth = {"Authorization": "Bearer " + key}
    assert agent.get("/api/roles", headers=auth).status_code == 200
    assert agent.post("/api/password", json={"old": "password1", "next": "password2"}, headers=auth).status_code == 401
    assert agent.post("/api/apikey", headers=auth).status_code == 401
    assert agent.get("/api/roles", headers={"Authorization": "Bearer wh_" + "0" * 40}).status_code == 401
