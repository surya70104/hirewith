"""Sending: Zoho Mail, Resend and the WhatsApp Cloud API. Without keys, messages stay in the outbox (dry-run).

Also the alerts to the hiring desk's WhatsApp, and the messaging settings screen.
"""
import os
import re
import threading
import time

import httpx
from fastapi import APIRouter, Depends

from . import notify
from .company import logo_version, masked, save_settings, settings_of
from .core import new_id, now
from .db import Alert, Company, Session
from .deps import ApiError, database, plan_of, signed_in
from .models import Body

router = APIRouter()
ZOHO_DCS = ("in", "com", "eu", "com.au", "jp", "ca", "sa", "uk", "com.cn")
ZOHO_KEYS = ("zohoDc", "zohoClientId", "zohoSecretKey", "zohoRefreshToken", "zohoAccountId", "zohoFrom")
_zoho_tokens: dict[str, tuple[str, float]] = {}
# the hiring desk's own WhatsApp business number, for alerts and approved templates
WA_TOKEN = os.environ.get("HIRING_WA_TOKEN", "")
WA_PHONE_ID = os.environ.get("HIRING_WA_PHONE_ID", "")
WA_TO = re.sub(r"\D", "", os.environ.get("HIRING_WA_ALERT_TO", ""))
WA_TEMPLATE = os.environ.get("HIRING_WA_ALERT_TEMPLATE", "")
WA_LANG = os.environ.get("HIRING_WA_TEMPLATE_LANG", "en")
WA_VERSION = os.environ.get("HIRING_WA_VERSION", "v23.0")  # Meta retires old Graph API versions


def international(phone: str) -> str:
    digits = re.sub(r"\D", "", phone).lstrip("0")
    return "91" + digits if len(digits) == 10 else digits


def company_post(s: dict, to: str, payload: dict):
    return httpx.post(f"https://graph.facebook.com/{WA_VERSION}/{s['waPhoneId']}/messages", headers={"Authorization": "Bearer " + s["waToken"]},
                      timeout=30, json={"messaging_product": "whatsapp", "to": international(to), **payload})


def template_message(name: str, language: str, values: list[str]) -> dict:
    components = [{"type": "body", "parameters": [{"type": "text", "text": v} for v in values]}] if values else []
    return {"type": "template", "template": {"name": name, "language": {"code": language}, "components": components}}


def _json(reply) -> dict:
    try:
        data = reply.json()
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def zoho_url(sub: str, dc: str, path: str) -> str:
    return f"https://{sub}.zoho.{dc}{path}"


def zoho_token(dc: str, params: dict) -> dict:
    reply = httpx.post(zoho_url("accounts", dc, "/oauth/v2/token"), data=params, timeout=20)
    data = _json(reply)
    if reply.status_code >= 300 or data.get("error") or not data.get("access_token"):
        raise ValueError(f"Zoho sign-in failed: {data.get('error') or reply.status_code}")
    return data


def zoho_access(company_id: str, s: dict) -> str:
    hit = _zoho_tokens.get(company_id)
    if hit and hit[1] > time.time() + 60:
        return hit[0]
    data = zoho_token(s["zohoDc"], {"grant_type": "refresh_token", "client_id": s["zohoClientId"], "client_secret": s["zohoSecretKey"], "refresh_token": s["zohoRefreshToken"]})
    _zoho_tokens[company_id] = (data["access_token"], time.time() + int(data.get("expires_in") or 3600))
    return data["access_token"]


def zoho_ready(s: dict) -> bool:
    return bool(s.get("zohoRefreshToken") and s.get("zohoAccountId") and s.get("zohoFrom"))


def zoho_send(company_id: str, s: dict, to: str, subject: str, body: str) -> None:
    reply = httpx.post(zoho_url("mail", s["zohoDc"], f"/api/accounts/{s['zohoAccountId']}/messages"), timeout=30,
                       headers={"Authorization": "Zoho-oauthtoken " + zoho_access(company_id, s)},
                       json={"fromAddress": s["zohoFrom"], "toAddress": to, "subject": subject, "content": body, "mailFormat": "plaintext"})
    data = _json(reply)
    status = data.get("status") or {}
    if reply.status_code >= 300 or (status and status.get("code") != 200):
        raise ValueError(f"Zoho Mail: {(data.get('data') or {}).get('moreInfo') or status.get('description') or reply.status_code}")


def can_email(s: dict) -> bool:
    return zoho_ready(s) or bool(s.get("resendKey") and s.get("fromEmail"))


