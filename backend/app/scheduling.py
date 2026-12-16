"""Interviews, the work calendar and the calendar feed. Carried over from server.js."""
import re
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlencode

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select

from .company import save_settings, settings_of
from .vault import unseal
from .times import IST, in_ist, parse_time
from .candidates import for_company
import httpx

from . import google
from .core import new_id, now
from .db import Candidate, Company, CompanySettings, Question, Role, Task
from .deps import ApiError, BASE_URL, database, plan_of, public_name, signed_in
from .journey import change, first_name, record_message, send_message, wa_number
from .messaging import can_email
from .models import Body

router = APIRouter()
STATUSES = ("scheduled", "tbd", "done", "no-show", "cancelled", "rescheduled")
TASK_TYPES = ("portal", "review", "prep", "interview-prep", "client", "followup", "sourcing", "other")


def iso(when: datetime) -> str:
    return when.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def ist_day(value) -> str:
    return parse_time(value).astimezone(IST).date().isoformat()


def clean_interview(sent: dict, old: dict) -> dict:
    if "at" in sent:
        when = parse_time(sent.get("at"))
        at = iso(when) if when else ""
    else:
        at = old.get("at", "")
    link = old.get("link", "")
    if "link" in sent:
        link = str(sent.get("link") or "").strip()
        link = link[:300] if re.fullmatch(r"https://\S+", link) else ""
    rating = old.get("rating")
    if "rating" in sent:
        value = str(sent.get("rating") or "")
        rating = int(value) if value in ("1", "2", "3", "4", "5") else None
    status = sent.get("status") if sent.get("status") in STATUSES else old.get("status") or ("scheduled" if at else "tbd")
    return {"at": at, "mode": "in-person" if sent.get("mode", old.get("mode")) == "in-person" else "online", "link": link,
            "interviewer": str(sent.get("interviewer", old.get("interviewer", "")) or "")[:120], "status": status, "rating": rating,
            "notes": str(sent.get("notes", old.get("notes", "")) or "")[:4000], "label": str(sent.get("label", old.get("label", "")) or "")[:120]}


def interview_message(role: Role, c: dict, iv: dict, co: Company) -> str:
    """What the candidate gets, by WhatsApp or email. The office address is never sent here."""
    when = in_ist(iv["at"]) if iv.get("at") else "a time we will confirm with you shortly"
    if iv.get("mode") == "online":
        where = f"online. Join here: {iv['link']}" if iv.get("link") else "online; we will send the meeting link before the call"
    else:
        where = "in person at our office in Hyderabad. We will share the address and directions separately"
    company = public_name(role.form, co)
    return (f"Hi {first_name(c)}, your interview for the {role.title} role{' at ' + company if company else ''} is on {when}, {where}.\n\n"
            "Please keep your resume handy and reply here to confirm. If the time doesn't work, tell us and we'll find another slot.\n\n"
            f"Your application page: {BASE_URL}/c/{c.get('token', '')}\n\nThanks,\nWhhoohh Hiring")


def google_link(role: Role, c: dict, iv: dict) -> str:
    """Opens a prefilled Google Calendar event: add Meet there, then save to email the invitation."""
    start = parse_time(iv.get("at"))
    if not start:
        return ""
    stamp = lambda d: d.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    query = {"action": "TEMPLATE", "text": f"Interview: {c.get('name')} - {role.title}", "dates": f"{stamp(start)}/{stamp(start + timedelta(minutes=45))}",
             "details": f"{role.title} interview ({iv.get('mode')}).\nCandidate page in Hirewith: {BASE_URL}/\nApplication: {BASE_URL}/c/{c.get('token', '')}",
             "add": c.get("email") or ""}
    return "https://calendar.google.com/calendar/render?" + urlencode(query)


def mine(db, co: Company):
    """The company's candidates with their roles."""
    roles = {r.id: r for r in db.scalars(select(Role).where(Role.company_id == co.id))}
    people = [c for c in db.scalars(select(Candidate).where(Candidate.company_id == co.id)) if c.role_id in roles]
    return roles, people


def own(db, co: Company, candidate_id: str):
    row = db.get(Candidate, candidate_id, with_for_update=True)
    if not row or row.company_id != co.id:
        raise ApiError(404, "not found")
    return row, db.get(Role, row.role_id)


def one_interview(row, interview_id: str) -> dict:
    iv = next((x for x in row.data.get("interviews", []) if x["id"] == interview_id), None)
    if not iv:
        raise ApiError(404, "interview not found")
    return iv


