"""Things every route file needs."""
import hashlib
import os
import re

from fastapi import Depends, Request

from .core import PLANS, Throttle, now_ms, token_hash
from .db import ApiKey, Company, LoginSession, Session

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


def client(request: Request) -> str:
    return request.client.host if request.client else ""


def public_name(form: dict, co: Company) -> str:
    """A role can hide the real employer behind form.publicName."""
    return form.get("publicName") or form.get("onBehalfOf") or co.name