def deliver(company_id: str, s: dict, channel: str, to: str, subject: str, body: str, values: list[str] | None = None, template: str = "") -> tuple[str, str]:
    """(status, note). Never raises: a failed send is recorded, not lost."""
    try:
        if channel == "email" and zoho_ready(s):
            zoho_send(company_id, s, to, subject, body)
            return "sent", "via Zoho Mail as " + s["zohoFrom"]
        if channel == "email" and s.get("resendKey") and s.get("fromEmail"):
            reply = httpx.post("https://api.resend.com/emails", headers={"Authorization": "Bearer " + s["resendKey"]}, timeout=30,
                               json={"from": s["fromEmail"], "to": [to], "subject": subject, "text": body})
            return ("sent", "") if reply.status_code < 300 else ("failed", reply.text[:200])
        if channel == "whatsapp" and s.get("waToken") and s.get("waPhoneId"):
            # an automatic message uses the approved template when one is set; typed text goes as typed
            template = (template or s.get("waTemplate")) if values else ""
            message = template_message(template, s.get("waTemplateLang") or "en", values) if template else {"type": "text", "text": {"body": body}}
            reply = company_post(s, to, message)
            return ("sent", f"template {template}" if template else "") if reply.status_code < 300 else ("failed", reply.text[:200])
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        return "failed", str(exc)[:200]
    return "dry-run", "No provider configured: stored in outbox only"


def desk_ready() -> bool:
    return bool(WA_TOKEN and WA_PHONE_ID)


def desk_post(payload: dict, to: str) -> tuple[bool, str]:
    try:
        reply = httpx.post(f"https://graph.facebook.com/{WA_VERSION}/{WA_PHONE_ID}/messages", headers={"Authorization": "Bearer " + WA_TOKEN},
                           json={"messaging_product": "whatsapp", "to": to, **payload}, timeout=30)
    except httpx.HTTPError as exc:
        return False, "could not reach WhatsApp: " + str(exc)[:150]
    error = _json(reply).get("error") or {}
    return reply.status_code < 300, f"{error.get('code', '')} {(error.get('error_data') or {}).get('details') or error.get('message') or ''}".strip()[:200]


def _send_alert(alert_id: str, text: str) -> None:
    ok, error = desk_post({"type": "text", "text": {"body": text, "preview_url": False}}, WA_TO)
    if not ok and WA_TEMPLATE:  # outside the 24-hour window only an approved template goes through
        one = re.sub(r" {4,}", " ", re.sub(r"\s*\n+\s*", " · ", text))[:1000]
        ok, error = desk_post({"type": "template", "template": {"name": WA_TEMPLATE, "language": {"code": WA_LANG},
                              "components": [{"type": "body", "parameters": [{"type": "text", "text": one}]}]}}, WA_TO)
    with Session() as db:
        row = db.get(Alert, alert_id)
        if row:
            row.data = {**row.data, "status": "sent" if ok else "failed", "error": "" if ok else error}
            db.commit()


def alert_desk(db, text: str, company_id: str = "", kind: str = "") -> None:
    """Keeps the alert for the admin page, and sends it to the hiring desk when a number is configured. With a company and a kind, that company is told by email if it asked to be."""
    if company_id and kind:
        notify.company(db, company_id, kind, text.splitlines()[0][:120], text)
    alert_id, ts, text = new_id("al_"), now(), text[:1500]
    db.add(Alert(id=alert_id, ts=ts, data={"ts": ts, "text": text, "status": "off"}))
    if desk_ready() and WA_TO:
        threading.Timer(2, _send_alert, (alert_id, text)).start()  # after the request has been saved


class Keys(Body):
    fromEmail: str | None = None
    resendKey: str | None = None
    waToken: str | None = None
    waPhoneId: str | None = None
    waTemplate: str | None = None
    waTemplateLang: str | None = None
    waInterviewTemplate: str | None = None
    telegramToken: str | None = None
    telegramChat: str | None = None


class ZohoSetup(Body):
    dc: str = "in"
    from_: str = ""
    clientId: str = ""
    clientSecret: str = ""
    code: str = ""


class TestMail(Body):
    to: str = ""


def company_json(co: Company, s: dict) -> dict:
    return {"id": co.id, "name": co.name, "email": co.email, "logo": logo_version(s), "settings": masked(s)}


def reply_settings(co: Company, s: dict) -> dict:
    return {"company": company_json(co, s), "settings": masked(s), "zohoReady": zoho_ready(s), "deskReady": desk_ready()}


@router.get("/api/settings", tags=["Messaging"])
def get_settings(co: Company = Depends(signed_in), db=Depends(database)):
    return reply_settings(co, settings_of(db, co.id))


@router.put("/api/settings", tags=["Messaging"])
def put_settings(body: Keys, co: Company = Depends(signed_in), db=Depends(database)):
    s = settings_of(db, co.id)
    for key, value in body.model_dump(exclude_none=True).items():
        if not value.startswith("••••"):  # the masked value sent back unchanged
            s[key] = value.strip()[:500]
    save_settings(db, co.id, s)
    db.commit()
    return reply_settings(co, s)


