"""A company's own WhatsApp number: the test button and template messages, against a stand-in for Meta."""
from test_api import account  # sets up the test database first
from test_stage5 import applicant, paid
from test_apply import role_for

from app import messaging


class Reply:
    def __init__(self, status=200, body=None):
        self.status_code, self.body, self.text = status, body or {}, ""

    def json(self):
        return self.body


def test_connection_test_and_template_messages(monkeypatch):
    sent = []
    monkeypatch.setattr(messaging.httpx, "post", lambda url, **kw: sent.append((url, kw["json"])) or Reply())
    company = paid()
    test = "/api/settings/whatsapp/test"
    assert "Save the phone number ID" in company.post(test, json={"to": "98765 43210"}).json()["error"]
    company.put("/api/settings", json={"waToken": "tok-123456", "waPhoneId": "55", "waTemplate": "application_update", "waTemplateLang": "en"})

    assert company.post(test, json={"to": "12"}).status_code == 400
    assert company.post(test, json={"to": "98765 43210"}).json() == {"ok": True, "to": "919876543210"}
    url, payload = sent[-1]
    assert url.endswith("/55/messages") and payload["template"]["name"] == "hello_world" and payload["to"] == "919876543210"

    role = role_for(company)
    applicant(company, role)
    url, payload = next(x for x in reversed(sent) if x[1].get("template", {}).get("name") == "application_update")
    values = [p["text"] for p in payload["template"]["components"][0]["parameters"]]
    assert values[0] == "Asha" and values[1] == role["title"] and "/c/" in values[2]
    message = next(m for m in company.get("/api/outbox").json() if m["channel"] == "whatsapp")
    assert message["status"] == "sent" and message["body"].startswith("[template application_update]")

    monkeypatch.setattr(messaging.httpx, "post", lambda url, **kw: Reply(400, {"error": {"message": "Recipient not in allowed list"}}))
    assert "allowed list" in company.post(test, json={"to": "98765 43210"}).json()["error"]
    free, _ = account()
    free.put("/api/settings", json={"waToken": "t", "waPhoneId": "1"})
    assert free.post(test, json={"to": "98765 43210"}).status_code == 402


def test_send_interview_details(monkeypatch):
    sent = []
    monkeypatch.setattr(messaging.httpx, "post", lambda url, **kw: sent.append((url, kw.get("json"))) or Reply())
    company = paid()
    role = role_for(company)
    person = applicant(company, role)
    base = f"/api/candidates/{person['id']}/interviews"
    iv = company.post(base, json={"at": "2030-01-03T05:30:00Z", "link": "https://meet.example.test/x"}).json()["interview"]

    first = company.post(f"{base}/{iv['id']}/send").json()  # nothing connected: links that open the recruiter's own apps
    assert first["email"]["url"].startswith("mailto:") and "meet.example.test" in first["email"]["url"].replace("%2F", "/").replace("%3A", ":")
    assert first["whatsapp"]["url"].startswith("https://wa.me/919876543210?text=") and not sent

    company.put("/api/settings", json={"resendKey": "re_key_123", "fromEmail": "hr@co.test", "waToken": "tok-123456", "waPhoneId": "55", "waInterviewTemplate": "interview_invite"})
    second = company.post(f"{base}/{iv['id']}/send").json()
    assert second["email"] == {"status": "sent"} and second["whatsapp"] == {"status": "sent"}
    template = next(p for _, p in sent if p and p.get("template", {}).get("name") == "interview_invite")
    values = [x["text"] for x in template["template"]["components"][0]["parameters"]]
    assert values[0] == "Asha" and "meet.example.test" in values[2] and "/c/" in values[3]
    assert any("resend" in url for url, _ in sent)

    stranger, _ = account()
    assert stranger.post(f"{base}/{iv['id']}/send").status_code == 404
