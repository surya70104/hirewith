"""Upload a job description, the job post, the posting log and LinkedIn publishing (FEAT-027, 024, 029)."""
import os
import secrets
import threading
import time
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import select

from .candidates import read_body
from .core import new_id, now, now_ms
from .db import Activity, Company, LinkedInAccount, Role
from .vault import seal, unseal
from .deps import ApiError, BASE_URL, LOCAL, database, public_name, signed_in
from .jdreader import file_text, role_from_text
from .models import Body
from .post import extras, jd_check, share_kit

router = APIRouter()

# LinkedIn is off until the app's client ID and secret are set. It only publishes a post the recruiter confirms.
CLIENT_ID = os.environ.get("HIRING_LI_CLIENT_ID", "")
CLIENT_SECRET = os.environ.get("HIRING_LI_CLIENT_SECRET", "")
AUTH = os.environ.get("HIRING_LI_AUTH", "https://www.linkedin.com/oauth/v2")
API = os.environ.get("HIRING_LI_API", "https://api.linkedin.com")
CALLBACK = f"{BASE_URL}/api/linkedin/auth/callback"
states: dict[str, tuple[str, float]] = {}  # one-time sign-in states, ten minutes each
publishing: set[str] = set()  # roles being published right now, so a double click posts once
publishing_lock = threading.Lock()


def own_role(db, co: Company, role_id: str) -> Role:
    role = db.get(Role, role_id)
    if not role or role.company_id != co.id:
        raise ApiError(404, "not found")
    return role


@router.post("/api/roles/from-jd", tags=["Roles"])
def from_document(co: Company = Depends(signed_in), body: dict = Depends(read_body)):
    """Reads a file (or text) and returns form values. Saves nothing: the manager checks them first."""
    try:
        text = file_text(body.get("name"), body.get("data")) if body.get("data") else str(body.get("text") or "")
    except ValueError as exc:
        raise ApiError(400, str(exc))
    if len(text.strip()) < 20:
        raise ApiError(400, "No readable text found. A scanned PDF has none; paste the text instead")
    return role_from_text(text)


def kit_for(role: Role, co: Company) -> dict:
    return share_kit(role.title, role.form, role.journey, public_name(role.form, co), f"{BASE_URL}/apply/{role.slug}")


