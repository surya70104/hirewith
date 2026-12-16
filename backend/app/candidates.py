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
from .db import BACKEND, Candidate, Company, Message, Question, Resume, Role
from .company import logo_version, settings_of
from .deps import ApiError, BASE_URL, client, database, plan_of, public_name, signed_in, throttle
from .journey import change, draft_outreach, intro_message, move, talk_questions
from .messaging import alert_desk
from .times import in_ist
from .scoring import has_term, knowledge_questions, norm, number, score_candidate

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


def store_resume(db, row: Candidate, file: dict, sent_text: str) -> None:
    saved = db.get(Resume, row.id) or Resume(candidate_id=row.id)
    saved.name, saved.kind, saved.data, saved.at = file["name"], file["kind"], file["data"], now()
    db.add(saved)
    text = clean(resumes.docx_text(file["data"])) if file["kind"] == "docx" else resumes.pdf_text(sent_text) if file["kind"] == "pdf" else ""
    change(row, f"Resume uploaded ({file['name']})", resume={"name": file["name"], "kind": file["kind"], "size": len(file["data"]), "at": saved.at}, resumeText=text)


def by_token(db, token: str, lock: bool = True) -> Candidate:
    """Locked while it is being changed (PostgreSQL), so two actions at once cannot undo each other."""
    query = select(Candidate).where(Candidate.data["token"].as_string() == token)
    row = db.scalar(query.with_for_update() if lock else query)
    if not row:
        raise ApiError(404, "not found")
    return row


def role_faq(db, role_id: str) -> list[dict]:
    """Answered questions the company chose to show to everyone."""
    rows = [q.data for q in db.scalars(select(Question).where(Question.role_id == role_id))]
    shown = sorted((q for q in rows if q.get("status") == "answered" and q.get("public")), key=lambda q: q.get("answeredAt", ""), reverse=True)
    return [{"q": q["q"], "a": q["a"]} for q in shown[:50]]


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
    co = db.get(Company, role.company_id)
    picture = logo_version(settings_of(db, co.id)) if public_name(form, co) == co.name else ""
    return {"title": role.title, "company": public_name(form, co), "logo": f"/api/public/logo/{co.id}?v={picture}" if picture else "", "description": form.get("description", ""),
            "location": form.get("locations", ""), "workMode": form.get("workMode", ""), "screeningQuestion": form.get("screeningQuestion", ""), "faq": role_faq(db, role.id)}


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
        "stageId": first["id"], "createdAt": now(), "history": [{"ts": now(), "event": "Added from apply-page" + (f":{source}" if re.fullmatch(r"[a-z]{2,20}", source) else "")}],
        "notes": [], "evidence": [], "externalId": "", "profileUrl": "", "verdictNote": "", "assignment": None,
    }
    data["draft"] = draft_outreach(role, data, co)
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
    change(row, "Consent to contact given")
    move(db, co, role, row, first["id"], "system")
    ahead = next((s for s in role.journey if s.get("autoAdvanceMin") and row.data["score"] >= s["autoAdvanceMin"]), None)
    if ahead:
        move(db, co, role, row, ahead["id"], f"auto (score {row.data['score']})")
    alert_desk(db, f"New applicant: {name}\n{role.title} · {co.name}\nScore {row.data['score']}\nReview: {BASE_URL}/", co.id, "applicant")
    db.commit()
    return {"ok": True, "link": f"{BASE_URL}/c/{token}", "role": role.title}


