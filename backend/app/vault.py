"""Keeps other services' keys unreadable in the database (ADR-0018).

With HIRING_SECRET_KEY set, mail, WhatsApp, LinkedIn and feed keys are stored encrypted. Without it (a
developer's own computer) they are stored as typed. A value encrypted with another key reads as empty,
so the company is asked to connect again rather than sending rubbish anywhere.
"""
import base64
import hashlib
import os
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken

from . import db  # noqa: F401  (importing it reads backend/.env)

MARK = "enc:"


@lru_cache(maxsize=4)
def _box(key: str) -> Fernet:
    return Fernet(base64.urlsafe_b64encode(hashlib.scrypt(key.encode(), salt=b"hirewith-secrets", n=2**14, r=8, p=1, dklen=32)))


def seal(value: str) -> str:
    key = os.environ.get("HIRING_SECRET_KEY", "")
    if not key or not value or value.startswith(MARK):
        return value
    return MARK + _box(key).encrypt(value.encode()).decode()


def unseal(value: str) -> str:
    if not isinstance(value, str) or not value.startswith(MARK):
        return value
    key = os.environ.get("HIRING_SECRET_KEY", "")
    if not key:
        return ""
    try:
        return _box(key).decrypt(value[len(MARK):].encode()).decode()
    except InvalidToken:
        return ""
