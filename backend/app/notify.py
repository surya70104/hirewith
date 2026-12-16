"""Emails to the company about its own hiring: a new applicant, a question and so on (FEAT-034)."""
import threading

from .company import settings_of

DEFAULTS = {"applicant": True, "question": True, "withdrew": False, "activity": False, "remindMe": True, "remindCandidates": True}


def choices(s: dict) -> dict:
    saved = s.get("notify") if isinstance(s.get("notify"), dict) else {}
    return {k: bool(saved.get(k, v)) for k, v in DEFAULTS.items()}


def send_now(company_id: str, subject: str, text: str) -> str:
    """"sent", "failed", or "no-email" when nothing is set up to send with. Never raises."""
    import httpx

    from . import google
    from .db import Company, Session
    from .messaging import can_email, deliver

    with Session() as db:
        co = db.get(Company, company_id)
        if not co:
            return "no-email"
        s = settings_of(db, company_id)
        if can_email(s):
            return "sent" if deliver(company_id, s, "email", co.email, subject, text)[0] == "sent" else "failed"
        try:  # the company's own Gmail, when Google was connected with permission to send
            return "sent" if google.gmail_send(db, co, co.email, subject, text) == "sent" else "no-email"
        except (ValueError, httpx.HTTPError):
            return "failed"


def company(db, company_id: str, kind: str, subject: str, text: str) -> None:
    """Tells the company by email when it asked for this kind of news. Sent a moment later, outside the request."""
    if choices(settings_of(db, company_id)).get(kind):
        threading.Timer(2, send_now, (company_id, "Hirewith: " + subject, text[:3000])).start()