@router.get("/api/public/cand/{token}", tags=["Candidate page"])
def candidate_page(token: str, db=Depends(database)):
    row = by_token(db, token, lock=False)
    c, role = row.data, db.get(Role, row.role_id)
    co = db.get(Company, role.company_id)
    task = c.get("assignment")
    mine = sorted((q.data for q in db.scalars(select(Question).where(Question.candidate_id == row.id))), key=lambda q: q["ts"])
    stage = next((s["name"] for s in role.journey if s["id"] == c.get("stageId")), "")
    answered = bool(c.get("screening"))
    meetings = [{"when": in_ist(iv.get("at")) if iv.get("at") else "time to be confirmed", "mode": iv.get("mode"), "link": iv.get("link", "") if iv.get("mode") == "online" else ""}
                for iv in c.get("interviews", []) if iv.get("status") in ("scheduled", "tbd", "rescheduled")]
    return {"interviews": meetings, "name": c["name"], "role": role.title, "company": public_name(role.form, db.get(Company, role.company_id)), "stage": stage,
            "jd": str(role.form.get("description") or "")[:4000], "jobUrl": f"{BASE_URL}/apply/{role.slug}",
            "hasResume": bool(c.get("resume") or c.get("resumeUrl")), "resumeName": (c.get("resume") or {}).get("name", ""),
            "knowledge": [] if answered else knowledge_questions(role.form), "knowledgeDone": answered,
            "assignment": task and {"questions": task["questions"], "submitted": bool(task.get("answers")), "dueDays": task.get("dueDays")},
            "talk": {"questions": talk_questions(role, co), "done": bool((c.get("talk") or {}).get("submittedAt"))},
            "faq": role_faq(db, role.id), "mine": [{"q": q["q"], "a": q["a"] if q["status"] == "answered" else ""} for q in mine]}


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
    role = db.get(Role, row.role_id)
    rescore(role, row)
    alert_desk(db, f"{row.data['name']} uploaded a resume ({role.title}).\n{BASE_URL}/#role={role.id}", row.company_id, "activity")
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
    alert_desk(db, f"{row.data['name']} answered the knowledge questions for {role.title} (score {row.data['score']}).\n{BASE_URL}/#role={role.id}", row.company_id, "activity")
    db.commit()
    return {"ok": True}


@router.post("/api/public/cand/{token}", tags=["Candidate page"])
def submit_assignment(token: str, request: Request, body: dict = Depends(read_body), db=Depends(database)):
    row = by_token(db, token)
    limited(request, "task")
    task = row.data.get("assignment")
    if not task or task.get("answers"):
        raise ApiError(400, "no open assignment")
    sent = body.get("answers") if isinstance(body.get("answers"), dict) else {}
    answers = [{"id": q["id"], "a": str(sent.get(q["id"]) or "")[:8000]} for q in task["questions"]]
    if not any(a["a"].strip() for a in answers):
        raise ApiError(400, "Please write your answers first")
    done = {**task, "answers": answers, "submittedAt": now()}
    keywords = split_list(db.get(Role, row.role_id).form.get("assignmentKeywords"))
    if keywords:
        text = norm(" ".join(a["a"] for a in answers))
        done["autoScore"] = int(sum(has_term(text, norm(k)) for k in keywords) / len(keywords) * 100 + 0.5)
    change(row, "Assignment submitted", assignment=done)
    alert_desk(db, f"{row.data['name']} submitted the assignment.\n{BASE_URL}/#role={row.role_id}", row.company_id, "activity")
    db.commit()
    return {"ok": True}


@router.post("/api/public/cand/{token}/talk", tags=["Candidate page"])
def candidate_talk(token: str, request: Request, body: dict = Depends(read_body), db=Depends(database)):
    row = by_token(db, token)
    if (row.data.get("talk") or {}).get("submittedAt"):
        raise ApiError(409, "You already shared your answers. Thank you!")
    limited(request, "talk")
    role = db.get(Role, row.role_id)
    questions = talk_questions(role, db.get(Company, role.company_id))
    sent = body.get("answers") if isinstance(body.get("answers"), list) else []
    answers = [{"q": q["q"], "a": str((sent[i] if i < len(sent) else "") or "").strip()[:3000]} for i, q in enumerate(questions)]
    for i, q in enumerate(questions):
        if q["required"] and len(answers[i]["a"]) < 40:
            raise ApiError(400, f"Please answer question {i + 1} in a few sentences (at least 40 characters). Specific examples help most.")
    change(row, "Shared the hiring-team conversation", talk={"answers": answers, "submittedAt": now()})
    alert_desk(db, f"{row.data['name']} ({role.title}, score {row.data.get('score')}) answered the hiring-team questions.", row.company_id, "activity")
    db.commit()
    return {"ok": True}


