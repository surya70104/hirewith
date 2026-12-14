"""Prices, "request access", and the Whhoohh staff console. Carried over from server.js.

The console needs HIRING_ADMIN_KEY in the X-Admin-Key header; without that setting it is switched off.
"""
import hmac
import os
import re
import secrets
import threading
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import HTMLResponse
from sqlalchemy import select

from .candidates import page_html
from .core import PLANS, new_id, now
from .db import AccessRequest, Activity, Alert, Company, Invite, InviteInfo, PlanLog
from .deps import ApiError, BASE_URL, client, database, start_session, throttle, usage
from .messaging import WA_TEMPLATE, WA_TO, desk_ready
from .models import Body
from .scheduling import calendar_items, iso, parse_time

router = APIRouter()


def post_lead(lead: dict, tags: list[str]) -> None:
    base, key = os.environ.get("OAK_VEERA_URL", "").rstrip("/"), os.environ.get("OAK_VEERA_API_KEY", "")
    email = str(lead.get("email") or "").strip().lower()
    try:
        reply = httpx.post(base + "/api/integrations/leads", headers={"authorization": "Bearer " + key}, timeout=8,
                           json={**lead, "email": email, "tags": ["product:hiring", *tags][:20], "external_id": email,
                                 "external_kind": "person", "external_source": "hirewith"})
        if reply.status_code >= 300:
            print("OAK Veera refused the lead:", reply.status_code)
    except httpx.HTTPError as exc:
        print("OAK Veera unreachable:", type(exc).__name__)


def crm_lead(lead: dict, tags: list[str]) -> None:
    """One lead in the Whhoohh CRM when it is configured. A CRM problem never fails or slows the request."""
    if os.environ.get("OAK_VEERA_URL") and os.environ.get("OAK_VEERA_API_KEY") and lead.get("email"):
        threading.Thread(target=post_lead, args=(lead, tags), daemon=True).start()


@router.get("/api/public/plans", tags=["Plans"])
def plans():
    return [{"id": key, **plan} for key, plan in PLANS.items()]


class AccessForm(Body):
    company: str = ""
    name: str = ""
    email: str = ""
    phone: str = ""
    plan: str = ""
    roles: str = ""
    message: str = ""
    consentEmail: bool = False
    consentWhatsapp: bool = False


@router.post("/api/public/request-access", tags=["Plans"])
def request_access(body: AccessForm, request: Request, db=Depends(database)):
    """Sign-up is by invite; this is the way in for everyone else."""
    key = "req" + client(request)
    if throttle.blocked(key):
        raise ApiError(429, "too many requests, try again later")
    throttle.fail(key)
    cut = lambda value, most: value.strip()[:most]
    email = cut(body.email, 120).lower()
    if not cut(body.company, 80) or not cut(body.name, 80) or not re.fullmatch(r"\S+@\S+\.\S+", email):
        raise ApiError(400, "Company, your name and a valid email are required")
    data = {"id": new_id("rq_"), "ts": now(), "company": cut(body.company, 80), "name": cut(body.name, 80), "email": email,
            "phone": re.sub(r"[^\d+]", "", cut(body.phone, 30)), "plan": body.plan if body.plan in PLANS else "",
            "roles": cut(body.roles, 40), "message": cut(body.message, 1000),
            "consentEmail": body.consentEmail, "consentWhatsapp": body.consentWhatsapp}
    db.add(AccessRequest(id=data["id"], ts=data["ts"], data=data))
    db.commit()
    wanted = f" ({PLANS[data['plan']]['name']})" if data["plan"] else ""
    crm_lead({"name": data["name"], "email": email, "phone": data["phone"] or None, "company_name": data["company"], "source": "Hirewith",
              "notes": "\n".join(x for x in (f"Asked for Hirewith access{wanted}", data["roles"] and "Roles to hire: " + data["roles"], data["message"]) if x),
              "custom_fields": {"product_interest": "hiring", "consent_email": body.consentEmail, "consent_whatsapp": body.consentWhatsapp}},
             ["src:request-access", *(["plan:" + data["plan"]] if data["plan"] else [])])
    return {"ok": True}


def admin(request: Request) -> None:
    want = os.environ.get("HIRING_ADMIN_KEY", "")
    key = "adm" + client(request)
    if throttle.blocked(key):
        raise ApiError(429, "too many attempts, try later")
    if not want or not hmac.compare_digest(request.headers.get("x-admin-key", "").encode(), want.encode()):
        throttle.fail(key)
        raise ApiError(403, "forbidden")


guarded = [Depends(admin)]


def company_by_email(db, email: str) -> Company | None:
    return db.scalar(select(Company).where(Company.email == email.strip().lower()))


class PlanChange(Body):
    email: str = ""
    plan: str = ""


