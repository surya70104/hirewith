"""Download a role's candidates as CSV, or send them to a new Google Sheet in the company's own Drive (FEAT-033)."""
import csv
import io
import re

import httpx
from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy import select

from . import google
from .candidates import for_company
from .db import Candidate, Company
from .deps import ApiError, database, signed_in
from .sharing import Entry, log, own_role

router = APIRouter()
HEAD = ["Name", "Email", "Phone", "Stage", "Score", "Verdict", "Source", "Current title", "Location", "Years", "Notice", "Skills", "Applied on", "Profile link"]


def safe(value) -> str:
    """Text only: a cell that starts like a formula gets a leading quote, so it cannot run anywhere."""
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(value if value is not None else ""))
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def rows_of(db, co: Company, role) -> list[list[str]]:
    people = [for_company(r, role, co) for r in db.scalars(select(Candidate).where(Candidate.role_id == role.id))]
    people.sort(key=lambda c: c.get("score", 0), reverse=True)
    return [[safe(v) for v in (c.get("name"), c.get("email"), c.get("phone"), c.get("stage"), c.get("score"), c.get("verdict"), c.get("source"),
                               c.get("title") or c.get("headline"), c.get("location"), c.get("years"), c.get("notice"), ", ".join(c.get("skills") or []),
                               str(c.get("createdAt", ""))[:10], c.get("profileUrl"))] for c in people]


@router.get("/api/roles/{role_id}/export.csv", tags=["Export"])
def download(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    out = io.StringIO()
    csv.writer(out).writerows([HEAD, *rows_of(db, co, role)])
    name = re.sub(r"[^A-Za-z0-9]+", "-", role.title).strip("-") or "candidates"
    # the byte order mark makes Excel read the accents right
    return Response("﻿" + out.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}-candidates.csv"'})


@router.post("/api/roles/{role_id}/export/sheets", tags=["Export"])
def to_sheets(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    role = own_role(db, co, role_id)
    try:
        url = google.sheet_create(db, co, f"Hirewith: {role.title} candidates", [HEAD, *rows_of(db, co, role)])
    except (ValueError, httpx.HTTPError) as exc:
        raise ApiError(400, str(exc) if isinstance(exc, ValueError) else "Google could not be reached")
    if not url:
        raise ApiError(400, "Connect Google in Messaging settings first, and allow Google Sheets")
    log(db, co, role, Entry(kind="note", portal="Google Sheets", title="Exported the candidates to Google Sheets", url=url))
    return {"url": url}
