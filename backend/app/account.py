"""The Account page: profile and logo, notifications, active sessions, connected apps, data download (FEAT-034)."""
import base64
import binascii
import json
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import delete, select

from . import google, notify
from .company import logo_version, save_settings, settings_of
from .core import now, now_ms, token_hash
from .db import (Activity, Candidate, Company, GoogleAccount, Hire, LinkedInAccount, LoginSession, Message, Question, Resume, Role,
                 RoleTemplate, SessionInfo, Task)
from .deps import COOKIE, MAX_AGE, ApiError, database, signed_in
from .messaging import zoho_ready
from .models import Body
from .telegram import CHAT

router = APIRouter(tags=["Account"])
LOGO_MAX = 150_000


def profile_of(co: Company, s: dict) -> dict:
    return {"name": co.name, "email": co.email, "phone": s.get("phone", ""), "website": s.get("website", ""), "logo": logo_version(s),
            "notify": notify.choices(s)}


@router.get("/api/account")
def account(co: Company = Depends(signed_in), db=Depends(database)):
    return profile_of(co, settings_of(db, co.id))


class Profile(Body):
    name: str = ""
    phone: str = ""
    website: str = ""


@router.put("/api/account/profile")
def save_profile(body: Profile, co: Company = Depends(signed_in), db=Depends(database)):
    name, phone, website = body.name.strip(), re.sub(r"\s+", " ", body.phone.strip()), body.website.strip()
    if not 1 <= len(name) <= 80:
        raise ApiError(400, "Enter the company name (up to 80 characters)")
    if not re.fullmatch(r"[+0-9 ()-]{0,20}", phone):
        raise ApiError(400, "The phone number can have digits, spaces, + ( ) and - only")
    if website and not re.fullmatch(r"https?://[^\s<>\"']{3,200}", website):
        raise ApiError(400, "The website must start with http:// or https://")
    co.name = name
    s = settings_of(db, co.id)
    save_settings(db, co.id, {**s, "phone": phone, "website": website})
    db.commit()
    return profile_of(co, settings_of(db, co.id))


def image_kind(raw: bytes) -> str:
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if raw.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    return ""


class Logo(Body):
    data: str = ""


@router.put("/api/account/logo")
def save_logo(body: Logo, co: Company = Depends(signed_in), db=Depends(database)):
    found = re.fullmatch(r"data:image/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)", body.data)
    try:
        raw = base64.b64decode(found.group(1), validate=True) if found else b""
    except binascii.Error:
        raw = b""
    kind = image_kind(raw)
    if not kind:
        raise ApiError(400, "The logo must be a PNG, JPEG or WebP picture")
    if len(raw) > LOGO_MAX:
        raise ApiError(400, "The logo is too big. Keep it under 150 KB")
    save_settings(db, co.id, {**settings_of(db, co.id), "logo": {"mime": kind, "b64": base64.b64encode(raw).decode()}})
    db.commit()
    return profile_of(co, settings_of(db, co.id))


@router.delete("/api/account/logo")
def remove_logo(co: Company = Depends(signed_in), db=Depends(database)):
    save_settings(db, co.id, {k: v for k, v in settings_of(db, co.id).items() if k != "logo"})
    db.commit()
    return profile_of(co, settings_of(db, co.id))


@router.get("/api/public/logo/{company_id}")
def logo(company_id: str, db=Depends(database)):
    picture = settings_of(db, company_id).get("logo")
    if not (isinstance(picture, dict) and picture.get("mime") in ("image/png", "image/jpeg", "image/webp")):
        raise ApiError(404, "not found")
    return Response(base64.b64decode(picture["b64"]), media_type=picture["mime"], headers={"Cache-Control": "public, max-age=3600"})


class Choices(Body):
    applicant: bool | None = None
    question: bool | None = None
    withdrew: bool | None = None
    activity: bool | None = None
    remindMe: bool | None = None
    remindCandidates: bool | None = None


@router.put("/api/account/notify")
def save_notify(body: Choices, co: Company = Depends(signed_in), db=Depends(database)):
    s = settings_of(db, co.id)
    save_settings(db, co.id, {**s, "notify": {**notify.choices(s), **body.model_dump(exclude_none=True)}})
    db.commit()
    return profile_of(co, settings_of(db, co.id))


@router.post("/api/account/notify/test")
def test_notify(co: Company = Depends(signed_in)):
    result = notify.send_now(co.id, "Hirewith: test notification", f"This is a test from Hirewith for {co.name}. News about your hiring will arrive at this address.")
    if result == "no-email":
        raise ApiError(400, "Nothing is set up to send email yet. Connect Google with permission to send email, or Zoho Mail, in Messaging settings")
    if result == "failed":
        raise ApiError(400, "The email could not be sent. Check the email settings in Messaging settings")
    return {"ok": True, "to": co.email}