@router.post("/api/admin/plan", dependencies=guarded, tags=["Admin"])
def set_plan(body: PlanChange, db=Depends(database)):
    co = company_by_email(db, body.email)
    if not co or body.plan not in PLANS:
        raise ApiError(400, "unknown company or plan")
    ts = now()
    db.add(PlanLog(id=new_id("pl_"), ts=ts, data={"ts": ts, "email": co.email, "from": co.plan or "free", "to": body.plan}))
    co.plan = body.plan
    db.commit()
    crm_lead({"name": co.name, "email": co.email, "company_name": co.name, "notes": "Hirewith plan set to " + PLANS[body.plan]["name"]}, ["plan:" + body.plan])
    return usage(db, co)


class NewInvite(Body):
    plan: str = "free"
    days: str | int = 14
    note: str = ""


def invite_json(row: Invite, info: dict) -> dict:
    return {"code": row.code, "plan": row.plan, "expires": row.expires, "usedBy": row.used_by or None,
            "note": info.get("note", ""), "createdAt": info.get("createdAt", ""), "link": f"{BASE_URL}/signup?code={row.code}"}


@router.post("/api/admin/invites", dependencies=guarded, tags=["Admin"])
def make_invite(body: NewInvite, db=Depends(database)):
    try:
        days = min(max(int(float(body.days or 14)), 1), 90)
    except (ValueError, OverflowError):
        days = 14
    row = Invite(code="hw-" + secrets.token_hex(6), plan=body.plan if body.plan in PLANS else "free",
                 expires=iso(datetime.now(timezone.utc) + timedelta(days=days)), used_by="")
    info = {"note": body.note[:80], "createdAt": now()}
    db.add(row)
    db.add(InviteInfo(code=row.code, data=info))
    db.commit()
    return invite_json(row, info)


@router.get("/api/admin/invites", dependencies=guarded, tags=["Admin"])
def invites(db=Depends(database)):
    info = {i.code: i.data for i in db.scalars(select(InviteInfo))}
    rows = [invite_json(i, info.get(i.code, {})) for i in db.scalars(select(Invite))]
    return sorted(rows, key=lambda i: i["createdAt"] or i["expires"], reverse=True)


@router.get("/api/admin/requests", dependencies=guarded, tags=["Admin"])
def requests(db=Depends(database)):
    return [r.data for r in db.scalars(select(AccessRequest).order_by(AccessRequest.ts.desc()).limit(500))]


@router.get("/api/admin/plan-log", dependencies=guarded, tags=["Admin"])
def plan_log(db=Depends(database)):
    return [r.data for r in db.scalars(select(PlanLog).order_by(PlanLog.ts.desc()).limit(500))]


@router.get("/api/admin/alerts", dependencies=guarded, tags=["Admin"])
def alerts(db=Depends(database)):
    return {"configured": desk_ready(), "to": "+" + WA_TO if WA_TO else "", "template": WA_TEMPLATE,
            "alerts": [r.data for r in db.scalars(select(Alert).order_by(Alert.ts.desc()).limit(100))]}


@router.get("/api/admin/calendar", dependencies=guarded, tags=["Admin"])
def all_calendars(db=Depends(database)):
    start = datetime.now(timezone.utc) - timedelta(days=1)
    items = [{**item, "company": co.name, "companyEmail": co.email}
             for co in db.scalars(select(Company)) for item in calendar_items(db, co, start, start + timedelta(days=9), "")]
    return sorted(items, key=lambda i: parse_time(i.get("at")).timestamp() if i.get("at") else 9e15)


@router.get("/api/admin/summary", dependencies=guarded, tags=["Admin"])
def summary(db=Depends(database)):
    return [{"name": co.name, "email": co.email, **usage(db, co)} for co in db.scalars(select(Company).order_by(Company.created_at))]


class OpenAs(Body):
    email: str = ""
    reason: str = ""


@router.post("/api/admin/open-as", dependencies=guarded, tags=["Admin"])
def open_as(body: OpenAs, response: Response, db=Depends(database)):
    """Staff work inside a client's account. Every visit is written down."""
    co = company_by_email(db, body.email)
    if not co:
        raise ApiError(404, "unknown company")
    ts, entry = now(), new_id("a_")
    db.add(Activity(id=entry, company_id=co.id, role_id="", ts=ts,
                    data={"id": entry, "companyId": co.id, "roleId": "", "ts": ts, "kind": "note", "portal": "admin",
                          "title": "Whhoohh admin opened this workspace", "detail": body.reason[:200], "url": ""}))
    return start_session(db, response, co)


# pages of their own, so the app's page has to be served on them
@router.get("/pricing", include_in_schema=False)
@router.get("/signup", include_in_schema=False)
@router.get("/admin", include_in_schema=False)
def app_page(request: Request):
    name = request.url.path.strip("/")
    page = page_html({"pricing": "Pricing", "signup": "Sign up", "admin": "Admin"}[name], '<meta name="robots" content="noindex">' if name == "admin" else "")
    return HTMLResponse(page) if page else HTMLResponse("Build the screens first: npm run build", status_code=503)