@router.post("/api/roles/{role_id}/sharekit", tags=["Post and share"])
def sharekit(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    kit = kit_for(role, co)
    return {**kit, **extras(role.form, kit["url"], BASE_URL), "check": jd_check(role.form)}


class Entry(Body):
    kind: str = "note"
    portal: str = ""
    title: str = ""
    detail: str = ""
    url: str = ""
    viewed: int = 0
    captured: int = 0


def log(db, co: Company, role: Role, entry: Entry) -> dict:
    activity_id, ts = new_id("a_"), now()
    data = {"id": activity_id, "companyId": co.id, "roleId": role.id, "ts": ts, "kind": entry.kind[:20], "portal": entry.portal[:30],
            "title": entry.title[:160], "detail": entry.detail[:2000], "url": entry.url[:500] if entry.url.startswith(("https://", "http://")) else "",
            "viewed": entry.viewed, "captured": entry.captured}
    db.add(Activity(id=activity_id, company_id=co.id, role_id=role.id, ts=ts, data=data))
    db.commit()
    return data


@router.post("/api/roles/{role_id}/activity", tags=["Post and share"])
def add_activity(role_id: str, entry: Entry, co: Company = Depends(signed_in), db=Depends(database)):
    return {"ok": True, **log(db, co, own_role(db, co, role_id), entry)}


def activity_of(db, role: Role) -> list[dict]:
    return [a.data for a in db.scalars(select(Activity).where(Activity.role_id == role.id).order_by(Activity.ts.desc()))]


def ready() -> bool:
    return bool(CLIENT_ID and CLIENT_SECRET)


def linked(db, co: Company) -> LinkedInAccount | None:
    account = db.get(LinkedInAccount, co.id)
    return account if account and account.expires_ms > now_ms() else None


@router.get("/api/linkedin/auth/status", tags=["LinkedIn"])
def status(co: Company = Depends(signed_in), db=Depends(database)):
    account = linked(db, co)
    return {"available": ready(), "connected": bool(account), "name": account.name if account else ""}


@router.get("/api/linkedin/auth/start", tags=["LinkedIn"])
def start(co: Company = Depends(signed_in)):
    if not ready():
        raise ApiError(400, "LinkedIn is not set up on this server")
    for key, (company_id, at) in list(states.items()):
        if time.time() - at > 600 or company_id == co.id:
            states.pop(key, None)
    state = secrets.token_hex(16)
    states[state] = (co.id, time.time())
    query = urlencode({"response_type": "code", "client_id": CLIENT_ID, "redirect_uri": CALLBACK, "state": state, "scope": "openid profile w_member_social"})
    return RedirectResponse(f"{AUTH}/authorization?{query}", status_code=302)


def connect(db, co: Company, code: str) -> None:
    reply = httpx.post(f"{AUTH}/accessToken", timeout=20, data={"grant_type": "authorization_code", "code": code, "client_id": CLIENT_ID,
                                                               "client_secret": CLIENT_SECRET, "redirect_uri": CALLBACK})
    token = reply.json().get("access_token") if reply.status_code == 200 else None
    if not token:
        raise ValueError("LinkedIn did not give access")
    seconds = int(reply.json().get("expires_in") or 5184000)
    who = httpx.get(f"{API}/v2/userinfo", headers={"Authorization": "Bearer " + token}, timeout=20)
    info = who.json() if who.status_code == 200 else {}
    if not info.get("sub"):
        raise ValueError("LinkedIn did not say who signed in")
    account = db.get(LinkedInAccount, co.id) or LinkedInAccount(company_id=co.id)
    account.token, account.sub, account.name = seal(token), str(info["sub"]), str(info.get("name") or "your profile")[:120]
    account.expires_ms = now_ms() + seconds * 1000
    db.add(account)
    db.commit()


@router.get("/api/linkedin/auth/callback", tags=["LinkedIn"])
def callback(request: Request, co: Company = Depends(signed_in), db=Depends(database)):
    state, code = request.query_params.get("state", ""), request.query_params.get("code", "")
    issued = states.pop(state, None)
    done = "failed"
    # the state must have been issued to the company that is signed in here
    if issued and issued[0] == co.id and time.time() - issued[1] < 600 and code:
        try:
            connect(db, co, code)
            done = "connected"
        except (ValueError, httpx.HTTPError):
            db.rollback()
    return RedirectResponse(f"/?linkedin={done}", status_code=302)


@router.post("/api/linkedin/auth/disconnect", tags=["LinkedIn"])
def disconnect(co: Company = Depends(signed_in), db=Depends(database)):
    account = db.get(LinkedInAccount, co.id)
    if account:
        db.delete(account)
        db.commit()
    return {"ok": True}


def publish(db, account: LinkedInAccount, text: str) -> str:
    reply = httpx.post(f"{API}/v2/ugcPosts", timeout=30,
                       headers={"Authorization": "Bearer " + unseal(account.token), "X-Restli-Protocol-Version": "2.0.0"},
                       json={"author": "urn:li:person:" + account.sub, "lifecycleState": "PUBLISHED",
                             "specificContent": {"com.linkedin.ugc.ShareContent": {"shareCommentary": {"text": text}, "shareMediaCategory": "NONE"}},
                             "visibility": {"com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC"}})
    if reply.status_code == 401:
        db.delete(account)
        db.commit()
        raise ValueError("LinkedIn access has ended. Connect LinkedIn again")
    try:
        body = reply.json()
    except ValueError:
        body = {}
    if reply.status_code >= 300:
        raise ValueError("LinkedIn refused the post" + (f": {str(body.get('message'))[:200]}" if body.get("message") else ""))
    urn = reply.headers.get("x-restli-id") or body.get("id") or ""
    return f"https://www.linkedin.com/feed/update/{urn}/" if urn else ""


@router.post("/api/roles/{role_id}/linkedin-post", tags=["LinkedIn"])
def linkedin_post(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    account = linked(db, co)
    if not ready() or not account:
        raise ApiError(400, "Connect LinkedIn first")
    if role.status != "open":
        raise ApiError(400, "This role is closed")
    if LOCAL:
        raise ApiError(400, "The apply link works only on this computer. Put the app online before publishing")
    with publishing_lock:
        if role.id in publishing:
            raise ApiError(409, "This role is being posted right now")
        publishing.add(role.id)
    try:
        kit = kit_for(role, co)
        try:
            link = publish(db, account, kit["text"].replace(kit["url"], kit["url"] + "?src=linkedin"))
        except (ValueError, httpx.HTTPError) as exc:
            raise ApiError(400, str(exc) if isinstance(exc, ValueError) else "LinkedIn could not be reached")
        return {"ok": True, "activity": log(db, co, role, Entry(kind="post", portal="LinkedIn", title="Posted on LinkedIn", url=link))}
    finally:
        publishing.discard(role.id)
