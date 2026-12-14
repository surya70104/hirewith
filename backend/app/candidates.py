"""Apply page, candidate page and the company's view of applicants."""
import copy
import html
import json
import re
import secrets
import threading
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import HTMLResponse
from sqlalchemy import delete, select

from . import resumes
from .core import clean, new_id, now, split_list
from .db import BACKEND, Candidate, Company, Resume, Role
from .deps import ApiError, BASE_URL, client, database, plan_of, public_name, signed_in, throttle
from .scoring import knowledge_questions, number, score_candidate

router = APIRouter()
LINK_RX = re.compile(r"https://\S+")
MAX_BODY = 8_000_000
# one application is saved at a time, so a double click cannot create the same person twice
applying = threading.Lock()


def limited(request: Request, kind: str) -> None:
    key = kind + client(request)
    if throttle.blocked(key):
        raise ApiError(429, "too many requests, try later")
    throttle.fail(key)


async def read_body(request: Request) -> dict:
    """The JSON body, refused as soon as it grows too big (a sender need not say how long it is).

    This is the only async part: the handlers are ordinary functions, which FastAPI runs on worker threads, so one
    slow database call does not stop everyone else.
    """
    received = bytearray()
    async for chunk in request.stream():
        received += chunk
        if len(received) > MAX_BODY:
            raise ApiError(400, "Resume must be smaller than 5 MB")
    try:
        data = json.loads(received)
    except (ValueError, RecursionError):
        raise ApiError(400, "bad request")
    if not isinstance(data, dict):
        raise ApiError(400, "bad request")
    return clean(data)


def text_of(value, limit: int = 500) -> str:
    return str(value or "")[:limit]


def digits_phone(phone: str) -> str:
    d = re.sub(r"\D", "", phone).lstrip("0")
    if len(d) == 10:
        d = "91" + d
    return d if len(d) >= 11 else ""


def normal_phone(phone) -> str:
    """+<country code><number>, India when no country code was given; anything else is kept as typed."""
    s = str(phone or "").strip()[:30]
    d = re.sub(r"\D", "", s)
    if s.startswith("+") and len(d) >= 8:
        return "+" + d
    if s.startswith("00") and len(d) >= 10:
        return "+" + d[2:]
    full = digits_phone(s)
    return "+" + full if full else s


def rescore(role: Role, row: Candidate) -> None:
    data = copy.deepcopy(row.data)
    data.update(score_candidate(role.form, data))
    row.data = data


def change(row: Candidate, event: str | None = None, **fields) -> None:
    """JSON columns are only saved when a new value is assigned."""
    data = copy.deepcopy(row.data)
    data.update(fields)
    if event:
        data.setdefault("history", []).append({"ts": now(), "event": event})
    row.data = data


def store_resume(db, row: Candidate, file: dict, sent_text: str) -> None:
    saved = db.get(Resume, row.id) or Resume(candidate_id=row.id)
    saved.name, saved.kind, saved.data, saved.at = file["name"], file["kind"], file["data"], now()
    db.add(saved)
    text = clean(resumes.docx_text(file["data"])) if file["kind"] == "docx" else resumes.pdf_text(sent_text) if file["kind"] == "pdf" else ""
    change(row, f"Resume uploaded ({file['name']})", resume={"name": file["name"], "kind": file["kind"], "size": len(file["data"]), "at": saved.at}, resumeText=text)


def by_token(db, token: str) -> Candidate:
    row = db.scalar(select(Candidate).where(Candidate.data["token"].as_string() == token))
    if not row:
        raise ApiError(404, "not found")
    return row


def open_role(db, slug: str) -> Role:
    role = db.scalar(select(Role).where(Role.slug == slug, Role.status == "open"))
    if not role:
        raise ApiError(404, "not found")
    return role