@router.post("/api/public/cand/{token}/question", tags=["Candidate page"])
def candidate_question(token: str, request: Request, body: dict = Depends(read_body), db=Depends(database)):
    row = by_token(db, token)
    limited(request, "q")
    text = re.sub(r"\s+", " ", str(body.get("q") or "")).strip()[:600]
    if len(text) < 5:
        raise ApiError(400, "Please write your question")
    waiting = [q for q in db.scalars(select(Question).where(Question.candidate_id == row.id)) if q.data.get("status") == "open"]
    if len(waiting) >= 5:
        raise ApiError(429, "You have 5 questions waiting. We will answer them soon.")
    question_id, ts = new_id("q_"), now()
    db.add(Question(id=question_id, company_id=row.company_id, role_id=row.role_id, candidate_id=row.id, ts=ts, data={
        "id": question_id, "companyId": row.company_id, "roleId": row.role_id, "candidateId": row.id, "q": text, "a": "",
        "status": "open", "public": True, "ts": ts}))
    change(row, "Asked a question: " + text[:80])
    alert_desk(db, f"Question from {row.data['name']}:\n\"{text}\"\nAnswer it: {BASE_URL}/", row.company_id, "question")
    db.commit()
    return {"ok": True}


def remove_candidates(db, *where) -> None:
    ids = db.scalars(select(Candidate.id).where(*where)).all()
    db.execute(delete(Resume).where(Resume.candidate_id.in_(ids)))
    db.execute(delete(Message).where(Message.candidate_id.in_(ids)))
    db.execute(delete(Question).where(Question.candidate_id.in_(ids)))
    db.execute(delete(Candidate).where(Candidate.id.in_(ids)))


@router.delete("/api/public/cand/{token}", tags=["Candidate page"])
def withdraw(token: str, db=Depends(database)):
    row = by_token(db, token)
    alert_desk(db, f"{row.data['name']} withdrew and deleted their data.", row.company_id, "withdrew")
    remove_candidates(db, Candidate.id == row.id)
    db.commit()
    return {"ok": True}


def linkedin_profile(c: dict) -> str:
    found = re.match(r"https://([a-z]{2,3}\.)?(www\.)?linkedin\.com/in/[^/?#\s]+", c.get("profileUrl") or "", re.I)
    return found.group(0) if found else ""


def for_company(row: Candidate, role: Role, co: Company) -> dict:
    """What the company sees: never the candidate's private token, only the link to their page."""
    data = {k: v for k, v in row.data.items() if k != "token"}
    data["waNumber"] = digits_phone(str(row.data.get("phone") or ""))
    data["liProfile"] = linkedin_profile(row.data)
    data["selfLink"] = f"{BASE_URL}/c/{row.data.get('token', '')}"
    data["stage"] = next((s["name"] for s in role.journey if s["id"] == row.data.get("stageId")), "")
    data["intro"] = intro_message(role, row.data, co) if row.data.get("outreachOk") else ""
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


@router.get("/robots.txt", include_in_schema=False)
def robots():
    return Response(f"User-agent: *\nAllow: /apply/\nDisallow: /c/\nDisallow: /api/\nSitemap: {BASE_URL}/sitemap.xml\n", media_type="text/plain")


@router.get("/sitemap.xml", include_in_schema=False)
def sitemap(db=Depends(database)):
    urls = "".join(f"<url><loc>{BASE_URL}/apply/{r.slug}</loc><lastmod>{r.created_at[:10]}</lastmod></url>"
                   for r in db.scalars(select(Role).where(Role.status == "open")))
    return Response(f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>', media_type="application/xml")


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
