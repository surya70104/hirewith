"""What the company does with applicants: move, verdict, notes, contact, intro, messages and questions."""
import re
import time
import unicodedata

from fastapi import APIRouter, Depends
from sqlalchemy import select

from . import google
from .candidates import for_company, normal_phone, remove_candidates, rescore
from .company import settings_of
from .core import now
from .scoring import number
from .sourcing import log_activity
from .db import Candidate, Company, Message, Question, Role
from .deps import ApiError, BASE_URL, database, public_name, signed_in
from .journey import change, draft_outreach, first_name, intro_message, move, record_message, send_message, talk_invite, wa_number
from .messaging import WA_LANG, can_email, desk_post, desk_ready
from .models import Body

router = APIRouter(tags=["Applicants"])


def own(db, co: Company, candidate_id: str):
    """The company's candidate, locked while it is changed (PostgreSQL) so two actions cannot undo each other."""
    row = db.get(Candidate, candidate_id, with_for_update=True)
    if not row or row.company_id != co.id:
        raise ApiError(404, "not found")
    return row, db.get(Role, row.role_id)


def saved(db, row, role, co: Company) -> dict:
    db.commit()
    return for_company(row, role, co)


class Move(Body):
    stageId: str = ""


class Verdict(Body):
    verdict: str = ""
    verdictNote: str = ""
    evidence: list = []
    note: str = ""
    by: str = ""
    years: str | float | None = None
    notice: str = ""
    location: str = ""
    title: str = ""
    headline: str = ""


class Note(Body):
    text: str = ""


class Contact(Body):
    phone: str | None = None
    email: str | None = None


class Greeting(Body):
    firstName: str = ""


class Intro(Body):
    channel: str = "whatsapp"


class Outgoing(Body):
    text: str = ""
    channels: list[str] = []
    manual: str = ""


class Answer(Body):
    answer: str = ""
    public: bool = True
    hide: bool = False