@router.get("/api/public/role/{slug}", tags=["Apply"])
def public_role(slug: str, db=Depends(database)):
    role = open_role(db, slug)
    form = role.form
    # only what the public description says: scoring keywords, preferred employers and deal-breakers stay private
    return {"title": role.title, "company": public_name(form, db.get(Company, role.company_id)), "description": form.get("description", ""),
            "location": form.get("locations", ""), "workMode": form.get("workMode", ""), "screeningQuestion": form.get("screeningQuestion", "")}


def read_upload(body: dict):
    try:
        file = resumes.parse(body.get("resume"))
    except ValueError as exc:
        raise ApiError(400, str(exc))
    link = str(body.get("resumeUrl") or "").strip()
    return file, link[:500] if LINK_RX.fullmatch(link) else ""


@router.post("/api/public/apply/{slug}", tags=["Apply"])
def apply(slug: str, request: Request, body: dict = Depends(read_body), db=Depends(database)):
    limited(request, "apply")
    role = open_role(db, slug)
    file, link = read_upload(body)
    name, email, phone = text_of(body.get("name"), 120).strip(), text_of(body.get("email"), 254).strip().lower(), text_of(body.get("phone"), 30).strip()
    if not name or not (email or phone):
        raise ApiError(400, "name and email or phone required")
    if email and not re.fullmatch(r"\S+@\S+\.\S+", email):
        raise ApiError(400, "Please enter a valid email address")
    if not body.get("consent"):
        raise ApiError(400, "consent required to contact you")
    if not file and not link:
        raise ApiError(400, "Please attach your resume (PDF, DOC or DOCX) or share a link to it")
    questions = knowledge_questions(role.form)
    sent = body.get("screening") if isinstance(body.get("screening"), list) else [body.get("screening")]
    answers = [str(a or "").strip()[:1500] for a in sent]
    answers += [""] * (len(questions) - len(answers))
    for question, answer in zip(questions, answers):
        if len(answer) < 2:
            raise ApiError(400, "Please answer: " + question)

    with applying:
        return save_application(db, role, body, file, link, name, email, phone, questions, answers)


def save_application(db, role: Role, body: dict, file, link: str, name: str, email: str, phone: str, questions: list, answers: list) -> dict:
    previous = next((c for c in db.scalars(select(Candidate).where(Candidate.role_id == role.id)) if email and c.data.get("email") == email), None)
    if previous:  # applied before: add the resume to that application instead of creating a duplicate
        if file:
            store_resume(db, previous, file, body.get("resumeText"))
        if link:
            change(previous, "Resume link added", resumeUrl=link)
        rescore(role, previous)
        db.commit()
        return {"ok": True, "note": "already applied" + ("; resume updated" if file or link else "")}

    co = db.get(Company, role.company_id)
    if len(db.scalars(select(Candidate.id).where(Candidate.company_id == co.id)).all()) >= plan_of(co)["candidates"]:
        raise ApiError(503, "This role is not accepting new applications right now. Please try again later.")

    qa = "\n\n".join(f"{q}\n{a}" for q, a in zip(questions, answers))
    source = str(body.get("src") or "")
    first = role.journey[0]
    token = secrets.token_hex(16)
    data = {
        "id": new_id("c_"), "token": token, "companyId": co.id, "roleId": role.id, "name": name, "email": email, "phone": normal_phone(phone),
        "notice": text_of(body.get("notice"), 40), "title": text_of(body.get("title"), 200), "headline": "", "location": text_of(body.get("location"), 200),
        "years": number(body.get("years")), "skills": split_list(text_of(body.get("skills"), 2000)),
        "text": "\n\n".join(x for x in (text_of(body.get("about"), 20000), qa) if x)[:20000],
        "source": "apply-page" + (f":{source}" if re.fullmatch(r"[a-z]{2,20}", source) else ""), "verdict": "", "consent": True, "outreachOk": True,
        "stageId": first["id"], "createdAt": now(), "history": [{"ts": now(), "event": "Applied"}, {"ts": now(), "event": "Consent to contact given"}],
    }
    if questions:
        data["screening"] = [{"q": q, "a": a} for q, a in zip(questions, answers)]
    if link:
        data["resumeUrl"] = link
    row = Candidate(id=data["id"], company_id=co.id, role_id=role.id, data=data)
    db.add(row)
    db.flush()
    if file:
        store_resume(db, row, file, body.get("resumeText"))
    rescore(role, row)  # answers and resume text count before any automatic move
    ahead = next((s for s in role.journey if s.get("autoAdvanceMin") and row.data["score"] >= s["autoAdvanceMin"]), None)
    if ahead:
        change(row, f"Moved to {ahead['name']} (score {row.data['score']})", stageId=ahead["id"])
    db.commit()
    return {"ok": True, "link": f"{BASE_URL}/c/{token}", "role": role.title}


