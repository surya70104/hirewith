"""Interview reminders, the duplicate finder, and the message that goes when a candidate changes stage."""
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import select

from test_api import account
from test_apply import application, role_for
from app import notify, reminders
from app.db import Candidate, Message, Session
from app.deps import throttle
from app.main import app


class Reply:
    status_code = 200
    text = ""

    def json(self):
        return {}


def apply(role, n=1, **extra):
    throttle.tries.clear()
    fields = {"name": f"Person {n}", "email": f"p{n}@example.test", "phone": f"98765000{n:02d}", **extra}
    assert TestClient(app).post(f"/api/public/apply/{role['slug']}", json=application(**fields)).status_code == 200


def people(company, role):
    return company.get(f"/api/roles/{role['id']}").json()["candidates"]


def messages(candidate_id):
    with Session() as db:
        return [m.data for m in db.scalars(select(Message).where(Message.candidate_id == candidate_id))]


def booked(monkeypatch, hours_ahead=30, send=True):
    """A company with email sending set up, one candidate, and one interview that is (or is not) sent."""
    company, _ = account()
    role = role_for(company)
    apply(role)
    candidate = people(company, role)[0]
    company.put("/api/settings", json={"resendKey": "re_key", "fromEmail": "hr@co.test"})
    monkeypatch.setattr("app.messaging.httpx.post", lambda *a, **k: Reply())
    at = (datetime.now(timezone.utc) + timedelta(hours=hours_ahead)).replace(microsecond=0)
    made = company.post(f"/api/candidates/{candidate['id']}/interviews", json={"at": at.isoformat(), "mode": "online", "link": "https://meet.google.com/abc-defg-hij"}).json()
    iv = made["interview"]
    if send:
        assert company.post(f"/api/candidates/{candidate['id']}/interviews/{iv['id']}/send", json={"channels": ["email"]}).status_code == 200
    return company, role, candidate, iv, at


def test_reminders_go_a_day_and_an_hour_before_and_only_once(monkeypatch):
    told = []
    monkeypatch.setattr(notify, "send_now", lambda company_id, subject, text: told.append(subject) or "sent")
    company, role, candidate, iv, at = booked(monkeypatch)
    sent_before = len(messages(candidate["id"]))

    assert reminders.run_once(at - timedelta(hours=30)) == 0  # too early
    assert reminders.run_once(at - timedelta(hours=23)) == 1
    day = [m for m in messages(candidate["id"]) if m["subject"].startswith("Reminder:")]
    assert len(day) == 1 and day[0]["to"] == "p1@example.test" and "a reminder: your interview" in day[0]["body"] and len(messages(candidate["id"])) > sent_before
    assert told and "tomorrow" in told[-1]
    assert reminders.run_once(at - timedelta(hours=22)) == 0  # never twice

    assert reminders.run_once(at - timedelta(minutes=50)) == 1
    assert "in about an hour" in told[-1] and len([m for m in messages(candidate["id"]) if m["subject"].startswith("Reminder:")]) == 2
    assert reminders.run_once(at - timedelta(minutes=10)) == 0
    assert reminders.run_once(at + timedelta(minutes=5)) == 0  # after the start, nothing is sent late


def test_no_reminder_until_send_is_clicked_and_none_after_a_time_change(monkeypatch):
    monkeypatch.setattr(notify, "send_now", lambda *a: "sent")
    company, role, candidate, iv, at = booked(monkeypatch, send=False)
    assert reminders.run_once(at - timedelta(hours=23)) == 0 and reminders.run_once(at - timedelta(minutes=50)) == 0  # nobody was told yet
    assert not [m for m in messages(candidate["id"]) if m["subject"].startswith("Reminder:")]

    company.post(f"/api/candidates/{candidate['id']}/interviews/{iv['id']}/send", json={"channels": ["email"]})
    later = (at + timedelta(days=1)).replace(microsecond=0)
    company.put(f"/api/candidates/{candidate['id']}/interviews/{iv['id']}", json={"at": later.isoformat()})  # new time, candidate not told yet
    assert reminders.run_once(later - timedelta(hours=23)) == 0
    company.post(f"/api/candidates/{candidate['id']}/interviews/{iv['id']}/send", json={"channels": ["email"]})
    assert reminders.run_once(later - timedelta(hours=23)) == 1


def test_reminders_can_be_switched_off_and_a_late_send_skips_the_day_reminder(monkeypatch):
    told = []
    monkeypatch.setattr(notify, "send_now", lambda company_id, subject, text: told.append(subject) or "sent")
    company, role, candidate, iv, at = booked(monkeypatch, hours_ahead=5)  # sent only five hours ahead
    assert reminders.run_once(at - timedelta(hours=4)) == 0  # a day-before reminder would be silly
    company.put("/api/account/notify", json={"remindCandidates": False})
    assert reminders.run_once(at - timedelta(minutes=50)) == 1
    assert not [m for m in messages(candidate["id"]) if m["subject"].startswith("Reminder:")] and len(told) == 1  # the company still hears
    company.put("/api/account/notify", json={"remindMe": False})
    assert company.get("/api/account").json()["notify"]["remindMe"] is False


def test_duplicates_by_email_and_phone_across_roles(monkeypatch):
    company, _ = account()
    first = role_for(company)
    apply(first, 1, email="Asha.K+jobs@gmail.com", phone="+91 98765 43210")
    apply(first, 2, email="ashak@googlemail.com", phone="99999 00002")  # the same mailbox with dots and a tag removed
    apply(first, 3, email="other@example.test", phone="098765 43210")  # the same phone
    apply(first, 4, email="nobody@example.test", phone="88888 00004")
    company.put(f"/api/roles/{first['id']}", json={"status": "closed"})
    second = role_for(company)
    apply(second, 5, email="ASHAK@gmail.com", phone="77777 00005")

    data = company.get(f"/api/roles/{first['id']}").json()
    names = {c["name"]: c["id"] for c in data["candidates"]}
    found = data["dupes"]
    p1 = {d["name"]: d["by"] for d in found[names["Person 1"]]}
    assert p1 == {"Person 2": ["email"], "Person 3": ["phone"], "Person 5": ["email"]}
    assert names["Person 4"] not in found
    other_role = next(d for d in found[names["Person 1"]] if d["name"] == "Person 5")
    assert other_role["role"] == second["title"] and other_role["stage"] in ("Applied", "Shortlisted")
    assert company.get(f"/api/roles/{second['id']}").json()["dupes"] and "dupes" in data

    stranger, _ = account()
    apply(role_for(stranger), 6, email="ashak@gmail.com", phone="98765 43210")
    assert len(company.get(f"/api/roles/{first['id']}").json()["dupes"][names["Person 1"]]) == 3  # another company never counts


def test_moving_a_candidate_sends_that_stages_message(monkeypatch):
    company, _ = account()
    role = role_for(company)
    apply(role)
    candidate = people(company, role)[0]
    company.put("/api/settings", json={"resendKey": "re_key", "fromEmail": "hr@co.test"})
    sent = []
    monkeypatch.setattr("app.messaging.httpx.post", lambda url, **k: sent.append(k["json"]) or Reply())
    stage = next(s for s in role["journey"] if s["name"] == "Interview")
    assert company.post(f"/api/candidates/{candidate['id']}/move", json={"stageId": stage["id"]}).status_code == 200
    assert any("we would like to interview you" in str(body.get("text", "")) and body["to"] == ["p1@example.test"] for body in sent)