@router.post("/api/candidates/{candidate_id}/interviews", status_code=201, tags=["Interviews"])
def add_interview(candidate_id: str, body: dict, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    iv = {"id": new_id("i_"), **clean_interview(body, {}), "createdAt": now(), "by": co.email}
    # the Meet link and invite, when the recruiter left the box ticked
    problem = google.sync(db, co, role, row.data, iv, create=True) if body.get("calendar") is True else ""
    change(row, f"Interview {iv['status']}: {in_ist(iv['at'])} ({iv['mode']})", interviews=[*row.data.get("interviews", []), iv])
    db.commit()
    return {**for_company(row, role, co), "interview": {**iv, "googleError": problem}}


@router.put("/api/candidates/{candidate_id}/interviews/{interview_id}", tags=["Interviews"])
def update_interview(candidate_id: str, interview_id: str, body: dict, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    old = one_interview(row, interview_id)
    iv = {**old, **clean_interview(body, old), "updatedAt": now()}
    if iv["at"] != old.get("at"):  # the candidate has not been told the new time: reminders wait for Send
        iv.pop("sentAt", None)
        iv["reminded"] = {}
    moved = any(iv.get(k) != old.get(k) for k in ("at", "mode", "link")) or "cancelled" in (iv["status"], old.get("status"))
    problem = google.sync(db, co, role, row.data, iv) if moved else ""
    change(row, f"Interview updated: {iv['status']}" + (f", rated {iv['rating']}/5" if iv["rating"] else ""),
           interviews=[iv if x["id"] == interview_id else x for x in row.data["interviews"]])
    db.commit()
    return {**for_company(row, role, co), "interview": {**iv, "googleError": problem}}


@router.delete("/api/candidates/{candidate_id}/interviews/{interview_id}", tags=["Interviews"])
def delete_interview(candidate_id: str, interview_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    google.remove(db, co, one_interview(row, interview_id))
    change(row, interviews=[x for x in row.data["interviews"] if x["id"] != interview_id])
    db.commit()
    return for_company(row, role, co)


@router.get("/api/candidates/{candidate_id}/interviews/{interview_id}/message", tags=["Interviews"])
def message_for(candidate_id: str, interview_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    iv = one_interview(row, interview_id)
    return {"text": interview_message(role, row.data, iv, co), "gcal": google_link(role, row.data, iv)}


@router.post("/api/candidates/{candidate_id}/interviews/{interview_id}/send", tags=["Interviews"])
def send_details(candidate_id: str, interview_id: str, body: dict | None = None, co: Company = Depends(signed_in), db=Depends(database)):
    """Tells the candidate the time and link by email and WhatsApp.

    Each channel is sent for real when it is connected. Otherwise the reply carries a link that opens the
    recruiter's own app with the message ready, so the recruiter only presses send there.
    """
    row, role = own(db, co, candidate_id)
    iv = one_interview(row, interview_id)
    c = row.data
    if not c.get("outreachOk"):
        raise ApiError(403, "approve outreach for this candidate first (sourced profiles need your approval)")
    text, subject, s = interview_message(role, c, iv, co), f"Interview for {role.title}", settings_of(db, co.id)
    wanted = (body or {}).get("channels") or ["email", "whatsapp"]
    out = {"text": text}
    gmail = ""
    if "email" in wanted and c.get("email") and not can_email(s):
        try:  # the company's own Gmail, when Google was connected with permission to send
            gmail = google.gmail_send(db, co, c["email"], subject, text)
        except (ValueError, httpx.HTTPError) as exc:
            gmail = "failed"
            record_message(db, co, row, "email", c["email"], subject, text, "failed", str(exc)[:200])
        if gmail == "sent":
            record_message(db, co, row, "email", c["email"], subject, text, "sent", "via Gmail")
    if "email" not in wanted:
        pass
    elif not c.get("email"):
        out["email"] = {"status": "no-email"}
    elif can_email(s):
        out["email"] = {"status": send_message(db, co, row, "email", c["email"], subject, text)}
    elif gmail in ("sent", "failed"):
        out["email"] = {"status": gmail}
    else:  # not connected, or connected before Gmail was asked for
        out["email"] = {"status": "manual", "url": f"mailto:{quote(c['email'])}?subject={quote(subject)}&body={quote(text)}", "reconnect": gmail == "not-allowed"}
    number = wa_number(c.get("phone"))
    if "whatsapp" not in wanted:
        pass
    elif not number:
        out["whatsapp"] = {"status": "no-number"}
    elif plan_of(co)["whatsapp"] and s.get("waToken") and s.get("waPhoneId") and s.get("waInterviewTemplate"):
        details = f"{in_ist(iv.get('at'))}, " + (f"online: {iv['link']}" if iv.get("link") else iv.get("mode", "online"))
        values = [first_name(c), role.title, details, f"{BASE_URL}/c/{c.get('token', '')}"]
        out["whatsapp"] = {"status": send_message(db, co, row, "whatsapp", c["phone"], subject, text, values, s["waInterviewTemplate"])}
    else:
        out["whatsapp"] = {"status": "manual", "url": f"https://wa.me/{number}?text={quote(text)}"}
    told = [{**x, "sentAt": now(), "reminded": {}} if x["id"] == interview_id else x for x in row.data["interviews"]]  # reminders start from here
    change(row, "Interview details: " + ", ".join(f"{k} {out[k]['status']}" for k in ("email", "whatsapp") if k in out), interviews=told)
    db.commit()
    return out


@router.get("/api/interviews", tags=["Interviews"])
def interviews(days: int = 14, co: Company = Depends(signed_in), db=Depends(database)):
    start, end = datetime.now(timezone.utc) - timedelta(hours=18), datetime.now(timezone.utc) + timedelta(days=min(max(days, 1), 90))
    roles, people = mine(db, co)
    rows = []
    for person in people:
        c, role = person.data, roles[person.role_id]
        for iv in c.get("interviews", []):
            when = parse_time(iv.get("at"))
            if when and (when < start or when > end) and iv.get("status") != "tbd":
                continue
            rows.append({**iv, "when": in_ist(iv.get("at")), "gcal": google_link(role, c, iv), "message": interview_message(role, c, iv, co),
                         "candidate": {"id": person.id, "name": c.get("name"), "phone": c.get("phone"), "waNumber": wa_number(c.get("phone")), "email": c.get("email"), "score": c.get("score"),
                                       "selfLink": f"{BASE_URL}/c/{c.get('token', '')}", "hasResume": bool(c.get("resume") or c.get("resumeUrl"))},
                         "role": {"id": role.id, "title": role.title}})
    return sorted(rows, key=lambda r: r.get("at") or "9999")


def clean_task(sent: dict, old: dict) -> dict:
    if "at" in sent:
        when = parse_time(sent.get("at"))
        at = iso(when) if when else ""
    else:
        at = old.get("at", "")
    try:
        minutes = int(float(sent.get("minutes", old.get("minutes", 30)) or 30))
    except (ValueError, TypeError, OverflowError):
        minutes = 30
    return {"title": str(sent.get("title", old.get("title", "")) or "").strip()[:160] or "Task",
            "type": sent.get("type") if sent.get("type") in TASK_TYPES else old.get("type", "other"), "at": at,
            "minutes": min(max(minutes, 5), 600), "roleId": str(sent.get("roleId", old.get("roleId", "")) or ""),
            "status": sent.get("status") if sent.get("status") in ("open", "done", "skipped") else old.get("status", "open"),
            "notes": str(sent.get("notes", old.get("notes", "")) or "")[:2000], "assignee": str(sent.get("assignee", old.get("assignee", "")) or "")[:80]}


def calendar_items(db, co: Company, start: datetime, end: datetime, role_id: str) -> list[dict]:
    """Interviews and tasks, plus suggested work for today worked out from what is waiting."""
    all_roles, people = mine(db, co)
    roles = {rid: r for rid, r in all_roles.items() if not role_id or rid == role_id}
    inside = lambda at: (when := parse_time(at)) is not None and start <= when < end
    items = []
    for person in people:
        if person.role_id not in roles:
            continue
        for iv in person.data.get("interviews", []):
            if iv.get("status") == "cancelled" or (iv.get("at") and not inside(iv["at"])):
                continue
            items.append({"kind": "interview", "id": iv["id"], "candidateId": person.id, "at": iv.get("at", ""), "minutes": 45,
                          "title": f"Interview: {person.data.get('name')}", "roleId": person.role_id, "role": roles[person.role_id].title,
                          "mode": iv.get("mode"), "link": iv.get("link", ""), "status": iv.get("status"), "rating": iv.get("rating")})
    tasks = [t.data for t in db.scalars(select(Task).where(Task.company_id == co.id))]
    for t in tasks:
        if (role_id and t.get("roleId") != role_id) or (t.get("at") and not inside(t["at"])):
            continue
        items.append({"kind": "task", **t, "role": roles[t["roleId"]].title if t.get("roleId") in roles else ""})

    moment = datetime.now(timezone.utc)
    today = moment.astimezone(IST).date()
    at = lambda hour, minute=0: iso(datetime(today.year, today.month, today.day, hour, minute, tzinfo=IST))
    if start <= parse_time(at(0)) < end:
        have = {t.get("title") for t in tasks if t.get("at") and ist_day(t["at"]) == today.isoformat()}

        def suggest(**item):
            if item["title"] not in have:
                items.append({"kind": "suggested", **item})

        for item in [x for x in items if x["kind"] == "interview" and x["at"] and ist_day(x["at"]) == today.isoformat()]:
            suggest(type="interview-prep", title=f"Prep: read {item['title'].replace('Interview: ', '')}'s resume and answers",
                    at=iso(parse_time(item["at"]) - timedelta(minutes=30)), minutes=15, roleId=item["roleId"], role=item["role"])
        for role in (r for r in roles.values() if r.status == "open"):
            applied = [p.data for p in people if p.role_id == role.id]
            first = role.journey[0]["id"] if role.journey else ""
            fresh = sum(1 for c in applied if not c.get("sourced") and c.get("stageId") == first
                        and (moment - (parse_time(c.get("createdAt")) or moment)).total_seconds() < 36 * 3600)
            if fresh:
                suggest(type="review", title=f"Review {fresh} new applicant{'s' if fresh > 1 else ''}: {role.title}", at=at(10), minutes=min(15 + fresh * 3, 90), roleId=role.id, role=role.title)
            waiting = sum(1 for q in db.scalars(select(Question).where(Question.role_id == role.id)) if q.data.get("status") == "open")
            if waiting:
                suggest(type="followup", title=f"Answer {waiting} applicant question{'s' if waiting > 1 else ''}: {role.title}", at=at(10, 30), minutes=15, roleId=role.id, role=role.title)
            strong = sum(1 for c in applied if (c.get("score") or 0) >= 70)
            if strong < 5:
                suggest(type="sourcing", title=f"Source more for {role.title} (only {strong} strong so far): LinkedIn, Naukri", at=at(11, 30), minutes=45, roleId=role.id, role=role.title)
        limits = settings_of(db, co.id).get("li")
        if limits and not limits.get("paused"):
            suggest(type="portal", title="LinkedIn: send today's invites and greet new connections", at=at(9, 30), minutes=20, roleId="", role="")
    return sorted(items, key=lambda i: i.get("at") or "9999")


@router.get("/api/calendar", tags=["Calendar"])
def calendar(request: Request, co: Company = Depends(signed_in), db=Depends(database)):
    params = request.query_params
    start = parse_time(params.get("from")) if params.get("from") else datetime.now(timezone.utc) - timedelta(days=1)
    end = parse_time(params.get("to")) if params.get("to") else (start + timedelta(days=8) if start else None)
    if not start or not end or end - start > timedelta(days=62):
        raise ApiError(400, "bad range")
    roles = db.scalars(select(Role).where(Role.company_id == co.id))
    return {"items": calendar_items(db, co, start, end, params.get("roleId", "")), "roles": [{"id": r.id, "title": r.title, "status": r.status} for r in roles]}


def own_task(db, co: Company, task_id: str) -> Task:
    row = db.get(Task, task_id, with_for_update=True)
    if not row or row.company_id != co.id:
        raise ApiError(404, "not found")
    return row


def with_own_role(db, co: Company, task: dict) -> dict:
    role = db.get(Role, task["roleId"]) if task["roleId"] else None
    return {**task, "roleId": role.id if role and role.company_id == co.id else ""}


@router.post("/api/tasks", status_code=201, tags=["Calendar"])
def add_task(body: dict, co: Company = Depends(signed_in), db=Depends(database)):
    task_id, ts = new_id("k_"), now()
    data = {"id": task_id, "companyId": co.id, **with_own_role(db, co, clean_task(body, {})), "createdAt": ts, "by": co.email}
    db.add(Task(id=task_id, company_id=co.id, ts=ts, data=data))
    db.commit()
    return data


@router.put("/api/tasks/{task_id}", tags=["Calendar"])
def update_task(task_id: str, body: dict, co: Company = Depends(signed_in), db=Depends(database)):
    row = own_task(db, co, task_id)
    row.data = {**row.data, **with_own_role(db, co, clean_task(body, row.data)), "updatedAt": now()}
    db.commit()
    return row.data


@router.delete("/api/tasks/{task_id}", tags=["Calendar"])
def delete_task(task_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    db.delete(own_task(db, co, task_id))
    db.commit()
    return {"ok": True}


def feed_reply(token: str) -> dict:
    url = f"{BASE_URL}/ics/{token}.ics"
    google = "https://calendar.google.com/calendar/r?cid=" + quote("webcal://" + re.sub(r"^https?://", "", url), safe="")
    return {"url": url, "google": google}


@router.get("/api/interviews/feed", tags=["Interviews"])
def feed(co: Company = Depends(signed_in), db=Depends(database)):
    s = settings_of(db, co.id)
    if not s.get("icsToken"):
        s["icsToken"] = secrets.token_hex(20)
        save_settings(db, co.id, s)
        db.commit()
    return feed_reply(s["icsToken"])


@router.post("/api/interviews/feed", tags=["Interviews"])
def new_feed(co: Company = Depends(signed_in), db=Depends(database)):
    """A new secret address; the old one stops working."""
    s = {**settings_of(db, co.id), "icsToken": secrets.token_hex(20)}
    save_settings(db, co.id, s)
    db.commit()
    return feed_reply(s["icsToken"])


def escape_ics(text) -> str:
    return re.sub(r"\r?\n", r"\\n", str(text or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,"))


@router.get("/ics/{token}.ics", include_in_schema=False)
def calendar_file(token: str, db=Depends(database)):
    """Google Calendar, Outlook or Apple Calendar subscribe to this secret address."""
    owner = next((s.company_id for s in db.scalars(select(CompanySettings)) if unseal(s.data.get("icsToken", "")) == token), None) if re.fullmatch(r"[a-f0-9]{40}", token) else None
    if not owner:
        raise ApiError(404, "not found")
    co = db.get(Company, owner)
    roles, people = mine(db, co)
    stamp = lambda d: d.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Whhoohh//Hirewith//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
           f"X-WR-CALNAME:{escape_ics('Hirewith interviews - ' + co.name)}", "X-WR-TIMEZONE:Asia/Kolkata"]
    for person in people:
        c, role = person.data, roles[person.role_id]
        for iv in c.get("interviews", []):
            if iv.get("status") == "cancelled":
                continue
            where = (f"Join: {iv['link']}" if iv.get("link") else "Online, link to be added") if iv.get("mode") == "online" else "In person"
            details = f"{role.title}. {where}" + (f". Interviewer: {iv['interviewer']}" if iv.get("interviewer") else "") + (f"\nNotes: {iv['notes']}" if iv.get("notes") else "")
            out += ["BEGIN:VEVENT", f"UID:{iv['id']}@hirewith.whhoohh.com", f"DTSTAMP:{stamp(parse_time(iv.get('updatedAt') or iv.get('createdAt') or now()))}"]
            start = parse_time(iv.get("at"))
            if start:
                out += [f"DTSTART:{stamp(start)}", f"DTEND:{stamp(start + timedelta(minutes=45))}"]
            else:
                day = ist_day(iv.get("createdAt") or now()).replace("-", "")
                out += [f"DTSTART;VALUE=DATE:{day}", f"DTEND;VALUE=DATE:{day}"]
            status = iv.get("status")
            summary = f"{'' if start else '(time TBC) '}Interview: {c.get('name')} - {role.title}" + (f" [{status}]" if status not in ("scheduled", "tbd") else "")
            place = (iv.get("link") or "Online") if iv.get("mode") == "online" else "In person, Hyderabad"
            out += [f"SUMMARY:{escape_ics(summary)}", f"DESCRIPTION:{escape_ics(details)}", f"LOCATION:{escape_ics(place)}"]
            if iv.get("link"):
                out.append(f"URL:{iv['link']}")
            out.append("END:VEVENT")
    out.append("END:VCALENDAR")
    folded = ["\r\n ".join(line[i:i + 74] for i in range(0, len(line), 74)) for line in out]
    return Response("\r\n".join(folded) + "\r\n", media_type="text/calendar; charset=utf-8")
