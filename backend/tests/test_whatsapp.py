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
