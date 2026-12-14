"""Import, sourced profiles, the approval queue, search links, the sourcing agent and the LinkedIn tracker.

Carried over from server.js. LinkedIn invites and messages are always sent by a person (ADR-0003); this keeps
track of them and enforces the limits.
"""
import hashlib
import ipaddress
import json
import os
import re
import secrets
import socket
import threading
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlencode, urlsplit

import httpx
from fastapi import APIRouter, Depends, Request
from sqlalchemy import delete, select

from .candidates import for_company, rescore
from .company import save_settings, settings_of
from .core import new_id, now, split_list
from .db import Activity, ApiKey, Candidate, Company, Message, RoleSourcing, Role, Run, Session
from .deps import ApiError, COOKIE, database, plan_of, public_name, signed_in
from .journey import change, draft_outreach, first_name, move, record_message
from .models import Body
from .scoring import hard_requirements, score_candidate
from .vault import seal, unseal

router = APIRouter()
IST = timezone(timedelta(hours=5, minutes=30))
AGENT_DEFAULTS = {"target": 20, "minScore": 65, "maxRounds": 5}
LI_STATES = ["none", "invited", "accepted", "greeted", "replied", "declined", "withdrawn"]
LI_DEFAULTS = {"invitesDay": 15, "invitesWeek": 80, "greetDay": 20, "withdrawAfterDays": 21}
LI_MAX = {"invitesDay": 25, "invitesWeek": 100, "greetDay": 40, "withdrawAfterDays": 60}


def own_role(db, co: Company, role_id: str) -> Role:
    role = db.get(Role, role_id)
    if not role or role.company_id != co.id:
        raise ApiError(404, "not found")
    return role


def own(db, co: Company, candidate_id: str):
    row = db.get(Candidate, candidate_id, with_for_update=True)
    if not row or row.company_id != co.id:
        raise ApiError(404, "not found")
    return row, db.get(Role, row.role_id)


def need_copilot(co: Company) -> None:
    if not plan_of(co)["copilot"]:
        raise ApiError(402, "The sourcing copilot needs a paid plan (Growth or Pay per hire). See /pricing.", upgrade=True)


def log_activity(db, co: Company, role: Role, kind: str, portal: str, title: str, detail: str = "", url: str = "", captured: int = 0) -> None:
    entry, ts = new_id("a_"), now()
    db.add(Activity(id=entry, company_id=co.id, role_id=role.id, ts=ts, data={
        "id": entry, "companyId": co.id, "roleId": role.id, "ts": ts, "kind": kind, "portal": portal, "title": title[:160],
        "detail": detail[:2000], "url": url, "viewed": 0, "captured": captured}))


def linkedin_url(c: dict) -> str:
    found = re.match(r"https://([a-z]{2,3}\.)?(www\.)?linkedin\.com/in/[^/?#\s]+", c.get("profileUrl") or "", re.I)
    return found.group(0) if found else ""


def add_candidate(db, co: Company, role: Role, raw: dict, source: str, **extra) -> Candidate | None:
    """A new person on a role, or None when already there or the plan is full."""
    email = str(raw.get("email") or "").strip().lower()[:254]
    external = str(raw.get("externalId") or "")[:400]
    for row in db.scalars(select(Candidate).where(Candidate.role_id == role.id)):
        if (email and row.data.get("email") == email) or (external and row.data.get("externalId") == external):
            return None
    if len(db.scalars(select(Candidate.id).where(Candidate.company_id == co.id)).all()) >= plan_of(co)["candidates"]:
        return None
    text = lambda key, limit=500: str(raw.get(key) or "")[:limit]
    try:
        years = float(raw.get("years") or 0)
    except (ValueError, TypeError):
        years = 0
    evidence = [{"label": str(e.get("label") or "link")[:80], "url": str(e.get("url"))[:500] if str(e.get("url") or "").startswith(("https://", "http://")) else ""}
                for e in (raw.get("evidence") or [])[:10] if isinstance(e, dict)]
    profile = text("profileUrl")
    data = {
        "id": new_id("c_"), "token": secrets.token_hex(16), "companyId": co.id, "roleId": role.id, "name": text("name", 120) or "Unknown",
        "email": email, "phone": text("phone", 30), "notice": text("notice", 40), "title": text("title", 200), "headline": text("headline"),
        "location": text("location", 200), "years": years, "evidence": evidence, "skills": split_list(raw.get("skills"))[:100],
        "text": text("text", 20000), "profileUrl": profile if profile.startswith(("https://", "http://")) else "", "externalId": external,
        "verdict": "", "source": source[:60], "stageId": role.journey[0]["id"], "createdAt": now(), "notes": [], "assignment": None, "verdictNote": "",
        "history": [{"ts": now(), "event": "Added from " + source[:60]}], "outreachOk": False, **{k: v for k, v in extra.items() if v is not None},
    }
    data["draft"] = draft_outreach(role, data, co)
    data.update(score_candidate(role.form, data))
    row = Candidate(id=data["id"], company_id=co.id, role_id=role.id, data=data)
    db.add(row)
    db.flush()
    return row


