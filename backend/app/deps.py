"""Things every route file needs."""
import hashlib
import os
import re
import secrets

from fastapi import Depends, Request, Response
from sqlalchemy import func, select

from .core import PLANS, Throttle, now, now_ms, token_hash
from .db import ApiKey, Candidate, Company, Hire, LoginSession, Role, Session, SessionInfo

COOKIE = "wh_sess"
MAX_AGE = 14 * 86400
BASE_URL = os.environ.get("HIRING_BASE_URL", "http://localhost:8000")
LOCAL = re.match(r"https?://(localhost|127\.0\.0\.1)(:|/|$)", BASE_URL) is not None
throttle = Throttle()


class ApiError(Exception):
    def __init__(self, status: int, message: str, **extra):
        self.status, self.body = status, {"error": message, **extra}


def database():
    with Session() as db:
        yield db


def signed_in(request: Request, db=Depends(database)) -> Company:
    # an API key, for a browser agent or other automation acting for the company
    bearer = re.fullmatch(r"Bearer (wh_[a-f0-9]{40})", request.headers.get("authorization", ""))
    if bearer:
        key = db.query(ApiKey).filter(ApiKey.key_hash == hashlib.sha256(bearer.group(1).encode()).hexdigest()).first()
        if not key:
            raise ApiError(401, "sign in required")
        return db.get(Company, key.company_id)
    token = request.cookies.get(COOKIE)
    row = db.get(LoginSession, token_hash(token)) if token else None
    if not row or now_ms() - row.created_ms > MAX_AGE * 1000:
        raise ApiError(401, "sign in required")
    return db.get(Company, row.company_id)


def plan_of(co: Company) -> dict:
    return PLANS.get(co.plan) or PLANS["free"]


# behind Render's proxy or Cloudflare the socket address is the proxy's, shared by everyone
TRUST_PROXY = bool(os.environ.get("RENDER")) or os.environ.get("HIRING_TRUST_PROXY") == "1"


def client(request: Request) -> str:
    if TRUST_PROXY:
        direct = request.headers.get("cf-connecting-ip", "").strip()
        if direct:
            return direct
        hops = [x.strip() for x in request.headers.get("x-forwarded-for", "").split(",") if x.strip()]
        if hops:
            return hops[-1]  # the hop our own proxy added; earlier entries are client-supplied
    return request.client.host if request.client else ""


def public_company(co: Company) -> dict:
    return {"id": co.id, "name": co.name, "email": co.email, "settings": {}}


def device_of(agent: str) -> str:
    browser = next((n for k, n in (("Edg/", "Edge"), ("OPR/", "Opera"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"), ("Safari/", "Safari")) if k in agent), "Browser")
    system = next((n for k, n in (("Windows", "Windows"), ("Android", "Android"), ("iPhone", "iPhone"), ("iPad", "iPad"), ("Mac OS", "Mac"), ("Linux", "Linux")) if k in agent), "unknown system")
    return f"{browser} on {system}"


def start_session(db, response: Response, co: Company, request: Request | None = None) -> dict:
    token = secrets.token_hex(24)
    db.add(LoginSession(token_hash=token_hash(token), company_id=co.id, created_ms=now_ms()))
    if request is not None:
        db.flush()
        db.add(SessionInfo(token_hash=token_hash(token), device=device_of(request.headers.get("user-agent", ""))[:80], ip=client(request)[:64]))
    db.commit()
    response.set_cookie(COOKIE, token, max_age=MAX_AGE, httponly=True, samesite="lax", secure=BASE_URL.startswith("https"))
    return {"company": public_company(co)}


def usage(db, co: Company) -> dict:
    plan_id = co.plan if co.plan in PLANS else "free"
    plan = PLANS[plan_id]
    open_roles = db.scalar(select(func.count()).select_from(Role).where(Role.company_id == co.id, Role.status == "open"))
    people = db.scalar(select(func.count()).select_from(Candidate).where(Candidate.company_id == co.id))
    hired = db.scalar(select(func.count()).select_from(Hire).where(Hire.company_id == co.id, Hire.ts.startswith(now()[:7])))
    return {"plan": plan_id, "planName": plan["name"], "hiresThisMonth": hired, "dueThisMonthInr": plan["price"] + hired * plan["perHire"],
            "limits": {"roles": plan["roles"], "candidates": plan["candidates"], "copilot": plan["copilot"], "whatsapp": plan["whatsapp"]},
            "used": {"roles": open_roles, "candidates": people}}


def public_name(form: dict, co: Company) -> str:
    """A role can hide the real employer behind form.publicName."""
    return form.get("publicName") or form.get("onBehalfOf") or co.name