def when(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@router.get("/api/account/sessions")
def sessions(request: Request, co: Company = Depends(signed_in), db=Depends(database)):
    db.execute(delete(LoginSession).where(LoginSession.company_id == co.id, LoginSession.created_ms < now_ms() - MAX_AGE * 1000))
    rows = db.scalars(select(LoginSession).where(LoginSession.company_id == co.id).order_by(LoginSession.created_ms.desc())).all()
    info = {i.token_hash: i for i in db.scalars(select(SessionInfo).where(SessionInfo.token_hash.in_([r.token_hash for r in rows])))}
    db.commit()
    current = token_hash(request.cookies.get(COOKIE, ""))
    return [{"id": r.token_hash, "device": (info[r.token_hash].device if r.token_hash in info else "") or "Unknown device",
             "ip": info[r.token_hash].ip if r.token_hash in info else "", "signedInAt": when(r.created_ms), "current": r.token_hash == current} for r in rows]


@router.delete("/api/account/sessions/{session_id}")
def sign_out_one(session_id: str, request: Request, response: Response, co: Company = Depends(signed_in), db=Depends(database)):
    row = db.get(LoginSession, session_id)
    if not row or row.company_id != co.id:
        raise ApiError(404, "not found")
    db.execute(delete(SessionInfo).where(SessionInfo.token_hash == session_id))
    db.delete(row)
    db.commit()
    mine = session_id == token_hash(request.cookies.get(COOKIE, ""))
    if mine:
        response.delete_cookie(COOKIE)
    return {"ok": True, "current": mine}


@router.post("/api/account/sessions/sign-out-others")
def sign_out_others(request: Request, co: Company = Depends(signed_in), db=Depends(database)):
    keep = token_hash(request.cookies.get(COOKIE, ""))
    ids = db.scalars(select(LoginSession.token_hash).where(LoginSession.company_id == co.id, LoginSession.token_hash != keep)).all()
    db.execute(delete(SessionInfo).where(SessionInfo.token_hash.in_(ids)))
    db.execute(delete(LoginSession).where(LoginSession.token_hash.in_(ids)))
    db.commit()
    return {"signedOut": len(ids)}


@router.get("/api/account/connections")
def connections(co: Company = Depends(signed_in), db=Depends(database)):
    s = settings_of(db, co.id)
    linked, gmail = db.get(LinkedInAccount, co.id), db.get(GoogleAccount, co.id)
    live = bool(linked and linked.expires_ms > now_ms())
    mail = zoho_ready(s) or bool(s.get("resendKey") and s.get("fromEmail"))
    return [
        {"id": "linkedin", "name": "LinkedIn", "connected": live, "disconnect": {"method": "POST", "path": "/linkedin/auth/disconnect"} if linked else None,
         "detail": linked.name if live else "Connection ended, connect again from a role's Post & Share tab" if linked else "Connect from a role's Post & Share tab"},
        {"id": "google", "name": "Google Calendar, Meet and Gmail", "connected": bool(gmail), "disconnect": {"method": "POST", "path": "/google/disconnect"} if gmail else None,
         "detail": gmail.email if gmail else "Connect in Messaging settings" if google.ready() else "Not set up on this server"},
        {"id": "email", "name": "Email from your own address", "connected": mail,
         "disconnect": {"method": "DELETE", "path": "/settings/zoho"} if zoho_ready(s) else None,
         "detail": f"Zoho Mail as {s['zohoFrom']}" if zoho_ready(s) else f"Resend as {s['fromEmail']}" if mail else "Not set up. Gmail is used when Google is connected"},
        {"id": "whatsapp", "name": "WhatsApp Cloud API", "connected": bool(s.get("waToken") and s.get("waPhoneId")), "disconnect": None,
         "detail": ("Automatic interview messages on" if s.get("waInterviewTemplate") else "Connected, no interview template yet") if s.get("waToken") and s.get("waPhoneId")
         else "Not set up. The Send button opens WhatsApp instead"},
        {"id": "telegram", "name": "Telegram channel", "connected": bool(s.get("telegramToken") and CHAT.fullmatch(s.get("telegramChat", ""))),
         "disconnect": None, "detail": s.get("telegramChat", "") if s.get("telegramToken") else "Not set up"},
    ]


@router.get("/api/account/export")
def export(co: Company = Depends(signed_in), db=Depends(database)):
    """Everything the company owns, as one file. No passwords, keys or tokens, and no resume files."""
    def mine(table):
        return db.scalars(select(table).where(table.company_id == co.id)).all()

    people = mine(Candidate)
    resumes = db.execute(select(Resume.candidate_id, Resume.name, Resume.kind, Resume.at).join(Candidate, Candidate.id == Resume.candidate_id).where(Candidate.company_id == co.id)).all()
    s = settings_of(db, co.id)
    data = {
        "exportedAt": now(), "about": "Your Hirewith data. It holds no passwords, keys or tokens. Resumes are listed by name only.",
        "company": {"name": co.name, "email": co.email, "plan": co.plan, "createdAt": co.created_at, "phone": s.get("phone", ""), "website": s.get("website", "")},
        "roles": [{"id": r.id, "slug": r.slug, "title": r.title, "status": r.status, "createdAt": r.created_at, "form": r.form, "journey": r.journey} for r in mine(Role)],
        "candidates": [{k: v for k, v in c.data.items() if k != "token"} for c in people],
        "resumes": [{"candidateId": r[0], "name": r[1], "type": r[2], "at": r[3]} for r in resumes],
        "messages": [m.data for m in mine(Message)], "questions": [q.data for q in mine(Question)], "activity": [a.data for a in mine(Activity)],
        "tasks": [t.data for t in mine(Task)], "roleTemplates": [t.data for t in mine(RoleTemplate)],
        "hires": [{"candidateId": h.candidate_id, "roleId": h.role_id, "name": h.name, "at": h.ts} for h in mine(Hire)],
    }
    return Response(json.dumps(data, ensure_ascii=False, default=str, indent=1), media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="hirewith-data-{now()[:10]}.json"'})