@router.get("/api/public/cand/{token}", tags=["Candidate page"])
def candidate_page(token: str, db=Depends(database)):
    row = by_token(db, token)
    c, role = row.data, db.get(Role, row.role_id)
    stage = next((s["name"] for s in role.journey if s["id"] == c.get("stageId")), "")
    answered = bool(c.get("screening"))
    return {"name": c["name"], "role": role.title, "company": public_name(role.form, db.get(Company, role.company_id)), "stage": stage,
            "jd": str(role.form.get("description") or "")[:4000], "jobUrl": f"{BASE_URL}/apply/{role.slug}",
            "hasResume": bool(c.get("resume") or c.get("resumeUrl")), "resumeName": (c.get("resume") or {}).get("name", ""),
            "knowledge": [] if answered else knowledge_questions(role.form), "knowledgeDone": answered}


@router.post("/api/public/cand/{token}/resume", tags=["Candidate page"])
def candidate_resume(token: str, request: Request, body: dict = Depends(read_body), db=Depends(database)):
    row = by_token(db, token)
    limited(request, "res")
    file, link = read_upload(body)
    if not file and not link:
        raise ApiError(400, "Attach a PDF, DOC or DOCX file, or share a link")
    if file:
        store_resume(db, row, file, body.get("resumeText"))
    if link:
        change(row, "Resume link added", resumeUrl=link)
    rescore(db.get(Role, row.role_id), row)
    db.commit()
    return {"ok": True}


@router.post("/api/public/cand/{token}/knowledge", tags=["Candidate page"])
def candidate_knowledge(token: str, request: Request, body: dict = Depends(read_body), db=Depends(database)):
    row = by_token(db, token)
    limited(request, "kq")
    role = db.get(Role, row.role_id)
    questions = knowledge_questions(role.form)
    if not questions:
        raise ApiError(400, "no questions for this role")
    if row.data.get("screening"):
        raise ApiError(409, "You have already answered these questions. Thank you.")
    sent = body.get("answers")
    answers = [str(a or "").strip()[:1500] for a in (sent if isinstance(sent, list) else [])]
    answers += [""] * (len(questions) - len(answers))
    for question, answer in zip(questions, answers):
        if len(answer) < 2:
            raise ApiError(400, "Please answer: " + question)
    screening = [{"q": q, "a": a} for q, a in zip(questions, answers)]
    extra = "Answers to the hiring team's questions:\n" + "\n\n".join(f"{x['q']}\n{x['a']}" for x in screening)
    change(row, "Answered the hiring team's knowledge questions", screening=screening,
           text="\n\n".join(x for x in (row.data.get("text"), extra) if x)[:20000])
    rescore(role, row)
    db.commit()
    return {"ok": True}


def remove_candidates(db, *where) -> None:
    ids = db.scalars(select(Candidate.id).where(*where)).all()
    db.execute(delete(Resume).where(Resume.candidate_id.in_(ids)))
    db.execute(delete(Candidate).where(Candidate.id.in_(ids)))


