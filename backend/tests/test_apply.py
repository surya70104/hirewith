"""Applying, resumes, the candidate's own page and the company's view."""
import base64
import io
import zipfile

from fastapi.testclient import TestClient

from test_api import account  # sets up the test database first

from app.deps import throttle
from app.main import app


def docx(text: str) -> str:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as z:
        z.writestr("word/document.xml", f"<w:document><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:document>")
    return base64.b64encode(buffer.getvalue()).decode()


def role_for(client, **form):
    return client.post("/api/roles", json={"title": "Analyst", "form": {"mustHave": "SQL, Excel", "locations": "Pune", **form}}).json()


def application(**extra):
    return {"name": "Asha", "email": "Asha@example.test", "phone": "98765 43210", "consent": True, "location": "Pune",
            "resume": {"name": "cv.docx", "data": docx("I know SQL and Excel")}, **extra}


def test_apply_score_resume_and_withdraw():
    throttle.tries.clear()
    company, _ = account()
    role = role_for(company, salary="9 LPA", screeningQuestion="What is a join?", screeningRubric="combine|combines; tables",
                    preferredCompanies="Acme", description="Build reports")
    visitor = TestClient(app)
    public = visitor.get(f"/api/public/role/{role['slug']}").json()
    assert public["company"] == "Co" and "salary" not in str(public) and "Acme" not in str(public)

    url = f"/api/public/apply/{role['slug']}"
    assert visitor.post(url, json=application(consent=False, screening=["x y"])).status_code == 400
    assert visitor.post(url, json=application()).json()["error"] == "Please answer: What is a join?"
    bad = application(screening=["ok then"], resume={"name": "cv.pdf", "data": base64.b64encode(b"not a pdf").decode()})
    assert "PDF, DOC or DOCX" in visitor.post(url, json=bad).json()["error"]

    done = visitor.post(url, json=application(screening=["It combines two tables"], src="linkedin"))
    assert done.status_code == 200, done.text
    token = done.json()["link"].rsplit("/", 1)[1]
    seen = company.get(f"/api/roles/{role['id']}").json()["candidates"][0]
    assert seen["score"] >= 70 and "knowledge answers 1/1" in seen["reasons"] and seen["stage"] == "Shortlisted"
    assert seen["phone"] == "+919876543210" and seen["source"] == "apply-page:linkedin" and "token" not in seen

    file = company.get(f"/api/candidates/{seen['id']}/resume")
    assert file.status_code == 200 and file.content[:2] == b"PK" and "cv.docx" in file.headers["content-disposition"]
    stranger, _ = account()
    assert stranger.get(f"/api/candidates/{seen['id']}/resume").status_code == 404
    assert visitor.get(f"/api/candidates/{seen['id']}/resume").status_code == 401

    again = visitor.post(url, json=application(screening=["It combines two tables"]))
    assert again.json()["note"] == "already applied; resume updated"
    assert len(company.get(f"/api/roles/{role['id']}").json()["candidates"]) == 1

    page = visitor.get(f"/api/public/cand/{token}").json()
    assert page["knowledgeDone"] and page["resumeName"] == "cv.docx" and "score" not in page

    company.put(f"/api/roles/{role['id']}", json={"form": {"hardRequirements": "CFA"}})
    assert company.get(f"/api/roles/{role['id']}").json()["candidates"][0]["score"] == 30

    assert visitor.delete(f"/api/public/cand/{token}").status_code == 200
    assert visitor.get(f"/api/public/cand/{token}").status_code == 404
    assert company.get(f"/api/roles/{role['id']}").json()["candidates"] == []


def test_questions_can_be_answered_later_and_closed_roles_stop():
    throttle.tries.clear()
    company, _ = account()
    role = role_for(company)
    visitor = TestClient(app)
    token = visitor.post(f"/api/public/apply/{role['slug']}", json=application(resume=None, resumeUrl="https://example.test/cv")).json()["link"].rsplit("/", 1)[1]
    company.put(f"/api/roles/{role['id']}", json={"form": {"screeningQuestion": "Why?"}})
    assert visitor.get(f"/api/public/cand/{token}").json()["knowledge"] == ["Why?"]
    assert visitor.post(f"/api/public/cand/{token}/knowledge", json={"answers": ["because"]}).status_code == 200
    assert visitor.post(f"/api/public/cand/{token}/knowledge", json={"answers": ["again"]}).status_code == 409

    company.put(f"/api/roles/{role['id']}", json={"status": "closed"})
    assert visitor.get(f"/api/public/role/{role['slug']}").status_code == 404
    assert visitor.post(f"/api/public/apply/{role['slug']}", json=application()).status_code == 404
    assert visitor.get(f"/apply/{role['slug']}").status_code == 410


def test_apply_is_rate_limited():
    throttle.tries.clear()
    visitor = TestClient(app)
    codes = [visitor.post("/api/public/apply/nothing", json={}).status_code for _ in range(9)]
    assert codes[-1] == 429
    throttle.tries.clear()


def test_hidden_characters_cannot_break_candidate_pages():
    throttle.tries.clear()
    company, _ = account()
    role = role_for(company)
    visitor = TestClient(app)
    url = f"/api/public/apply/{role['slug']}"
    first = visitor.post(url, json=application()).json()["link"].rsplit("/", 1)[1]
    pdf = base64.b64encode(b"%PDF-1.4 stand-in").decode()
    second = visitor.post(url, json=application(email="b@example.test", about="bad\x00text", title="x\x00",
                                                resume={"name": "cv.pdf", "data": pdf},
                                                resumeText="SQL and Excel\x00 reporting for five teams over three years"))
    assert second.status_code == 200, second.text
    third = visitor.post(url, content=b'{"name":"C\\ud800","email":"c@example.test","consent":true,"resumeUrl":"https://example.test/cv"}',
                         headers={"content-type": "application/json"})
    assert third.status_code == 200, third.text
    for token in (first, second.json()["link"].rsplit("/", 1)[1], third.json()["link"].rsplit("/", 1)[1]):
        assert visitor.get(f"/api/public/cand/{token}").status_code == 200
    assert visitor.get("/api/public/cand/%00").status_code == 404
    edited = company.put(f"/api/roles/{role['id']}", json={"title": "A\x00B", "form": {"description": "C\x00D"}})
    assert edited.status_code == 200 and edited.json()["title"] == "AB" and edited.json()["form"]["description"] == "CD"


def test_oversized_upload_is_refused_even_without_a_length():
    throttle.tries.clear()
    company, _ = account()
    role = role_for(company)

    def pieces():
        yield b'{"name":"'
        for _ in range(9):
            yield b"x" * 1_000_000
        yield b'"}'

    reply = TestClient(app).post(f"/api/public/apply/{role['slug']}", content=pieces(), headers={"content-type": "application/json"})
    assert reply.status_code == 400 and "5 MB" in reply.json()["error"]


def test_deleting_a_role_removes_applicants_and_resumes():
    throttle.tries.clear()
    company, _ = account()
    role = role_for(company)
    TestClient(app).post(f"/api/public/apply/{role['slug']}", json=application())
    person = company.get(f"/api/roles/{role['id']}").json()["candidates"][0]
    assert company.delete(f"/api/roles/{role['id']}").status_code == 200
    assert company.get(f"/api/candidates/{person['id']}/resume").status_code == 404
    assert company.get("/api/me").json()["usage"]["used"]["candidates"] == 0
