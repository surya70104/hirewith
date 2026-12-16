"""Interview reminders: a day before and an hour before, to the candidate and to the company (FEAT-035)."""
import logging
import os
import threading
import time
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import select

from . import google, notify
from .company import settings_of
from .core import now
from .db import Candidate, Company, Role, Session
from .deps import plan_of
from .journey import change, first_name, record_message, send_message, wa_number
from .messaging import can_email
from .scheduling import interview_message
from .times import in_ist, parse_time

log = logging.getLogger("hirewith.reminders")
DAY = timedelta(hours=24)


def due(iv: dict, at_now: datetime) -> list[str]:
    """The reminders that are due now: only for interviews the recruiter sent, and only while they still help."""
    when, sent = parse_time(iv.get("at")), parse_time(iv.get("sentAt"))
    if not when or not sent or iv.get("status") not in ("scheduled", "rescheduled"):
        return []
    left, done, out = when - at_now, iv.get("reminded") or {}, []
    if timedelta(hours=3) < left <= DAY and "day" not in done and sent <= when - DAY:
        out.append("day")
    if timedelta(0) < left <= timedelta(minutes=65) and "hour" not in done and sent <= when - timedelta(hours=2):
        out.append("hour")
    return out


def remind_candidate(db, co: Company, role: Role, row, iv: dict) -> None:
    c, s = row.data, settings_of(db, co.id)
    if not c.get("outreachOk") or c.get("consent") is False:
        return
    subject = f"Reminder: interview for {role.title}"
    text = interview_message(role, c, iv, co).replace("your interview for", "a reminder: your interview for", 1)
    if c.get("email"):
        if can_email(s):
            send_message(db, co, row, "email", c["email"], subject, text)
        else:
            try:  # the company's own Gmail, when Google was connected with permission to send
                if google.gmail_send(db, co, c["email"], subject, text) == "sent":
                    record_message(db, co, row, "email", c["email"], subject, text, "sent", "via Gmail, reminder")
            except (ValueError, httpx.HTTPError) as exc:
                record_message(db, co, row, "email", c["email"], subject, text, "failed", str(exc)[:200])
    if wa_number(c.get("phone")) and plan_of(co)["whatsapp"] and s.get("waToken") and s.get("waPhoneId") and s.get("waInterviewTemplate"):
        details = f"{in_ist(iv.get('at'))}, " + (f"online: {iv['link']}" if iv.get("link") else iv.get("mode", "online"))
        from .deps import BASE_URL
        send_message(db, co, row, "whatsapp", c["phone"], subject, text, [first_name(c), role.title, details, f"{BASE_URL}/c/{c.get('token', '')}"], s["waInterviewTemplate"])


def process(candidate_id: str, at_now: datetime) -> int:
    with Session() as db:
        row = db.get(Candidate, candidate_id, with_for_update=True)
        if not row:
            return 0
        role, co = db.get(Role, row.role_id), db.get(Company, row.company_id)
        pick = notify.choices(settings_of(db, co.id))
        ivs, todo = [dict(x) for x in row.data.get("interviews", [])], []
        for iv in ivs:
            kinds = due(iv, at_now)
            if kinds:  # the later reminder wins; one that was missed is not sent late
                iv["reminded"] = {**(iv.get("reminded") or {}), **{k: now() for k in kinds}}
                todo.append((iv, kinds[-1]))
        if not todo:
            return 0
        change(row, interviews=ivs)
        db.commit()  # marked before sending, so a failure never sends twice
        for iv, kind in todo:
            if pick["remindCandidates"]:
                remind_candidate(db, co, role, row, iv)
            if pick["remindMe"]:
                lead = "tomorrow" if kind == "day" else "in about an hour"
                notify.send_now(co.id, f"Hirewith: interview {lead}: {row.data.get('name', '')}",
                                f"Interview {lead}.\n\n{row.data.get('name', '')} for {role.title}\n{in_ist(iv.get('at'))}\n" + (f"{iv['link']}\n" if iv.get("link") else ""))
        db.commit()
        return len(todo)


def run_once(at_now: datetime | None = None) -> int:
    at_now = at_now or datetime.now(timezone.utc)
    with Session() as db:
        ids = [r.id for r in db.scalars(select(Candidate)) if any(due(iv, at_now) for iv in r.data.get("interviews") or [])]
    count = 0
    for candidate_id in ids:
        try:
            count += process(candidate_id, at_now)
        except Exception:  # one bad record must not stop the others
            log.exception("reminder failed for %s", candidate_id)
    return count


def loop() -> None:
    while True:
        try:
            run_once()
        except Exception:
            log.exception("reminder run failed")
        time.sleep(300)


def start() -> None:
    if os.environ.get("HIRING_NO_SCHEDULER") != "1":
        threading.Thread(target=loop, daemon=True, name="reminders").start()