@router.delete("/api/public/cand/{token}", tags=["Candidate page"])
def withdraw(token: str, db=Depends(database)):
    row = by_token(db, token)
    remove_candidates(db, Candidate.id == row.id)
    db.commit()
    return {"ok": True}


def for_company(row: Candidate, role: Role) -> dict:
    """What the company sees: never the candidate's private token, only the link to their page."""
    data = {k: v for k, v in row.data.items() if k not in ("token", "resumeText")}
    data["selfLink"] = f"{BASE_URL}/c/{row.data.get('token', '')}"
    data["stage"] = next((s["name"] for s in role.journey if s["id"] == row.data.get("stageId")), "")
    return data


@router.get("/api/candidates/{candidate_id}/resume", tags=["Applicants"])
def download_resume(candidate_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    row = db.get(Candidate, candidate_id)
    saved = row and row.company_id == co.id and db.get(Resume, candidate_id)
    if not saved:
        raise ApiError(404, "not found")
    return Response(saved.data, media_type=resumes.TYPES[saved.kind], headers={"Content-Disposition": f'attachment; filename="{saved.name}"'})


def job_posting(role: Role, co: Company) -> dict:
    """Google Jobs markup. The salary is left out on purpose (ADR-0008)."""
    form = role.form
    created = datetime.fromisoformat(role.created_at.replace("Z", "+00:00"))
    return {
        "@context": "https://schema.org", "@type": "JobPosting", "title": role.title,
        "description": str(form.get("description") or role.title).replace("\n", "<br>"),
        "datePosted": role.created_at[:10], "validThrough": (created + timedelta(days=45)).isoformat(),
        "employmentType": "CONTRACTOR" if re.search(r"contract|consult", str(form.get("description", "")) + str(form.get("salary", "")), re.I) else "FULL_TIME",
        "hiringOrganization": {"@type": "Organization", "name": "Confidential employer (hiring via Whhoohh Path)" if form.get("publicName") else form.get("onBehalfOf") or co.name},
        "directApply": True,
        "jobLocation": {"@type": "Place", "address": {"@type": "PostalAddress", "addressLocality": (split_list(form.get("locations")) or ["India"])[0], "addressCountry": "IN"}},
        "identifier": {"@type": "PropertyValue", "name": "Hirewith" if form.get("publicName") else co.name, "value": role.id},
    }


def page_html(title: str = "", extra_head: str = "") -> str | None:
    index = BACKEND.parent / "frontend" / "dist" / "index.html"
    if not index.exists():
        return None
    text = index.read_text(encoding="utf-8")
    if title:
        text = text.replace("<title>Hirewith by Whhoohh</title>", f"<title>{title}</title>{extra_head}")
    return text


# the two public pages are addresses of their own, so they need the app's page served on them
@router.get("/apply/{slug}", include_in_schema=False)
def apply_page(slug: str, db=Depends(database)):
    role = db.scalar(select(Role).where(Role.slug == slug, Role.status == "open"))
    if not role:
        return HTMLResponse('<!doctype html><meta charset="utf-8"><title>Role closed</title><p style="font:16px system-ui;padding:40px">This role is no longer open.</p>', status_code=410)
    co = db.get(Company, role.company_id)
    heading = html.escape(f"{role.title}, {public_name(role.form, co)}")
    about = html.escape(str(role.form.get("description") or "")[:150])
    markup = json.dumps(job_posting(role, co)).replace("<", "\\u003c")
    head = (f'<meta name="description" content="{about}"><meta property="og:title" content="{heading}">'
            f'<meta property="og:description" content="{about}"><script type="application/ld+json">{markup}</script>')
    page = page_html(f"{heading}. Apply", head)
    return HTMLResponse(page) if page else HTMLResponse("Build the screens first: npm run build", status_code=503)


@router.get("/c/{token}", include_in_schema=False)
def own_page(token: str):
    page = page_html("Your application")
    return HTMLResponse(page) if page else HTMLResponse("Build the screens first: npm run build", status_code=503)
