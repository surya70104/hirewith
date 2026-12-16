"""Telegram: post a role's job text to the company's own channel (FEAT-033). The bot token stays on the server."""
import os
import re

import httpx
from fastapi import APIRouter, Depends

from .company import settings_of
from .db import Company
from .deps import ApiError, LOCAL, database, signed_in
from .models import Body
from .sharing import Entry, kit_for, log, own_role

router = APIRouter()
API = os.environ.get("HIRING_TELEGRAM_API", "https://api.telegram.org")
CHAT = re.compile(r"@[A-Za-z][A-Za-z0-9_]{4,31}|-?\d{5,20}")


def send(s: dict, text: str) -> int:
    """Posts to the channel and returns the message number. Errors never carry the token."""
    token, chat = s.get("telegramToken", ""), s.get("telegramChat", "")
    if not (token and CHAT.fullmatch(chat)):
        raise ValueError("Save the bot token and the channel (like @mychannel) in Messaging settings first")
    try:
        reply = httpx.post(f"{API}/bot{token}/sendMessage", json={"chat_id": chat, "text": text[:4000]}, timeout=20)
        data = reply.json()
    except (httpx.HTTPError, ValueError):
        raise ValueError("Telegram could not be reached")
    if not data.get("ok"):
        raise ValueError("Telegram said: " + str(data.get("description") or reply.status_code)[:200])
    return int(data["result"]["message_id"])


@router.get("/api/telegram/status", tags=["Telegram"])
def status(co: Company = Depends(signed_in), db=Depends(database)):
    s = settings_of(db, co.id)
    return {"configured": bool(s.get("telegramToken") and CHAT.fullmatch(s.get("telegramChat", "")))}


@router.post("/api/settings/telegram/test", tags=["Telegram"])
def test(co: Company = Depends(signed_in), db=Depends(database)):
    try:
        send(settings_of(db, co.id), f"Test from Hirewith for {co.name}. Job posts will appear in this channel.")
    except ValueError as exc:
        raise ApiError(400, str(exc))
    return {"ok": True}


@router.post("/api/roles/{role_id}/telegram-post", tags=["Telegram"])
def post(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    if role.status != "open":
        raise ApiError(400, "This role is closed")
    if LOCAL:
        raise ApiError(400, "The apply link works only on this computer. Put the app online before publishing")
    s = kit_for(role, co)
    s_settings = settings_of(db, co.id)
    try:
        message = send(s_settings, s["text"].replace(s["url"], s["url"] + "?src=telegram"))
    except ValueError as exc:
        raise ApiError(400, str(exc))
    chat = s_settings["telegramChat"]
    link = f"https://t.me/{chat[1:]}/{message}" if chat.startswith("@") else ""
    return {"ok": True, "activity": log(db, co, role, Entry(kind="post", portal="Telegram", title="Posted on Telegram", url=link))}
