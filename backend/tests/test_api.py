"""Accounts and roles. Set TEST_DATABASE_URL to run against PostgreSQL; otherwise a temporary SQLite file is used."""
import os
import sys
import tempfile
from pathlib import Path

os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL") or f"sqlite:///{(Path(tempfile.mkdtemp()) / 't.db').as_posix()}"
os.environ["HIRING_INVITE"] = "inv"
# never the real keys from backend/.env: an empty value here is not overwritten by it
for name in ("HIRING_LI_CLIENT_ID", "HIRING_LI_CLIENT_SECRET", "HIRING_GOOGLE_CLIENT_ID", "HIRING_GOOGLE_CLIENT_SECRET", "HIRING_SECRET_KEY", "HIRING_ADMIN_KEY", "HIRING_WA_TOKEN", "HIRING_WA_PHONE_ID",
             "HIRING_WA_ALERT_TO", "OAK_VEERA_URL", "OAK_VEERA_API_KEY"):
    os.environ[name] = ""
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import secrets  # noqa: E402

from fastapi.testclient import TestClient  # noqa: E402

from app.core import hash_password  # noqa: E402
from app.main import app  # noqa: E402


def account(plan_invite="inv"):
    client = TestClient(app)
    email = f"{secrets.token_hex(4)}@co.test"
    reply = client.post("/api/register", json={"name": "Co", "email": email, "password": "password1", "invite": plan_invite})
    assert reply.status_code == 200, reply.text
    return client, email


def test_password_hash_matches_node():
    # crypto.scryptSync('password1', '00ff', 64) in Node
    assert hash_password("password1", "00ff")[1] == "66390a82e30a2a986193ba22b8c9c15c9ac2de7df4c90f0427341e6cb007b430690a1682ea336951f9a971213c1ef9de7736561634d46de08c00de2421b7abe7"


def test_register_sign_in_and_change_password():
    client, email = account()
    assert client.get("/api/me").json()["company"]["email"] == email
    assert "hash" not in client.get("/api/me").text
    other = TestClient(app)
    assert other.get("/api/me").status_code == 401
    assert other.post("/api/register", json={"name": "X", "email": "x@co.test", "password": "password1", "invite": "no"}).status_code == 403
    assert other.post("/api/login", json={"email": email, "password": "wrong-pass"}).status_code == 401
    assert client.post("/api/password", json={"old": "password1", "next": "password2"}).status_code == 200
    assert other.post("/api/login", json={"email": email.upper(), "password": "password2"}).status_code == 200
    other.post("/api/logout")
    assert other.get("/api/me").status_code == 401


def test_roles_are_private_and_limited_by_plan():
    client, _ = account()
    made = client.post("/api/roles", json={"title": "Analyst", "form": {"mustHave": "SQL", "locations": "Pune", "junk": "x"}})
    assert made.status_code == 201
    role = made.json()
    assert role["slug"].startswith("analyst-") and "junk" not in role["form"]
    assert "notice period" in role["form"]["introDetails"]
    assert [s["name"] for s in role["journey"]][:2] == ["Applied", "Shortlisted"]

    full = client.post("/api/roles", json={"title": "Second"})
    assert full.status_code == 402 and full.json()["upgrade"]

    stranger, _ = account()
    assert stranger.get(f"/api/roles/{role['id']}").status_code == 404
    assert stranger.delete(f"/api/roles/{role['id']}").status_code == 404

    assert client.put(f"/api/roles/{role['id']}", json={"status": "closed", "form": {"salary": "5"}}).json()["status"] == "closed"
    assert client.post("/api/roles", json={"title": "Second"}).status_code == 201
    assert client.put(f"/api/roles/{role['id']}", json={"status": "open"}).status_code == 402
    assert len(client.get("/api/roles").json()) == 2
    assert client.delete(f"/api/roles/{role['id']}").status_code == 200
    assert len(client.get("/api/roles").json()) == 1