@router.post("/api/candidates/{candidate_id}/move")
def move_candidate(candidate_id: str, body: Move, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    try:
        move(db, co, role, row, body.stageId, co.email)
    except ValueError as exc:
        raise ApiError(400, str(exc))
    return saved(db, row, role, co)


@router.post("/api/candidates/{candidate_id}/evidence")
def verdict(candidate_id: str, body: Verdict, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    if body.verdict not in ("", "fit", "maybe", "not-fit"):
        raise ApiError(400, "unknown verdict")
    links = [{"label": str(e.get("label") or "link")[:80], "url": str(e.get("url"))[:500] if str(e.get("url") or "").startswith(("https://", "http://")) else ""}
             for e in body.evidence[:10] if isinstance(e, dict)]
    fields = {"evidence": [*(row.data.get("evidence") or []), *links][-20:]}
    if body.note:
        fields["text"] = "\n".join(x for x in (row.data.get("text"), "Verified: " + body.note[:1500]) if x)
    facts = {k: getattr(body, k)[:300] for k in ("notice", "location", "title", "headline") if getattr(body, k)}
    if body.years:
        facts["years"] = number(body.years)
    fields.update(facts)
    if body.verdict or not (links or body.note or facts):
        fields.update(verdict=body.verdict, verdictNote=body.verdictNote[:300])
    cleared = "verdict" in fields and not body.verdict
    change(row, f"Verified{': ' + body.verdict if body.verdict else ' cleared' if cleared else ''} by {(body.by or 'user')[:80]}", **fields)
    rescore(role, row)
    change(row, draft=draft_outreach(role, row.data, co))
    return saved(db, row, role, co)


@router.post("/api/candidates/{candidate_id}/note")
def add_note(candidate_id: str, body: Note, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    if not body.text.strip():
        raise ApiError(400, "write a note")
    change(row, notes=[*row.data.get("notes", []), {"ts": now(), "by": co.email, "text": body.text.strip()[:2000]}])
    return saved(db, row, role, co)


@router.put("/api/candidates/{candidate_id}/contact")
def contact(candidate_id: str, body: Contact, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    fields = {}
    if body.phone is not None:
        phone = normal_phone(body.phone)
        if body.phone and not wa_number(phone):
            raise ApiError(400, "invalid phone number")
        fields["phone"] = phone
    if body.email is not None:
        email = body.email.strip().lower()
        if email and not re.fullmatch(r"\S+@\S+\.\S+", email):
            raise ApiError(400, "invalid email")
        fields["email"] = email
    change(row, f"Contact details updated by {co.email}", **fields)
    return saved(db, row, role, co)


@router.post("/api/candidates/{candidate_id}/greeting")
def greeting(candidate_id: str, body: Greeting, co: Company = Depends(signed_in), db=Depends(database)):
    """The name the intro greets them by, for names written surname first. Empty goes back to automatic."""
    row, role = own(db, co, candidate_id)
    # letters and vowel marks of any script, so Indian names survive
    change(row, firstName="".join(ch for ch in body.firstName if unicodedata.category(ch)[0] in "LM" or ch in " .'-").strip()[:40])
    return saved(db, row, role, co)


def must_be_approved(row) -> None:
    if not row.data.get("outreachOk"):
        raise ApiError(403, "approve outreach for this candidate first (sourced profiles need your approval)")


@router.post("/api/candidates/{candidate_id}/intro")
def intro(candidate_id: str, body: Intro, co: Company = Depends(signed_in), db=Depends(database)):
    """The recruiter opens their own WhatsApp or email with the intro filled in; this records it."""
    row, role = own(db, co, candidate_id)
    must_be_approved(row)
    channel = "email" if body.channel == "email" else "whatsapp"
    to = row.data.get("email") if channel == "email" else wa_number(row.data.get("phone"))
    if not to:
        raise ApiError(400, "no email on file" if channel == "email" else "no valid WhatsApp number on file")
    label = "email" if channel == "email" else "WhatsApp"
    record_message(db, co, row, channel, to, f"{role.title} at {public_name(role.form, co)}", intro_message(role, row.data, co),
                   f"sent (own {label})", f"intro, opened in the recruiter's own app by {co.email}")
    change(row, f"Intro sent on {label} (own app)", introSentAt=now(), introChannel=channel, outreachSent=True)
    return saved(db, row, role, co)


@router.post("/api/candidates/{candidate_id}/message")
def message(candidate_id: str, body: Outgoing, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    must_be_approved(row)
    subject, text = f"{role.title} at {public_name(role.form, co)}", body.text[:2000]
    if body.manual:
        channel = "email" if body.manual == "email" else "whatsapp"
        label = "email" if channel == "email" else "WhatsApp"
        to = row.data.get("email") if channel == "email" else wa_number(row.data.get("phone"))
        record_message(db, co, row, channel, to or "", subject, text, f"sent (own {label})",
                       f"opened in the recruiter's own app by {co.email}")
        change(row, f"{channel} opened in own app")
    else:
        if not text.strip():
            raise ApiError(400, "write the message")
        for channel in (c for c in body.channels if c in ("email", "whatsapp")):
            to = row.data.get("email") if channel == "email" else row.data.get("phone")
            if to:
                send_message(db, co, row, channel, to, subject, text)
    return saved(db, row, role, co)


def forget(db, co: Company, rows: list[Candidate]) -> None:
    """Deletes the candidates, their messages and resumes, and their interviews from the Google calendar."""
    for row in rows:
        for iv in row.data.get("interviews") or []:
            google.remove(db, co, iv)
    remove_candidates(db, Candidate.id.in_([row.id for row in rows]))


@router.delete("/api/candidates/{candidate_id}")
def delete_candidate(candidate_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    row, _ = own(db, co, candidate_id)
    forget(db, co, [row])
    db.commit()
    return {"ok": True}


class Several(Body):
    ids: list[str] = []


@router.post("/api/candidates/delete")
def delete_candidates(body: Several, co: Company = Depends(signed_in), db=Depends(database)):
    """Several at once. Only this company's own candidates are touched; the others are ignored."""
    ids = list(dict.fromkeys(body.ids))[:500]
    rows = [r for r in db.scalars(select(Candidate).where(Candidate.id.in_(ids), Candidate.company_id == co.id).with_for_update())]
    forget(db, co, rows)
    db.commit()
    return {"deleted": [r.id for r in rows]}


class Template(Body):
    template: str = ""
    params: list = []
    lang: str = ""


@router.post("/api/candidates/{candidate_id}/wa-template")
def whatsapp_template(candidate_id: str, body: Template, co: Company = Depends(signed_in), db=Depends(database)):
    """An approved template from the hiring desk's business number. The token stays on the server."""
    row, _ = own(db, co, candidate_id)
    if not desk_ready():
        raise ApiError(400, "WhatsApp Cloud API is not set up on the server (HIRING_WA_TOKEN, HIRING_WA_PHONE_ID)")
    to = wa_number(row.data.get("phone"))
    if not to:
        raise ApiError(400, "no valid WhatsApp number on file")
    name = body.template.strip()
    if not re.fullmatch(r"[a-z0-9_]{1,512}", name):
        raise ApiError(400, "template name required")
    params = [re.sub(r"\s*\n+\s*", " ", str(x if x is not None else ""))[:900] for x in body.params[:10]]
    components = [{"type": "body", "parameters": [{"type": "text", "text": t} for t in params]}] if params else []
    ok, error = desk_post({"type": "template", "template": {"name": name, "language": {"code": body.lang or WA_LANG}, "components": components}}, to)
    status = "sent" if ok else "failed"
    record_message(db, co, row, "whatsapp", to, name, f"[template {name}] " + " | ".join(params), status, "WhatsApp Cloud API template" if ok else error)
    change(row, f"WhatsApp template {name} {status}")
    db.commit()
    if not ok:
        raise ApiError(502, error or "WhatsApp did not accept the message")
    return {"status": status}


class Invite(Body):
    preview: bool = False


@router.post("/api/roles/{role_id}/invite-talk")
def invite_talk(role_id: str, body: Invite, co: Company = Depends(signed_in), db=Depends(database)):
    """Email everyone who has not shared their story yet. preview shows who and what, and sends nothing."""
    role = db.get(Role, role_id)
    if not role or role.company_id != co.id:
        raise ApiError(404, "not found")
    ended = {s["id"] for s in role.journey if s.get("type") == "end"}
    waiting = [r for r in db.scalars(select(Candidate).where(Candidate.role_id == role.id))
               if not r.data.get("sourced") and r.data.get("email") and r.data.get("outreachOk") and not (r.data.get("talk") or {}).get("submittedAt")
               and not r.data.get("talkInvitedAt") and r.data.get("verdict") != "not-fit" and r.data.get("stageId") not in ended]
    if body.preview:
        strong = [r for r in waiting if (r.data.get("score") or 0) >= 40]
        samples = strong[:1] + [r for r in waiting if (r.data.get("score") or 0) < 40][:1]
        return {"count": len(waiting), "strong": len(strong),
                "samples": [{"name": r.data["name"], "score": r.data.get("score"), **talk_invite(role, r.data, co)} for r in samples]}
    if not can_email(settings_of(db, co.id)):
        raise ApiError(400, "Connect an email sender first (Messaging settings).")
    sent = failed = 0
    for row in waiting[:120]:
        invite = talk_invite(role, row.data, co)
        if send_message(db, co, row, "email", row.data["email"], invite["subject"], invite["body"]) == "sent":
            change(row, talkInvitedAt=now())
            sent += 1
        else:
            failed += 1
        db.commit()  # each one is saved as it goes, so nobody is emailed twice if this stops half way
        time.sleep(0.4)  # gentle on the mailbox
    log_activity(db, co, role, "note", "email", f"Invited {sent} applicant(s) to the hiring-team conversation by email", f"{failed} failed" if failed else "")
    db.commit()
    return {"sent": sent, "failed": failed, "left": len(waiting) - sent}


@router.get("/api/outbox")
def outbox(co: Company = Depends(signed_in), db=Depends(database)):
    rows = db.scalars(select(Message).where(Message.company_id == co.id).order_by(Message.ts.desc()).limit(200))
    return [m.data for m in rows]


@router.get("/api/roles/{role_id}/questions")
def role_questions(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    role = db.get(Role, role_id)
    if not role or role.company_id != co.id:
        raise ApiError(404, "not found")
    result = []
    for q in db.scalars(select(Question).where(Question.role_id == role.id)):
        if q.data.get("status") == "hidden":
            continue
        person = db.get(Candidate, q.candidate_id)
        result.append({**q.data, "name": person.data.get("name") if person else "(withdrawn)",
                       "score": person.data.get("score") if person else None})
    newest_first = sorted(result, key=lambda q: q["ts"], reverse=True)
    return sorted(newest_first, key=lambda q: q["status"] != "open")


@router.post("/api/questions/{question_id}")
def answer_question(question_id: str, body: Answer, co: Company = Depends(signed_in), db=Depends(database)):
    q = db.get(Question, question_id, with_for_update=True)
    if not q or q.company_id != co.id:
        raise ApiError(404, "not found")
    if body.hide:
        q.data = {**q.data, "status": "hidden"}
        db.commit()
        return q.data
    text = body.answer.strip()[:2000]
    if not text:
        raise ApiError(400, "write an answer")
    first = q.data.get("status") != "answered"
    q.data = {**q.data, "a": text, "status": "answered", "public": body.public, "answeredAt": now(), "answeredBy": co.email[:80]}
    person = db.get(Candidate, q.candidate_id, with_for_update=True)
    if person and first:  # tell the person who asked
        role = db.get(Role, q.role_id)
        change(person, "Question answered")
        if person.data.get("email"):
            send_message(db, co, person, "email", person.data["email"], f"Your question about {role.title}",
                         f"Hi {first_name(person.data)},\n\nYou asked: \"{q.data['q']}\"\n\n{text}\n\n"
                         f"See all answers about this role, and ask more, on your application page: {BASE_URL}/c/{person.data.get('token', '')}\n\nThanks,\nThe hiring team")
    db.commit()
    return q.data