def linkedin_applicant(x: dict) -> dict:
    """Maps a LinkedIn export row (LinkedIn's own column names) to candidate fields."""
    plain = {re.sub(r"[^a-z]", "", str(k).lower()): str(v).strip() for k, v in x.items() if v is not None}

    def get(*keys):
        return next((plain[k] for k in keys if plain.get(k)), "")

    name = get("name", "fullname", "applicantname", "candidatename") or " ".join(v for v in (get("firstname"), get("lastname")) if v)
    profile = get("profileurl", "linkedinprofile", "linkedinurl", "profile", "publicprofileurl")
    answers = x.get("screening") or get("screeningquestions", "screeninganswers", "questions")
    parts = [get("text", "about", "summary", "resume", "resumetext", "coverletter"),
             "Screening answers: " + (answers if isinstance(answers, str) else json.dumps(answers)) if answers else ""]
    other = get("resumeurl", "resumelink", "portfolio", "portfoliourl", "website")
    evidence = [e for e in ({"label": "LinkedIn profile", "url": profile} if profile else None, {"label": "Resume / portfolio", "url": other} if other else None) if e]
    found = re.match(r"[0-9]+(\.[0-9]+)?", get("years", "yearsofexperience", "experience", "totalexperience"))
    return {"name": name or "Unknown", "email": get("email", "emailaddress"), "phone": get("phone", "phonenumber", "mobile", "mobilenumber"),
            "title": get("title", "currenttitle", "currentposition", "position", "jobtitle"), "headline": get("headline"), "location": get("location", "city"),
            "years": float(found.group(0)) if found else 0, "skills": get("skills", "topskills"), "notice": get("notice", "noticeperiod"),
            "text": "\n\n".join(p for p in parts if p), "profileUrl": profile, "evidence": evidence,
            "externalId": "li:" + re.sub(r"/$", "", re.sub(r"[?#].*$", "", profile)) if profile else ""}


class Import(Body):
    candidates: list[dict] = []
    consent: bool = False


class Applicants(Body):
    applicants: list[dict] = []


class Captured(Body):
    portal: str = "browser"
    profiles: list[dict] = []