@router.post("/api/settings/zoho", tags=["Messaging"])
def connect_zoho(body: dict, co: Company = Depends(signed_in), db=Depends(database)):
    """Exchange the one-time grant code, then find the mailbox that matches the From address."""
    dc = body.get("dc") if body.get("dc") in ZOHO_DCS else "in"
    sender, client_id, secret, code = (str(body.get(k) or "").strip() for k in ("from", "clientId", "clientSecret", "code"))
    sender = sender.lower()
    if not re.fullmatch(r"\S+@\S+\.\S+", sender) or not client_id or not secret or not code:
        raise ApiError(400, "From address, client ID, client secret and grant code are all needed")
    try:
        token = zoho_token(dc, {"grant_type": "authorization_code", "client_id": client_id, "client_secret": secret, "code": code})
        if not token.get("refresh_token"):
            raise ValueError("Zoho returned no refresh token. Generate a new grant code and try again.")
        reply = httpx.get(zoho_url("mail", dc, "/api/accounts"), headers={"Authorization": "Zoho-oauthtoken " + token["access_token"]}, timeout=20)
        data = _json(reply)
        if reply.status_code >= 300:
            raise ValueError("Could not read Zoho Mail accounts. Check the scopes include ZohoMail.accounts.READ.")
        found = None
        for account in data.get("data") or []:
            addresses = [account.get("primaryEmailAddress"), account.get("mailboxAddress"),
                         *[e.get("mailId") for e in account.get("emailAddress") or []], *[e.get("fromAddress") for e in account.get("sendMailDetails") or []]]
            if sender in [str(a).lower() for a in addresses if a]:
                found = account
        if not found:
            raise ValueError(f"{sender} is not a mailbox or send-as address of this Zoho account")
    except (ValueError, httpx.HTTPError) as exc:
        raise ApiError(400, str(exc) if isinstance(exc, ValueError) else "Zoho could not be reached")
    s = {**settings_of(db, co.id), "zohoDc": dc, "zohoClientId": client_id, "zohoSecretKey": secret,
         "zohoRefreshToken": token["refresh_token"], "zohoAccountId": str(found["accountId"]), "zohoFrom": sender}
    _zoho_tokens[co.id] = (token["access_token"], time.time() + int(token.get("expires_in") or 3600))
    save_settings(db, co.id, s)
    db.commit()
    return reply_settings(co, s)


@router.delete("/api/settings/zoho", tags=["Messaging"])
def disconnect_zoho(co: Company = Depends(signed_in), db=Depends(database)):
    s = {k: v for k, v in settings_of(db, co.id).items() if k not in ZOHO_KEYS}
    _zoho_tokens.pop(co.id, None)
    save_settings(db, co.id, s)
    db.commit()
    return reply_settings(co, s)


@router.post("/api/settings/zoho/test", tags=["Messaging"])
def test_zoho(body: TestMail, co: Company = Depends(signed_in), db=Depends(database)):
    s = settings_of(db, co.id)
    if not zoho_ready(s):
        raise ApiError(400, "Connect Zoho Mail first")
    to = body.to if re.fullmatch(r"\S+@\S+\.\S+", body.to) else s["zohoFrom"]
    try:
        zoho_send(co.id, s, to, "Hirewith test email", f"This is a test from Hirewith for {co.name}. Candidate emails will be sent from {s['zohoFrom']}.")
    except (ValueError, httpx.HTTPError) as exc:
        raise ApiError(400, str(exc)[:200])
    return {"ok": True, "to": to}


@router.post("/api/settings/whatsapp/test", tags=["Messaging"])
def test_whatsapp(body: TestMail, co: Company = Depends(signed_in), db=Depends(database)):
    """Meta's ready-made hello_world template, so the keys and the number can be checked."""
    if not plan_of(co)["whatsapp"]:
        raise ApiError(402, "WhatsApp needs a paid plan")
    s = settings_of(db, co.id)
    if not (s.get("waToken") and s.get("waPhoneId")):
        raise ApiError(400, "Save the phone number ID and access token first")
    to = international(body.to)
    if len(to) < 11:
        raise ApiError(400, "Enter the phone number to send the test to")
    try:
        reply = company_post(s, to, template_message("hello_world", "en_US", []))
    except (httpx.HTTPError, ValueError):
        raise ApiError(400, "WhatsApp could not be reached")
    if reply.status_code >= 300:
        raise ApiError(400, "WhatsApp said: " + str((_json(reply).get("error") or {}).get("message") or reply.status_code)[:200])
    return {"ok": True, "to": to}


@router.get("/api/wa/status", tags=["Messaging"])
def whatsapp_status(co: Company = Depends(signed_in)):
    return {"configured": desk_ready()}
