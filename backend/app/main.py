"""The API (stage 1: accounts and roles). Paths and replies match server.js."""
import mimetypes
import os
import re
import secrets

from fastapi import Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import delete, select

from . import admin, applicants, candidates, messaging, scheduling, sharing, sourcing
from .core import (DEFAULT_INTRO, DEFAULT_JOURNEY, FORM_KEYS, PLANS, check_password, hash_password, new_id, now,
                   slugify, suggest_intro_details, token_hash)
from .db import BACKEND, Activity, Candidate, Company, Invite, LoginSession, Question, Role, RoleSourcing, Run, engine
from .models import Body
from .deps import (ApiError, BASE_URL, COOKIE, LOCAL, client, database, plan_of, public_company, signed_in, start_session,
                   throttle, usage)

# a public address must keep its data and its keys safe
if not LOCAL and engine.dialect.name == "sqlite":
    raise SystemExit("Set DATABASE_URL: a local file would be lost when the server restarts.")
if not LOCAL and not os.environ.get("HIRING_SECRET_KEY"):
    raise SystemExit("Set HIRING_SECRET_KEY (a long random value) so saved keys are encrypted.")
MAX_BODY = 10_000_000

INVITE = os.environ.get("HIRING_INVITE") or secrets.token_hex(5)
if not os.environ.get("HIRING_INVITE"):
    print(f"Invite code for this run: {INVITE}")

# /docs lists and tries every API call. Only on a developer's own computer, never on a public address.
app = FastAPI(title="Hirewith", docs_url="/docs" if LOCAL else None, redoc_url=None, openapi_url="/openapi.json" if LOCAL else None)


@app.exception_handler(ApiError)
def api_error(_: Request, exc: ApiError):
    return JSONResponse(exc.body, status_code=exc.status)


@app.exception_handler(RequestValidationError)
def bad_request(_: Request, __: RequestValidationError):
    return JSONResponse({"error": "bad request"}, status_code=400)


