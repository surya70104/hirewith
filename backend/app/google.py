"""Google Calendar events with a Meet link, and email sent from the company's own Gmail (FEAT-032, ADR-0019).

Off until the OAuth client ID and secret are set. A Google problem never stops an interview being saved.
"""
import base64
import os
import secrets
import time
from datetime import timedelta
from email.message import EmailMessage
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, Request
from fastapi.responses import RedirectResponse

from .db import Company, GoogleAccount
from .deps import ApiError, BASE_URL, database, public_name, signed_in
from .times import parse_time
from .vault import seal, unseal

router = APIRouter()
AUTH = os.environ.get("HIRING_GOOGLE_AUTH", "https://accounts.google.com/o/oauth2/v2/auth")
TOKEN = os.environ.get("HIRING_GOOGLE_TOKEN", "https://oauth2.googleapis.com/token")
API = os.environ.get("HIRING_GOOGLE_API", "https://www.googleapis.com")
SCOPE = "openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/spreadsheets"
SHEETS = os.environ.get("HIRING_GOOGLE_SHEETS_API", "https://sheets.googleapis.com")
CALLBACK = f"{BASE_URL}/api/google/callback"
states: dict[str, tuple[str, float]] = {}  # one-time sign-in states, ten minutes each
grants: dict[str, tuple[str, str, float]] = {}  # company -> access token, its permissions, valid until


def client_id() -> str:
    return os.environ.get("HIRING_GOOGLE_CLIENT_ID", "")


def client_secret() -> str:
    return os.environ.get("HIRING_GOOGLE_CLIENT_SECRET", "")


def ready() -> bool:
    return bool(client_id() and client_secret())


def _json(reply) -> dict:
    try:
        data = reply.json()
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


@router.get("/api/google/status", tags=["Google"])
def status(co: Company = Depends(signed_in), db=Depends(database)):
    account = db.get(GoogleAccount, co.id)
    return {"available": ready(), "connected": bool(account), "email": account.email if account else ""}


@router.get("/api/google/auth/start", tags=["Google"])
def start(co: Company = Depends(signed_in)):
    if not ready():
        raise ApiError(400, "Google is not set up on this server")
    for key, (company_id, at) in list(states.items()):
        if time.time() - at > 600 or company_id == co.id:
            states.pop(key, None)
    state = secrets.token_hex(16)
    states[state] = (co.id, time.time())
    query = urlencode({"response_type": "code", "client_id": client_id(), "redirect_uri": CALLBACK, "scope": SCOPE, "state": state,
                       "access_type": "offline", "prompt": "consent"})
    return RedirectResponse(f"{AUTH}?{query}", status_code=302)


def connect(db, co: Company, code: str) -> None:
    reply = httpx.post(TOKEN, timeout=20, data={"grant_type": "authorization_code", "code": code, "client_id": client_id(),
                                                "client_secret": client_secret(), "redirect_uri": CALLBACK})
    data = _json(reply)
    refresh, access = data.get("refresh_token"), data.get("access_token")
    if reply.status_code != 200 or not refresh or "calendar.events" not in str(data.get("scope", "")):
        raise ValueError("Google did not give calendar access")  # the person can leave the calendar box unticked
    who = _json(httpx.get(f"{API}/oauth2/v3/userinfo", headers={"Authorization": "Bearer " + str(access)}, timeout=20))
    account = db.get(GoogleAccount, co.id) or GoogleAccount(company_id=co.id)
    account.refresh_token, account.email = seal(refresh), str(who.get("email") or "your Google account")[:254]
    grants.pop(co.id, None)
    db.add(account)
    db.commit()


@router.get("/api/google/callback", tags=["Google"])
def callback(request: Request, co: Company = Depends(signed_in), db=Depends(database)):
    state, code = request.query_params.get("state", ""), request.query_params.get("code", "")
    issued = states.pop(state, None)
    done = "failed"
    if issued and issued[0] == co.id and time.time() - issued[1] < 600 and code:
        try:
            connect(db, co, code)
            done = "connected"
        except (ValueError, httpx.HTTPError):
            db.rollback()
    return RedirectResponse(f"/?google={done}", status_code=302)


@router.post("/api/google/disconnect", tags=["Google"])
def disconnect(co: Company = Depends(signed_in), db=Depends(database)):
    account = db.get(GoogleAccount, co.id)
    grants.pop(co.id, None)
    if account:
        db.delete(account)
        db.commit()
    return {"ok": True}


def access_grant(db, account: GoogleAccount) -> tuple[str, str]:
    """An access token, and the permissions the person gave. Kept for most of its hour, so each save or send does not ask Google again."""
    hit = grants.get(account.company_id)
    if hit and hit[2] > time.time():
        return hit[0], hit[1]
    reply = httpx.post(TOKEN, timeout=20, data={"grant_type": "refresh_token", "refresh_token": unseal(account.refresh_token),
                                                "client_id": client_id(), "client_secret": client_secret()})
    data = _json(reply)
    if data.get("error") == "invalid_grant":  # permission withdrawn or expired
        grants.pop(account.company_id, None)
        db.delete(account)
        raise ValueError("Google access has ended. Connect Google again")
    if reply.status_code != 200 or not data.get("access_token"):
        raise ValueError("Google did not accept the connection")
    scope = str(data.get("scope", ""))
    grants[account.company_id] = (data["access_token"], scope, time.time() + max(60, int(data.get("expires_in") or 3600) - 300))
    return data["access_token"], scope


def access_token(db, account: GoogleAccount) -> str:
    return access_grant(db, account)[0]


