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
    assert method == "POST" and "attendees" not in body and body["conferenceData"]  # nobody is told yet

    company.put(f"{url}/{made['id']}", json={"at": "2030-01-04T05:30:00Z"})
    assert calls[-1][0] == "PATCH" and calls[-1][1].endswith("/events/ev1") and "conferenceData" not in calls[-1][2]
    cancelled = company.put(f"{url}/{made['id']}", json={"status": "cancelled"}).json()["interview"]
    assert calls[-1][0] == "DELETE" and cancelled["googleEventId"] == ""

    monkeypatch.setattr(google.httpx, "request", lambda *a, **kw: Reply(403, {"error": {"message": "Calendar API not enabled"}}))
    failed = company.post(url, json={"at": "2030-01-05T05:30:00Z", "calendar": True}).json()["interview"]
    assert "not enabled" in failed["googleError"] and failed["id"]  # saved all the same
    assert company.post("/api/google/disconnect").json() == {"ok": True}
    assert not company.get("/api/google/status").json()["connected"]


def test_send_interview_details_by_gmail(monkeypatch):
    company, _ = account()
    monkeypatch.setenv("HIRING_GOOGLE_CLIENT_ID", "id")
    monkeypatch.setenv("HIRING_GOOGLE_CLIENT_SECRET", "secret")
    scope = {"value": google.SCOPE}
    posts = []

    def post(url, **kw):
        posts.append((url, kw.get("json")))
        if url == google.TOKEN:
            return Reply(body={"refresh_token": "rt", "access_token": "at", "scope": scope["value"]})
        return Reply(body={"id": "msg1"})

    monkeypatch.setattr(google.httpx, "post", post)
    monkeypatch.setattr(google.httpx, "get", lambda url, **kw: Reply(body={"email": "hr@co.test"}))
    state = parse_qs(urlsplit(company.get("/api/google/auth/start", follow_redirects=False).headers["location"]).query)["state"][0]
    company.get(f"/api/google/callback?state={state}&code=x", follow_redirects=False)

    person = applicant(company, role_for(company))
    url = f"/api/candidates/{person['id']}/interviews"
    iv = company.post(url, json={"at": "2030-01-03T05:30:00Z", "link": "https://meet.example.test/x"}).json()["interview"]

    both = company.post(f"{url}/{iv['id']}/send", json={"channels": ["email", "whatsapp"]}).json()
    assert both["email"] == {"status": "sent"} and both["whatsapp"]["status"] == "manual"
    assert any("/gmail/v1/users/me/messages/send" in u for u, _ in posts)
    assert any(m["status"] == "sent" and m["note"] == "via Gmail" for m in company.get("/api/outbox").json())

    only = company.post(f"{url}/{iv['id']}/send", json={"channels": ["whatsapp"]}).json()
    assert "email" not in only and only["whatsapp"]["status"] == "manual"

    scope["value"] = "openid email https://www.googleapis.com/auth/calendar.events"  # connected before Gmail was asked for
    google.grants.clear()  # a new connection starts with a new token
    old = company.post(f"{url}/{iv['id']}/send", json={"channels": ["email"]}).json()
    assert old["email"]["status"] == "manual" and old["email"]["reconnect"] is True


def test_the_access_token_is_reused_and_replaced_when_google_refuses_it(monkeypatch):
    company, _ = account()
    monkeypatch.setenv("HIRING_GOOGLE_CLIENT_ID", "id")
    monkeypatch.setenv("HIRING_GOOGLE_CLIENT_SECRET", "secret")
    tokens, refuse = [], {"times": 0}

    def post(url, **kw):
        if url == google.TOKEN:
            tokens.append(1)
            return Reply(body={"refresh_token": "rt", "access_token": f"at{len(tokens)}", "scope": google.SCOPE, "expires_in": 3599})
        if refuse["times"]:
            refuse["times"] -= 1
            return Reply(401, {"error": {"message": "Invalid Credentials"}})
        return Reply(body={"id": "m"})

    monkeypatch.setattr(google.httpx, "post", post)
    monkeypatch.setattr(google.httpx, "get", lambda url, **kw: Reply(body={"email": "hr@co.test"}))
    state = parse_qs(urlsplit(company.get("/api/google/auth/start", follow_redirects=False).headers["location"]).query)["state"][0]
    company.get(f"/api/google/callback?state={state}&code=x", follow_redirects=False)
    tokens.clear()  # connecting used the token endpoint once; count from here
    person = applicant(company, role_for(company))
    url = f"/api/candidates/{person['id']}/interviews"
    iv = company.post(url, json={"at": "2030-01-03T05:30:00Z", "link": "https://meet.example.test/x"}).json()["interview"]
    send = lambda: company.post(f"{url}/{iv['id']}/send", json={"channels": ["email"]}).json()["email"]

    assert send() == {"status": "sent"} and send() == {"status": "sent"}
    assert len(tokens) == 1  # one token for both sends
    google.grants[company.get("/api/me").json()["company"]["id"]] = ("old", google.SCOPE, 0)  # time passes: the saved token expires
    assert send() == {"status": "sent"} and len(tokens) == 2
    refuse["times"] = 1  # Google refuses the saved token once
    assert send() == {"status": "sent"} and len(tokens) == 3  # so a new one was fetched and the send went through
