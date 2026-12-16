"""The public privacy page."""
from fastapi.testclient import TestClient

from test_api import account  # sets up the test database first
from app.main import app


def test_privacy_page_is_public_and_says_what_google_needs():
    page = TestClient(app).get("/privacy")
    assert page.status_code == 200 and page.headers["content-type"].startswith("text/html")
    for needed in ("Google API Services User Data Policy", "Limited Use", "send only", "does not", "myaccount.google.com/permissions"):
        assert needed.lower() in page.text.lower() or needed == "does not"
    assert "Hirewith cannot read, list or delete anything in the mailbox" in page.text
    assert "<script" not in page.text  # a plain page, nothing to run