def gmail_send(db, co: Company, to: str, subject: str, text: str) -> str:
    """"sent", or "not-allowed" when Google was connected before sending email was asked for."""
    account = db.get(GoogleAccount, co.id)
    if not (ready() and account):
        return "not-connected"
    token, scope = access_grant(db, account)
    if "gmail.send" not in scope:
        return "not-allowed"
    mail = EmailMessage()
    mail["To"], mail["Subject"] = to, subject
    mail.set_content(text)
    raw = {"raw": base64.urlsafe_b64encode(mail.as_bytes()).decode()}
    reply = httpx.post(f"{API}/gmail/v1/users/me/messages/send", headers={"Authorization": "Bearer " + token}, timeout=30, json=raw)
    if reply.status_code == 401:
        grants.pop(co.id, None)
        reply = httpx.post(f"{API}/gmail/v1/users/me/messages/send", headers={"Authorization": "Bearer " + access_token(db, account)}, timeout=30, json=raw)
    if reply.status_code >= 300:
        raise ValueError("Gmail: " + str((_json(reply).get("error") or {}).get("message") or reply.status_code)[:200])
    return "sent"


def sheet_create(db, co: Company, title: str, rows: list[list[str]]) -> str:
    """A new spreadsheet in the company's own Drive, with the rows in it. Returns its address, or "" when not allowed."""
    account = db.get(GoogleAccount, co.id)
    if not (ready() and account):
        return ""
    token, scope = access_grant(db, account)
    if "auth/spreadsheets" not in scope:
        return ""
    headers = {"Authorization": "Bearer " + token}
    made = httpx.post(f"{SHEETS}/v4/spreadsheets", headers=headers, json={"properties": {"title": title[:120]}}, timeout=30)
    data = _json(made)
    if made.status_code >= 300 or not data.get("spreadsheetId"):
        raise ValueError("Google Sheets: " + str((data.get("error") or {}).get("message") or made.status_code)[:200])
    # RAW: every cell stays the text it is, never a formula
    filled = httpx.put(f"{SHEETS}/v4/spreadsheets/{data['spreadsheetId']}/values/A1", headers=headers, params={"valueInputOption": "RAW"},
                       json={"range": "A1", "majorDimension": "ROWS", "values": rows}, timeout=60)
    if filled.status_code >= 300:
        raise ValueError("Google Sheets: " + str((_json(filled).get("error") or {}).get("message") or filled.status_code)[:200])
    return str(data.get("spreadsheetUrl") or f"https://docs.google.com/spreadsheets/d/{data['spreadsheetId']}")


def event_body(co: Company, role, c: dict, iv: dict) -> dict:
    start = parse_time(iv["at"])
    company = public_name(role.form, co)
    body = {
        "summary": f"Interview: {c.get('name')} - {role.title}",
        "description": f"Interview for the {role.title} role{' at ' + company if company else ''}." + (f"\nJoin: {iv['link']}" if iv.get("link") else ""),
        "start": {"dateTime": start.isoformat()}, "end": {"dateTime": (start + timedelta(minutes=45)).isoformat()},
        "location": (iv.get("link") or "Online") if iv.get("mode") == "online" else "In person",
    }
    return body  # no attendees: the candidate is told only when the recruiter clicks Send


def events(db, account: GoogleAccount, method: str, event_id: str = "", **params):
    headers = {"Authorization": "Bearer " + access_token(db, account)}
    url = f"{API}/calendar/v3/calendars/primary/events" + (f"/{event_id}" if event_id else "")
    query = {"sendUpdates": "none", "conferenceDataVersion": 1}
    reply = httpx.request(method, url, headers=headers, params=query, timeout=30, **params)
    if reply.status_code == 401:  # the saved token went stale: ask for a new one once
        grants.pop(account.company_id, None)
        reply = httpx.request(method, url, headers={"Authorization": "Bearer " + access_token(db, account)}, params=query, timeout=30, **params)
    if reply.status_code >= 300 and not (method == "DELETE" and reply.status_code in (404, 410)):
        raise ValueError("Google Calendar: " + str((_json(reply).get("error") or {}).get("message") or reply.status_code)[:200])
    return _json(reply)


def sync(db, co: Company, role, c: dict, iv: dict, create: bool = False) -> str:
    """Keeps the event in step with the interview. Changes iv in place and returns the problem, if any."""
    event_id = iv.get("googleEventId", "")
    if not (event_id or create):
        return ""
    account = db.get(GoogleAccount, co.id)
    if not (ready() and account):
        return "Google is not connected, so the calendar was not changed."
    try:
        if iv.get("status") == "cancelled":
            if event_id:
                events(db, account, "DELETE", event_id)
                iv["googleEventId"] = ""
        elif not parse_time(iv.get("at")):
            return "Set a date and time to add it to Google Calendar." if create else ""
        elif event_id:
            events(db, account, "PATCH", event_id, json=event_body(co, role, c, iv))
        else:
            body = event_body(co, role, c, iv)
            if iv.get("mode") == "online" and not iv.get("link"):
                body["conferenceData"] = {"createRequest": {"requestId": iv["id"], "conferenceSolutionKey": {"type": "hangoutsMeet"}}}
            made = events(db, account, "POST", json=body)
            iv["googleEventId"] = str(made.get("id") or "")
            if not iv.get("link") and str(made.get("hangoutLink") or "").startswith("https://"):
                iv["link"] = made["hangoutLink"][:300]
    except (ValueError, httpx.HTTPError) as exc:
        return str(exc) if isinstance(exc, ValueError) else "Google could not be reached"
    return ""


def remove(db, co: Company, iv: dict) -> None:
    account = db.get(GoogleAccount, co.id)
    if iv.get("googleEventId") and account and ready():
        try:
            events(db, account, "DELETE", iv["googleEventId"])
        except (ValueError, httpx.HTTPError):
            pass  # the interview is being deleted either way
