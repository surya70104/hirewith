"""Pipeline, journey, candidate actions, messages, questions and assignments."""
from fastapi.testclient import TestClient

from test_api import account  # sets up the test database first
from test_apply import application, role_for

from app.deps import throttle
from app.main import app


def applied(company, role, visitor, **extra):
    reply = visitor.post(f"/api/public/apply/{role['slug']}", json=application(**extra))
    assert reply.status_code == 200, reply.text
    token = reply.json()["link"].rsplit("/", 1)[1]
    return company.get(f"/api/roles/{role['id']}").json()["candidates"][0], token


def outbox(company):
    return company.get("/api/outbox").json()


def test_moving_sends_messages_creates_tasks_and_counts_hires():
    throttle.tries.clear()
    company, _ = account()
    role = role_for(company, assignmentKeywords="ledger, bank")
    visitor = TestClient(app)
    person, token = applied(company, role, visitor)
    assert any("thanks for your interest" in m["body"] for m in outbox(company))
    assert {m["status"] for m in outbox(company) if m["channel"] == "whatsapp"} == {"skipped"}  # free plan

    move = f"/api/candidates/{person['id']}/move"
    assert company.post(move, json={"stageId": "nope"}).status_code == 400
    moved = company.post(move, json={"stageId": "assignment"}).json()
    assert moved["stage"] == "Assignment" and len(moved["assignment"]["questions"]) == 2
    page = visitor.get(f"/api/public/cand/{token}").json()
    assert page["assignment"]["dueDays"] == 5 and not page["assignment"]["submitted"]
    assert visitor.post(f"/api/public/cand/{token}", json={"answers": {}}).status_code == 400
    assert visitor.post(f"/api/public/cand/{token}", json={"answers": {"q1": "I balance the ledger"}}).status_code == 200
    assert visitor.post(f"/api/public/cand/{token}", json={"answers": {"q1": "again"}}).status_code == 400
    assert company.get(f"/api/roles/{role['id']}").json()["candidates"][0]["assignment"]["autoScore"] == 50

    company.post(move, json={"stageId": "hired"})
    company.post(move, json={"stageId": "hired"})
    assert company.get("/api/me").json()["usage"]["hiresThisMonth"] == 1


def test_recruiter_actions():
    throttle.tries.clear()
    company, _ = account()
    role = role_for(company, introDetails="Your notice period")
    visitor = TestClient(app)
    person, _ = applied(company, role, visitor)
    base = f"/api/candidates/{person['id']}"
    assert "1. Your notice period" in person["intro"] and person["intro"].startswith("Hi Asha")

    fit = company.post(base + "/evidence", json={"verdict": "fit", "verdictNote": "good call"}).json()
    assert fit["score"] == min(100, person["score"] + 10) and "verified fit" in fit["reasons"]
    assert company.post(base + "/evidence", json={"verdict": "great"}).status_code == 400
    assert company.post(base + "/note", json={"text": "Call on Friday"}).json()["notes"][-1]["text"] == "Call on Friday"
    assert company.put(base + "/contact", json={"phone": "12"}).status_code == 400
    assert company.put(base + "/contact", json={"email": "New@example.test"}).json()["email"] == "new@example.test"
    assert company.post(base + "/greeting", json={"firstName": "Lakshmi"}).json()["intro"].startswith("Hi Lakshmi")
    company.post(base + "/intro", json={"channel": "whatsapp"})
    assert any(m["status"] == "sent (own WhatsApp)" for m in outbox(company))

    stranger, _ = account()
    for call in (stranger.post(base + "/move", json={"stageId": "hired"}), stranger.post(base + "/note", json={"text": "x"}), stranger.delete(base)):
        assert call.status_code == 404
    assert outbox(stranger) == []
    assert company.delete(base).status_code == 200
    assert outbox(company) == [] and company.get(f"/api/roles/{role['id']}").json()["candidates"] == []


def test_journey_can_be_changed():
    throttle.tries.clear()
    company, _ = account()
    role = role_for(company)
    visitor = TestClient(app)
    person, _ = applied(company, role, visitor)
    url = f"/api/roles/{role['id']}"
    assert company.put(url, json={"journey": [{"name": "Only"}]}).status_code == 400
    saved = company.put(url, json={"journey": [{"id": "new", "name": "Received", "type": "end"}, {"name": "Call", "autoAdvanceMin": "80",
                                   "message": {"channels": ["email", "fax"], "template": "Hi {{name}}"}}]}).json()["journey"]
    assert saved[0]["type"] == "start" and saved[1]["autoAdvanceMin"] == 80 and saved[1]["message"]["channels"] == ["email"]
    assert company.get(url).json()["candidates"][0]["stageId"] == "new"  # their old stage is gone


def test_questions_and_talk():
    throttle.tries.clear()
    company, _ = account()
    role = role_for(company)
    visitor = TestClient(app)
    _, token = applied(company, role, visitor)
    page = f"/api/public/cand/{token}"
    assert visitor.post(page + "/question", json={"q": "hi"}).status_code == 400
    assert visitor.post(page + "/question", json={"q": "Is this remote?"}).status_code == 200
    question = company.get(f"/api/roles/{role['id']}/questions").json()[0]
    assert question["name"] == "Asha" and question["status"] == "open"
    stranger, _ = account()
    assert stranger.post(f"/api/questions/{question['id']}", json={"answer": "no"}).status_code == 404
    assert company.post(f"/api/questions/{question['id']}", json={"answer": ""}).status_code == 400
    company.post(f"/api/questions/{question['id']}", json={"answer": "No, office."})
    assert visitor.get(page).json()["mine"][0]["a"] == "No, office."
    assert visitor.get(f"/api/public/role/{role['slug']}").json()["faq"][0]["a"] == "No, office."
    company.post(f"/api/questions/{question['id']}", json={"answer": "Secret", "public": False})
    assert visitor.get(f"/api/public/role/{role['slug']}").json()["faq"] == []

    talk = visitor.get(page).json()["talk"]
    assert len(talk["questions"]) == 6 and not talk["done"]
    assert visitor.post(page + "/talk", json={"answers": ["short"]}).status_code == 400
    long = "I built the monthly report and it saved the team two days of work."
    assert visitor.post(page + "/talk", json={"answers": [long] * 5}).status_code == 200
    assert visitor.post(page + "/talk", json={"answers": [long] * 5}).status_code == 409