class LimitBody:
    """No request may fill the server's memory, with or without a Content-Length."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.inner(scope, receive, send)
        declared = dict(scope["headers"]).get(b"content-length", b"0")
        if not declared.isdigit() or int(declared) > MAX_BODY:
            return await JSONResponse({"error": "too large"}, status_code=413)(scope, receive, send)
        seen = 0

        async def counted():
            nonlocal seen
            message = await receive()
            seen += len(message.get("body", b""))
            if seen > MAX_BODY:
                return {"type": "http.disconnect"}  # stop reading; the request fails
            return message

        await self.inner(scope, counted, send)


app.add_middleware(LimitBody)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    if "\x00" in request.scope["path"]:
        return JSONResponse({"error": "not found"}, status_code=404)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com; script-src 'self'; "
        # the office map draws tiles and looks addresses up on OpenStreetMap (ADR-0015)
        "img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self' https://nominatim.openstreetmap.org")
    if LOCAL and request.url.path == "/docs":
        # the docs page loads its script and style from jsDelivr
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
            "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https://fastapi.tiangolo.com")
    if request.url.path.startswith("/api"):
        response.headers["Cache-Control"] = "no-store"
    elif response.headers.get("content-type", "").startswith("text/html"):
        response.headers["Cache-Control"] = "no-cache"  # so an update is seen at once
    return response


class Register(Body):
    name: str = ""
    email: str = ""
    password: str = ""
    invite: str = ""


class Login(Body):
    email: str = ""
    password: str = ""


class PasswordChange(Body):
    old: str = ""
    next: str = ""


class RoleBody(Body):
    title: str | None = None
    status: str | None = None
    form: dict | None = None
    journey: list | None = None


@app.post("/api/register", tags=["Accounts"])
def register(body: Register, request: Request, response: Response, db=Depends(database)):
    key = "reg" + client(request)
    if throttle.blocked(key):
        raise ApiError(429, "too many attempts")
    code, email = body.invite.strip(), body.email.lower()
    invite = db.get(Invite, code)
    if invite and (invite.used_by or invite.expires < now()):
        invite = None
    if code != INVITE and not invite:
        throttle.fail(key)
        raise ApiError(403, "invalid or expired invite code")
    if not body.name or not re.fullmatch(r"\S+@\S+\.\S+", email) or len(body.password) < 8:
        raise ApiError(400, "name, valid email and password (8+ chars) required")
    if db.scalar(select(Company).where(Company.email == email)):
        raise ApiError(409, "email already registered")
    salt, digest = hash_password(body.password)
    co = Company(id=new_id("co_"), name=body.name[:80], email=email, salt=salt, hash=digest, plan="free", created_at=now())
    if invite:
        invite.used_by = email
        if invite.plan in PLANS:
            co.plan = invite.plan
    db.add(co)
    db.flush()
    reply = start_session(db, response, co)
    admin.crm_lead({"name": co.name, "email": co.email, "company_name": co.name, "source": "Hirewith",
                    "notes": f"Signed up for Hirewith on the {plan_of(co)['name']} plan", "custom_fields": {"product_interest": "hiring"}},
                   ["src:signup", "plan:" + co.plan, "customer"])
    return reply


@app.post("/api/login", tags=["Accounts"])
def login(body: Login, request: Request, response: Response, db=Depends(database)):
    key = "log" + client(request)
    if throttle.blocked(key):
        raise ApiError(429, "too many attempts, try later")
    co = db.scalar(select(Company).where(Company.email == body.email.lower()))
    if not co or not check_password(body.password, co.salt, co.hash):
        throttle.fail(key)
        raise ApiError(401, "wrong email or password")
    return start_session(db, response, co)


@app.post("/api/logout", tags=["Accounts"])
def logout(request: Request, response: Response, db=Depends(database)):
    token = request.cookies.get(COOKIE)
    if token:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash(token)))
        db.commit()
    response.delete_cookie(COOKIE)
    return {"ok": True}


@app.get("/api/me", tags=["Accounts"])
def me(co: Company = Depends(signed_in), db=Depends(database)):
    return {"company": public_company(co), "base": BASE_URL, "usage": usage(db, co)}


@app.post("/api/password", tags=["Accounts"])
def change_password(body: PasswordChange, request: Request, co: Company = Depends(signed_in), db=Depends(database)):
    if not request.cookies.get(COOKIE):
        raise ApiError(401, "sign in required")
    if not check_password(body.old, co.salt, co.hash):
        raise ApiError(403, "current password is wrong")
    if len(body.next) < 8:
        raise ApiError(400, "new password needs 8+ characters")
    row = db.get(Company, co.id)
    row.salt, row.hash = hash_password(body.next)
    keep = token_hash(request.cookies.get(COOKIE, ""))
    db.execute(delete(LoginSession).where(LoginSession.company_id == co.id, LoginSession.token_hash != keep))
    db.commit()
    return {"ok": True}


def role_json(role: Role) -> dict:
    return {"id": role.id, "slug": role.slug, "title": role.title, "status": role.status, "createdAt": role.created_at,
            "form": role.form, "journey": role.journey}


def own_role(db, co: Company, role_id: str) -> Role:
    role = db.get(Role, role_id)
    if not role or role.company_id != co.id:
        raise ApiError(404, "not found")
    return role


def with_intro(form: dict) -> dict:
    form["introDetails"] = form.get("introDetails") or suggest_intro_details(form)
    form["introTemplate"] = form.get("introTemplate") or DEFAULT_INTRO
    return form


def check_room(db, co: Company) -> None:
    plan = plan_of(co)
    if usage(db, co)["used"]["roles"] >= plan["roles"]:
        raise ApiError(402, f"Your {plan['name']} plan allows {plan['roles']} open role(s). Close one or upgrade (see /pricing).", upgrade=True)


@app.get("/api/roles", tags=["Roles"])
def list_roles(co: Company = Depends(signed_in), db=Depends(database)):
    result = []
    for role in db.scalars(select(Role).where(Role.company_id == co.id).order_by(Role.created_at)):
        people = [c.data for c in db.scalars(select(Candidate).where(Candidate.role_id == role.id))]
        applied = [c for c in people if not c.get("sourced")]
        result.append({**role_json(role), "stats": {
            "applications": len(applied), "sourced": len(people) - len(applied),
            "fits": sum(c.get("verdict") == "fit" for c in people)}})
    return result


@app.post("/api/roles", status_code=201, tags=["Roles"])
def create_role(body: RoleBody, co: Company = Depends(signed_in), db=Depends(database)):
    title = (body.title or "").strip()
    if not title:
        raise ApiError(400, "title required")
    check_room(db, co)
    sent = body.form or {}
    form = with_intro({k: str(sent.get(k) or "")[:4000] for k in FORM_KEYS})
    role = Role(id=new_id("r_"), company_id=co.id, slug=slugify(title), title=title[:120], status="open",
                created_at=now(), form=form, journey=DEFAULT_JOURNEY)
    db.add(role)
    db.commit()
    return role_json(role)


@app.get("/api/roles/{role_id}", tags=["Roles"])
def get_role(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    people = [candidates.for_company(c, role, co) for c in db.scalars(select(Candidate).where(Candidate.role_id == role.id))]
    return {"role": role_json(role), "candidates": sorted(people, key=lambda c: c.get("score", 0), reverse=True),
            "applyUrl": f"{BASE_URL}/apply/{role.slug}", "activity": sharing.activity_of(db, role)}


def set_journey(db, role: Role, sent: list) -> None:
    stages = [s for s in sent if isinstance(s, dict)][:20]
    if len(stages) < 2:
        raise ApiError(400, "a journey needs at least two stages")
    journey = []
    for i, s in enumerate(stages):
        kind = s.get("type") if s.get("type") in ("start", "stage", "assignment", "end") else "stage"
        stage = {"id": str(s.get("id") or "s" + secrets.token_hex(3))[:20], "name": str(s.get("name") or "Stage")[:40],
                 "type": "start" if i == 0 else kind}
        score = str(s.get("autoAdvanceMin") or "").strip()
        if score.isdigit() and int(score):
            stage["autoAdvanceMin"] = min(int(score), 100)
        message = s.get("message")
        if isinstance(message, dict) and message.get("template"):
            stage["message"] = {"channels": [c for c in message.get("channels") or [] if c in ("email", "whatsapp")],
                                "template": str(message["template"])[:1500]}
        journey.append(stage)
    if len({s["id"] for s in journey}) != len(journey):
        raise ApiError(400, "two stages have the same id")
    role.journey = journey
    for row in db.scalars(select(Candidate).where(Candidate.role_id == role.id)):
        if not any(s["id"] == row.data.get("stageId") for s in journey):
            candidates.change(row, stageId=journey[0]["id"])


@app.put("/api/roles/{role_id}", tags=["Roles"])
def update_role(role_id: str, body: RoleBody, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    if body.form:
        # only known fields, always as text
        role.form = {**role.form, **{k: str(v or "")[:4000] for k, v in body.form.items() if k in FORM_KEYS}}
    if body.title:
        role.title = body.title[:120]
    if body.journey is not None:
        set_journey(db, role, body.journey)
    if body.status:
        status = "closed" if body.status == "closed" else "open"
        if status == "open" and role.status != "open":
            check_room(db, co)
        role.status = status
    for row in db.scalars(select(Candidate).where(Candidate.role_id == role.id)):
        candidates.rescore(role, row)  # changing the requirements rescores everyone
    db.commit()
    return role_json(role)


@app.delete("/api/roles/{role_id}", tags=["Roles"])
def delete_role(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    candidates.remove_candidates(db, Candidate.role_id == role.id)
    db.execute(delete(Question).where(Question.role_id == role.id))
    db.execute(delete(Activity).where(Activity.role_id == role.id))
    db.execute(delete(Run).where(Run.role_id == role.id))
    db.execute(delete(RoleSourcing).where(RoleSourcing.role_id == role.id))
    db.delete(role)
    db.commit()
    return {"ok": True}


app.include_router(candidates.router)
app.include_router(applicants.router)
app.include_router(sharing.router)
app.include_router(messaging.router)
app.include_router(scheduling.router)
app.include_router(sourcing.router)
app.include_router(admin.router)
# Windows may not know these; browsers refuse module scripts served as plain text
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx")
mimetypes.add_type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx")

# the built React app, once `npm run build` has been run
DIST = BACKEND.parent / "frontend" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="web")
