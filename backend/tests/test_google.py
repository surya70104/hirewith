"""Connect Google and keep interview events in step, against a stand-in for Google."""
from urllib.parse import parse_qs, urlsplit

from test_api import account  # sets up the test database first
from test_apply import role_for
from test_stage5 import applicant

from app import google


class Reply:
    def __init__(self, status=200, body=None):
        self.status_code, self.body = status, body or {}

    def json(self):
        return self.body


def test_connect_create_update_and_cancel(monkeypatch):
    company, _ = account()
    assert company.get("/api/google/status").json() == {"available": False, "connected": False, "email": ""}
    assert company.get("/api/google/auth/start", follow_redirects=False).status_code == 400
    monkeypatch.setenv("HIRING_GOOGLE_CLIENT_ID", "id")
    monkeypatch.setenv("HIRING_GOOGLE_CLIENT_SECRET", "secret")

    calls = []
    monkeypatch.setattr(google.httpx, "post", lambda url, **kw: Reply(body={"refresh_token": "rt", "access_token": "at", "scope": google.SCOPE}))
    monkeypatch.setattr(google.httpx, "get", lambda url, **kw: Reply(body={"email": "hr@co.test"}))

    def request(method, url, **kw):
        calls.append((method, url, kw.get("json")))
        return Reply(body={"id": "ev1", "hangoutLink": "https://meet.google.com/abc-defg-hij"})

    monkeypatch.setattr(google.httpx, "request", request)
    where = company.get("/api/google/auth/start", follow_redirects=False).headers["location"]
    state = parse_qs(urlsplit(where).query)["state"][0]
    back = company.get(f"/api/google/callback?state={state}&code=x", follow_redirects=False)
    assert back.headers["location"] == "/?google=connected"
    assert company.get("/api/google/status").json()["email"] == "hr@co.test"
    again = company.get(f"/api/google/callback?state={state}&code=x", follow_redirects=False)
    assert again.headers["location"] == "/?google=failed"  # a state works once

    role = role_for(company)
    person = applicant(company, role)
    url = f"/api/candidates/{person['id']}/interviews"
    plain = company.post(url, json={"at": "2030-01-02T05:30:00Z"}).json()
    assert not calls and not plain["interview"].get("googleEventId")  # only when asked

    made = company.post(url, json={"at": "2030-01-03T05:30:00Z", "calendar": True}).json()["interview"]
    assert made["link"] == "https://meet.google.com/abc-defg-hij" and made["googleEventId"] == "ev1" and not made.get("googleError")
    method, _, body = calls[-1]
    assert method == "POST" and body["attendees"] == [{"email": "asha@example.test"}] and body["conferenceData"]

    company.put(f"{url}/{made['id']}", json={"at": "2030-01-04T05:30:00Z"})
    assert calls[-1][0] == "PATCH" and calls[-1][1].endswith("/events/ev1") and "conferenceData" not in calls[-1][2]
    cancelled = company.put(f"{url}/{made['id']}", json={"status": "cancelled"}).json()["interview"]
    assert calls[-1][0] == "DELETE" and cancelled["googleEventId"] == ""

    monkeypatch.setattr(google.httpx, "request", lambda *a, **kw: Reply(403, {"error": {"message": "Calendar API not enabled"}}))
    failed = company.post(url, json={"at": "2030-01-05T05:30:00Z", "calendar": True}).json()["interview"]
    assert "not enabled" in failed["googleError"] and failed["id"]  # saved all the same
    assert company.post("/api/google/disconnect").json() == {"ok": True}
    assert not company.get("/api/google/status").json()["connected"]