@router.post("/api/roles/{role_id}/import", tags=["Sourcing"])
def import_candidates(role_id: str, body: Import, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    added = skipped = 0
    for x in body.candidates[:500]:
        # outreach is only allowed when the recruiter confirms these people agreed to be contacted
        row = add_candidate(db, co, role, x, "import", outreachOk=body.consent, consent=True if body.consent else None)
        added, skipped = added + bool(row), skipped + (not row)
    db.commit()
    return {"added": added, "duplicates": skipped}


@router.post("/api/roles/{role_id}/linkedin-applicants", tags=["Sourcing"])
def import_linkedin(role_id: str, body: Applicants, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    added, skipped = [], []
    for x in body.applicants[:200]:
        person = linkedin_applicant(x)
        row = None if person["name"] == "Unknown" else add_candidate(db, co, role, person, "linkedin-apply", outreachOk=True, consent=True)
        if not row:
            skipped.append(person["name"])
            continue
        change(row, "Applied on the LinkedIn job post")
        move(db, co, role, row, role.journey[0]["id"], "system")
        ahead = next((s for s in role.journey if s.get("autoAdvanceMin") and row.data["score"] >= s["autoAdvanceMin"]), None)
        if ahead:
            move(db, co, role, row, ahead["id"], f"auto (score {row.data['score']})")
        added.append({"id": row.id, "name": row.data["name"], "score": row.data["score"]})
    if added:
        log_activity(db, co, role, "capture", "linkedin", f"Imported {len(added)} LinkedIn applicant(s)", captured=len(added))
    db.commit()
    return {"added": added, "duplicates": skipped}


@router.post("/api/roles/{role_id}/capture", tags=["Sourcing"])
def capture(role_id: str, body: Captured, co: Company = Depends(signed_in), db=Depends(database)):
    """Profiles found by a person or a browser agent in the company's own signed-in portal."""
    role = own_role(db, co, role_id)
    need_copilot(co)
    added, skipped = [], []
    for x in body.profiles[:100]:
        row = add_candidate(db, co, role, x, "portal:" + body.portal[:20], sourced=True)
        if row:
            added.append({"id": row.id, "name": row.data["name"], "score": row.data["score"]})
        else:
            skipped.append(str(x.get("name") or ""))
    db.commit()
    return {"added": added, "duplicates": skipped}


@router.post("/api/candidates/{candidate_id}/approve-outreach", tags=["Sourcing"])
def approve(candidate_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    change(row, "Outreach approved by " + co.email, outreachOk=True)
    db.commit()
    return for_company(row, role, co)


def daily_cap(db, co: Company) -> int:
    return int(settings_of(db, co.id).get("dailyPortalCap") or 20)


def sent_today(db, co: Company) -> int:
    today = now()[:10]
    return sum(1 for m in db.scalars(select(Message).where(Message.company_id == co.id, Message.ts.startswith(today)))
               if str(m.data.get("channel", "")).startswith("portal:"))


@router.get("/api/outreach", tags=["Sourcing"])
def outreach(co: Company = Depends(signed_in), db=Depends(database)):
    need_copilot(co)
    items = [{"id": r.id, "roleId": r.role_id, "name": r.data.get("name"), "score": r.data.get("score"), "profileUrl": r.data.get("profileUrl"),
              "source": r.data.get("source"), "draft": r.data.get("draft"), "approved": bool(r.data.get("outreachOk"))}
             for r in db.scalars(select(Candidate).where(Candidate.company_id == co.id))
             if r.data.get("sourced") and not r.data.get("outreachSent") and (r.data.get("score") or 0) >= 40]
    return {"cap": daily_cap(db, co), "sentToday": sent_today(db, co), "items": sorted(items, key=lambda i: -(i["score"] or 0))[:100]}


class Sent(Body):
    portal: str = "linkedin"
    text: str = ""


@router.post("/api/candidates/{candidate_id}/outreach-sent", tags=["Sourcing"])
def outreach_sent(candidate_id: str, body: Sent, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    need_copilot(co)
    if not row.data.get("outreachOk"):
        raise ApiError(403, "approve outreach first")
    if sent_today(db, co) >= daily_cap(db, co):
        raise ApiError(429, f"daily portal outreach cap ({daily_cap(db, co)}) reached; stop and resume tomorrow")
    channel = "portal:" + body.portal[:20]
    record_message(db, co, row, channel, row.data.get("profileUrl") or row.data.get("name"), "outreach",
                   (body.text or row.data.get("draft") or "")[:2000], "sent", "sent by user inside the portal")
    change(row, "Outreach sent on " + channel, outreachSent=True)
    db.commit()
    return for_company(row, role, co)


class Cap(Body):
    cap: int = 20


@router.put("/api/outreach-settings", tags=["Sourcing"])
def set_cap(body: Cap, co: Company = Depends(signed_in), db=Depends(database)):
    save_settings(db, co.id, {**settings_of(db, co.id), "dailyPortalCap": max(1, min(body.cap or 20, 40))})
    db.commit()
    return {"cap": daily_cap(db, co)}


def searches(role: Role) -> list[dict]:
    """Search links, best first: own connections, preferred companies, then everyone."""
    form = role.form
    must, places = split_list(form.get("mustHave")), split_list(form.get("locations"))
    loc = places[0] if places else ""
    title = re.split(r",| - |\|", re.sub(r"\(.*?\)", "", role.title))[0].strip()
    hard = hard_requirements(form)
    anchors = hard[0] if hard else []
    skill = must[0] if must else title

    def li(words, network=""):
        query = {"keywords": words, **({"network": f'["{network}"]'} if network else {}), "origin": "FACETED_SEARCH"}
        return "https://www.linkedin.com/search/results/people/?" + urlencode(query, quote_via=quote)

    out = [{"portal": "linkedin", "label": f'Your connections with "{h}" (message them free)', "url": li(f'"{h}"', "F")} for h in anchors[:2]]
    out.append({"portal": "linkedin", "label": f"Your connections: {title}", "url": li(title, "F")})
    out += [{"portal": "linkedin", "label": f"People at {p}: {skill}", "url": li(f'"{p}" {skill}', "S")} for p in split_list(form.get("preferredCompanies"))[:4]]
    out += [{"portal": "linkedin", "label": f'2nd-degree with "{h}"{" in " + loc if loc else ""} (send connection requests)', "url": li(f'"{h}" {skill}{" " + loc if loc else ""}', "S")} for h in anchors[:2]]
    out.append({"portal": "linkedin", "label": "LinkedIn people search (broad)", "url": li(" ".join([title, *must[:2]]))})
    either = "(" + " OR ".join(f'"{h}"' for h in anchors) + ")" if anchors else " ".join(f'"{m}"' for m in must[:2])
    where = f' "{loc}"' if loc else ""
    out.append({"portal": "google", "label": "Google X-ray of LinkedIn profiles", "url": "https://www.google.com/search?q=" + quote(f'site:linkedin.com/in {either} "{skill}"{where}', safe="")})
    out += [{"portal": "naukri", "label": "Naukri (recruiter login: Resdex)", "url": "https://resdex.naukri.com/"},
            {"portal": "foundit", "label": "foundit (recruiter login)", "url": "https://recruiter.foundit.in/"},
            {"portal": "indeed", "label": "Indeed (employer login)", "url": "https://employers.indeed.com/"}]
    most = str(form.get("maxYears") or "").strip()
    above = f", and heads, VPs and directors (this role is up to {most} years)" if most.isdigit() and int(most) else ""
    out.append({"portal": "tip", "label": f'Screen on the current title only (headline before the first "|"); skip people based abroad{above}. Message people already in your network before sending new requests.', "url": ""})
    return out


@router.get("/api/roles/{role_id}/portals", tags=["Sourcing"])
def portals(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    return searches(own_role(db, co, role_id))


def keys(source: dict, change_key) -> dict:
    return {**source, **{k: change_key(source[k]) for k in ("token", "bearer") if source.get(k)}}


def sourcing_of(db, role_id: str) -> dict:
    row = db.get(RoleSourcing, role_id)
    if not row:
        return {"sources": [{"type": "github", "enabled": False, "token": ""}], "agent": dict(AGENT_DEFAULTS)}
    return {**row.data, "sources": [keys(s, unseal) for s in row.data.get("sources", [])]}


class Sourcing(Body):
    sources: list[dict] | None = None
    agent: dict | None = None


def hidden(data: dict) -> dict:
    """Feed and GitHub keys are not sent back to the browser."""
    return {**data, "sources": [{**s, **{k: "••••" for k in ("token", "bearer") if s.get(k)}} for s in data["sources"]]}


@router.get("/api/roles/{role_id}/sourcing", tags=["Sourcing"])
def get_sourcing(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    runs = [r.data for r in db.scalars(select(Run).where(Run.role_id == role.id).order_by(Run.ts.desc()).limit(5))]
    return {**hidden(sourcing_of(db, role.id)), "runs": runs}


@router.put("/api/roles/{role_id}/sourcing", tags=["Sourcing"])
def set_sourcing(role_id: str, body: Sourcing, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    data = save_sourcing(db, role, body)
    db.commit()
    return hidden(data)


def save_sourcing(db, role: Role, body: Sourcing) -> dict:
    data = sourcing_of(db, role.id)
    if body.sources is not None:
        before = {(s["type"], s.get("name", "")): s for s in data["sources"]}
        sources = []
        for s in body.sources[:10]:
            if s.get("type") not in ("github", "feed"):
                continue
            entry = {"type": s["type"], "name": str(s.get("name") or "")[:60], "url": str(s.get("url") or "")[:500],
                     "bearer": str(s.get("bearer") or "")[:500], "token": str(s.get("token") or "")[:500], "enabled": bool(s.get("enabled"))}
            old = before.get((entry["type"], entry["name"]), {})
            for key in ("token", "bearer"):
                if entry[key] == "••••":
                    # a kept key only ever goes to the address it was saved with
                    entry[key] = old.get(key, "") if entry["url"] == old.get("url", "") else ""
            sources.append(entry)
        data["sources"] = sources
    if body.agent is not None:
        def within(key, most):
            try:
                return min(max(int(body.agent.get(key) or AGENT_DEFAULTS[key]), 1), most)
            except (ValueError, TypeError):
                return AGENT_DEFAULTS[key]
        data["agent"] = {"target": within("target", 200), "minScore": within("minScore", 100), "maxRounds": within("maxRounds", 20)}
    stored = {**data, "sources": [keys(s, seal) for s in data["sources"]]}
    row = db.get(RoleSourcing, role.id)
    if row:
        row.data = stored
    else:
        db.add(RoleSourcing(role_id=role.id, data=stored))
        db.flush()
    return data


def public_address(url: str) -> bool:
    """A feed must be https on a public address, so it cannot be used to reach the server's own network."""
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname:
        return False
    try:
        found = socket.getaddrinfo(parts.hostname, parts.port or 443)
    except (OSError, ValueError):
        return False
    return all(ipaddress.ip_address(item[4][0].split("%")[0]).is_global for item in found)


def fetch(role: Role, source: dict, page: int) -> list[dict]:
    """Only sources the company is entitled to use: a public API, or its own partner or portal feed. No scraping."""
    if source["type"] == "github":
        places = split_list(role.form.get("locations"))
        words = " ".join(split_list(role.form.get("mustHave"))[:2])
        query = f"{words} {'location:' + places[0] if places else ''} type:user".strip()
        headers = {"User-Agent": "whhoohh-hiring", "Accept": "application/vnd.github+json"}
        if source.get("token"):
            headers["Authorization"] = "Bearer " + source["token"]
        reply = httpx.get("https://api.github.com/search/users", params={"q": query, "per_page": 10, "page": page}, headers=headers, timeout=20)
        if reply.status_code >= 300:
            raise ValueError(f"github {reply.status_code}")
        out = []
        for user in reply.json().get("items", []):
            p = httpx.get(user["url"], headers=headers, timeout=20).json()
            out.append({"name": p.get("name") or p.get("login"), "email": p.get("email") or "", "headline": p.get("bio") or "", "location": p.get("location") or "",
                        "text": " ".join(x for x in (p.get("bio"), p.get("company"), p.get("blog")) if x), "profileUrl": p.get("html_url"), "externalId": f"gh:{p.get('login')}"})
        return out
    if not public_address(source.get("url", "")):
        raise ValueError("feed url must be a public https address")
    reply = httpx.get(source["url"], params={"page": page, "q": role.title}, timeout=20,
                      headers={"Authorization": "Bearer " + source["bearer"]} if source.get("bearer") else {})
    if reply.status_code >= 300:
        raise ValueError(f"feed {reply.status_code}")
    data = reply.json()
    rows = data if isinstance(data, list) else data.get("candidates", [])
    return [{**x, "externalId": f"{source.get('name')}:{x.get('id') or x.get('email') or x.get('profileUrl')}"} for x in rows[:100] if isinstance(x, dict)]


cancelled: set[str] = set()
active: set[str] = set()  # runs this server process is working on


def run_agent(company_id: str, role_id: str, run_id: str) -> None:
    """Rounds over the enabled sources until enough people score well. Runs on its own thread."""
    with Session() as db:
        run = db.get(Run, run_id)

        def log(text: str, **fields) -> None:
            run.data = {**run.data, **fields, "log": [*run.data["log"], f"{datetime.now(IST):%H:%M:%S} {text}"]}
            db.commit()

        try:
            co, role = db.get(Company, company_id), db.get(Role, role_id)
            settings = sourcing_of(db, role_id)
            agent, sources = settings["agent"], [s for s in settings["sources"] if s["enabled"]]
            qualified = sum(1 for c in db.scalars(select(Candidate).where(Candidate.role_id == role_id)) if (c.data.get("score") or 0) >= agent["minScore"])
            log(f"Start. Target {agent['target']} candidates scoring >= {agent['minScore']}; {qualified} already qualify.")
            found = 0
            for page in range(1, agent["maxRounds"] + 1):
                if qualified >= agent["target"] or run_id in cancelled:
                    break
                for source in sources:
                    label = source["type"] + (":" + source["name"] if source.get("name") else "")
                    try:
                        batch = fetch(role, source, page)
                    except (ValueError, KeyError, AttributeError, httpx.HTTPError) as exc:
                        log(f"Round {page} {label}: {str(exc)[:200]}")
                        continue
                    log(f"Round {page} {label}: {len(batch)} profiles")
                    for raw in batch:
                        row = add_candidate(db, co, role, raw, label, sourced=True)
                        if row:
                            found += 1
                            if row.data["score"] >= agent["minScore"]:
                                qualified += 1
                                change(row, f"Agent: qualified ({row.data['score']})")
                log(f"After round {page}: {qualified}/{agent['target']} qualified.", found=found)
            status = "target reached" if qualified >= agent["target"] else "cancelled" if run_id in cancelled else "finished"
            log("Done.", status=status, found=found, endedAt=now())
        except Exception as exc:  # the run must never stay "running" for ever
            db.rollback()
            run = db.get(Run, run_id)
            log(f"Error: {str(exc)[:200]}", status="error", endedAt=now())
        finally:
            cancelled.discard(run_id)
            active.discard(run_id)


@router.get("/api/roles/{role_id}/runs", tags=["Sourcing"])
def role_runs(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    return [r.data for r in db.scalars(select(Run).where(Run.role_id == role.id).order_by(Run.ts.desc()).limit(5))]


@router.post("/api/roles/{role_id}/agent", status_code=202, tags=["Sourcing"])
def start_agent(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    need_copilot(co)
    for old in db.scalars(select(Run).where(Run.role_id == role.id)):
        if old.data.get("status") == "running":
            if old.id in active:
                raise ApiError(409, "agent already running")
            old.data = {**old.data, "status": "interrupted"}  # the server restarted while it ran
    if not any(s["enabled"] for s in sourcing_of(db, role.id)["sources"]):
        raise ApiError(400, "enable at least one source first")
    run_id, ts = new_id("run_"), now()
    data = {"id": run_id, "companyId": co.id, "roleId": role.id, "status": "running", "found": 0, "log": [], "startedAt": ts}
    db.add(Run(id=run_id, company_id=co.id, role_id=role.id, ts=ts, data=data))
    db.commit()
    active.add(run_id)
    threading.Thread(target=run_agent, args=(co.id, role.id, run_id), daemon=True).start()
    return data


@router.post("/api/runs/{run_id}/cancel", tags=["Sourcing"])
def cancel_run(run_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    run = db.get(Run, run_id)
    if not run or run.company_id != co.id:
        raise ApiError(404, "not found")
    if run.data.get("status") == "running":
        cancelled.add(run_id)
    return {"ok": True}


# ---------- LinkedIn connection tracker ----------
def limits_of(db, co: Company) -> dict:
    saved = settings_of(db, co.id).get("li") or {}
    out = {k: max(1, min(int(saved.get(k) or v), LI_MAX[k])) for k, v in LI_DEFAULTS.items()}
    return {**out, "paused": bool(saved.get("paused"))}


def ist_date(ts: str) -> str:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(IST).date().isoformat()


def age_days(ts: str) -> float:
    return (datetime.now(timezone.utc) - datetime.fromisoformat(ts.replace("Z", "+00:00"))).total_seconds() / 86400


def window_open() -> bool:
    """Weekdays 09:30 to 19:30 India time, like a person at work."""
    forced = os.environ.get("LI_TEST_WINDOW")  # tests only
    if forced:
        return forced == "open"
    d = datetime.now(IST)
    return d.weekday() < 5 and 570 <= d.hour * 60 + d.minute <= 1170


def usage_of(db, co: Company) -> dict:
    today = datetime.now(IST).date().isoformat()
    states = [r.data["li"] for r in db.scalars(select(Candidate).where(Candidate.company_id == co.id)) if r.data.get("li")]
    return {"invitesToday": sum(1 for l in states if l.get("invitedAt") and ist_date(l["invitedAt"]) == today),
            "invitesWeek": sum(1 for l in states if l.get("invitedAt") and age_days(l["invitedAt"]) < 7),
            "greetToday": sum(1 for l in states if l.get("greetedAt") and ist_date(l["greetedAt"]) == today)}


def greeting(role: Role, c: dict, co: Company) -> str:
    company = public_name(role.form, co)
    hit = score_candidate(role.form, c)["matched"][:2]
    why = f"Your work in {' and '.join(hit)} is close to what we need." if hit else "Your background looks close to what we need."
    places = split_list(role.form.get("locations"))
    article = "an" if role.title[:1].lower() in "aeiou" else "a"
    return (f"Hi {first_name(c)}, thanks for connecting! I'm hiring {article} {role.title}{' at ' + company if company else ''}"
            f"{f' ({places[0]})' if places else ''}. {why} Would you be open to a short chat this week? If it's not for you, just say so and I won't follow up.")[:700]


def plan(db, co: Company) -> dict:
    """Today's work: who to invite, who to greet, what is left of the limits."""
    limits, used = limits_of(db, co), usage_of(db, co)
    roles = {r.id: r for r in db.scalars(select(Role).where(Role.company_id == co.id, Role.status == "open"))}
    people = [r for r in db.scalars(select(Candidate).where(Candidate.company_id == co.id)) if r.role_id in roles]
    state = lambda r: (r.data.get("li") or {}).get("state", "none")

    def ended(r):
        return any(s["id"] == r.data.get("stageId") and s.get("type") == "end" for s in roles[r.role_id].journey)

    def brief(r):
        c = r.data
        return {"id": r.id, "name": c.get("name"), "headline": c.get("headline") or c.get("title") or "", "score": c.get("score"),
                "role": roles[r.role_id].title, "roleId": r.role_id, "profileUrl": linkedin_url(c), "li": c.get("li") or {"state": "none"}}

    room = max(0, min(limits["invitesDay"] - used["invitesToday"], limits["invitesWeek"] - used["invitesWeek"]))
    greet_room = max(0, limits["greetDay"] - used["greetToday"])
    invite = sorted((r for r in people if linkedin_url(r.data) and state(r) == "none" and r.data.get("verdict") != "not-fit"
                     and not ended(r) and (r.data.get("score") or 0) >= 40), key=lambda r: -r.data["score"])
    greet = sorted((r for r in people if state(r) == "accepted"), key=lambda r: r.data["li"].get("acceptedAt", ""))
    pending = [r for r in people if state(r) == "invited"]
    paused = limits["paused"]
    return {"limits": limits, "usage": used, "window": window_open(), "paused": paused,
            "counts": {s: sum(1 for r in people if linkedin_url(r.data) and state(r) == s) for s in LI_STATES},
            "room": {"invites": 0 if paused else room, "greetings": 0 if paused else greet_room},
            "toInvite": [brief(r) for r in invite[:0 if paused else room]],
            "toGreet": [{**brief(r), "greeting": r.data["li"].get("greeting") or greeting(roles[r.role_id], r.data, co)} for r in greet[:0 if paused else greet_room]],
            "pending": [brief(r) for r in pending],
            "toWithdraw": [brief(r) for r in pending if r.data["li"].get("invitedAt") and age_days(r.data["li"]["invitedAt"]) > limits["withdrawAfterDays"]],
            "waitingInvite": len(invite)}


def event(db, co: Company, role: Role, row: Candidate, name: str, already: bool, text: str, by: str = "") -> None:
    """One change of state. Sending (invited, greeted) is checked against the hours and the limits."""
    limits, used = limits_of(db, co), usage_of(db, co)
    current = (row.data.get("li") or {}).get("state", "none")
    allowed = {"invited": ["none", "withdrawn"], "accepted": ["invited", "none"], "greeted": ["accepted"], "replied": ["greeted", "accepted", "invited"],
               "declined": LI_STATES, "withdrawn": ["invited"], "reset": LI_STATES}
    if name not in allowed:
        raise ApiError(400, "unknown event")
    if current not in allowed[name]:
        raise ApiError(409, f"cannot mark {name} when the LinkedIn state is {current}")
    if name == "invited" and not linkedin_url(row.data):
        raise ApiError(400, "no LinkedIn profile URL on this candidate")
    # "already" records something that has happened on LinkedIn, so the limits cannot undo it; it still counts
    if name in ("invited", "greeted") and not already:
        if limits["paused"]:
            raise ApiError(423, "LinkedIn sending is paused for this company")
        if not window_open():
            raise ApiError(425, "Outside the sending window (weekdays 09:30-19:30 India time)")
        if name == "invited" and used["invitesToday"] >= limits["invitesDay"]:
            raise ApiError(429, f"Daily invite limit ({limits['invitesDay']}) reached. Stop for today.")
        if name == "invited" and used["invitesWeek"] >= limits["invitesWeek"]:
            raise ApiError(429, f"Weekly invite limit ({limits['invitesWeek']}) reached. Stop until older invites age out.")
        if name == "greeted" and used["greetToday"] >= limits["greetDay"]:
            raise ApiError(429, f"Daily greeting limit ({limits['greetDay']}) reached. Stop for today.")
    if name == "reset":
        change(row, "LinkedIn tracking reset", li={"state": "none"})
        return
    li = {**(row.data.get("li") or {}), "state": name, name + "At": now()}
    if name == "invited":
        for key in ("acceptedAt", "greetedAt", "withdrawnAt"):
            li.pop(key, None)
    if name == "accepted":
        li["greeting"] = greeting(role, row.data, co)
    fields = {"li": li}
    if name == "greeted":
        body = (text or li.get("greeting") or greeting(role, row.data, co))[:2000]
        record_message(db, co, row, "portal:linkedin", linkedin_url(row.data), "LinkedIn greeting", body, "sent", "sent on LinkedIn by " + co.email)
        fields.update(outreachSent=True, outreachOk=True)
    if name == "replied" and text:
        fields["notes"] = [*row.data.get("notes", []), {"ts": now(), "by": "LinkedIn reply", "text": text[:2000]}]
    change(row, "LinkedIn: " + name + (f" ({by})" if by else ""), **fields)


class LinkedInEvent(Body):
    event: str = ""
    already: bool = False
    text: str = ""
    greeting: str | None = None
    by: str = ""


class Limits(Body):
    invitesDay: int | None = None
    invitesWeek: int | None = None
    greetDay: int | None = None
    withdrawAfterDays: int | None = None
    paused: bool | None = None


@router.get("/api/linkedin/plan", tags=["LinkedIn tracker"])
def linkedin_plan(co: Company = Depends(signed_in), db=Depends(database)):
    return plan(db, co)


@router.put("/api/linkedin/settings", tags=["LinkedIn tracker"])
def linkedin_limits(body: Limits, co: Company = Depends(signed_in), db=Depends(database)):
    s = settings_of(db, co.id)
    current = dict(s.get("li") or {})
    for key in LI_DEFAULTS:
        value = getattr(body, key)
        if value is not None:
            current[key] = max(1, min(value or LI_DEFAULTS[key], LI_MAX[key]))
    if body.paused is not None:
        current["paused"] = body.paused
    save_settings(db, co.id, {**s, "li": current})
    db.commit()
    return plan(db, co)


@router.post("/api/candidates/{candidate_id}/linkedin", tags=["LinkedIn tracker"])
def linkedin_event(candidate_id: str, body: LinkedInEvent, co: Company = Depends(signed_in), db=Depends(database)):
    row, role = own(db, co, candidate_id)
    if body.greeting is not None and not body.event:
        change(row, li={**(row.data.get("li") or {"state": "none"}), "greeting": body.greeting[:2000]})
        db.commit()
        return {"li": row.data["li"]}
    else:
        event(db, co, role, row, body.event, body.already, body.text, body.by[:40])
        log_activity(db, co, role, "linkedin", "linkedin", f"{row.data.get('name')}: {body.event}", body.by[:80], linkedin_url(row.data))
    db.commit()
    return {"li": row.data.get("li"), "usage": usage_of(db, co)}


@router.post("/api/apikey", tags=["Sourcing"])
def new_api_key(request: Request, co: Company = Depends(signed_in), db=Depends(database)):
    """A key for a browser agent. Shown once; only its hash is kept."""
    if not request.cookies.get(COOKIE):
        raise ApiError(401, "sign in required")
    key = "wh_" + secrets.token_hex(20)
    db.execute(delete(ApiKey).where(ApiKey.company_id == co.id))
    db.add(ApiKey(company_id=co.id, key_hash=hashlib.sha256(key.encode()).hexdigest()))
    db.commit()
    return {"apiKey": key}
