"""Role templates, the form helper, the job description check, saved keywords, resume text and candidate briefs."""
import re
from datetime import datetime

from fastapi import APIRouter, Depends
from sqlalchemy import select

from .core import FORM_KEYS, new_id, now, suggest_intro_details, DEFAULT_INTRO
from .db import Candidate, Company, Resume, Role, RoleTemplate
from .deps import ApiError, BASE_URL, database, public_name, signed_in
from .journey import change
from .messaging import alert_desk
from .models import Body
from .post import jd_check
from . import resumes

router = APIRouter()


def own_role(db, co: Company, role_id: str) -> Role:
    role = db.get(Role, role_id)
    if not role or role.company_id != co.id:
        raise ApiError(404, "not found")
    return role


def own(db, co: Company, candidate_id: str) -> Candidate:
    row = db.get(Candidate, candidate_id, with_for_update=True)
    if not row or row.company_id != co.id:
        raise ApiError(404, "not found")
    return row


class NewTemplate(Body):
    fromRole: str = ""
    name: str = ""


def template_of(db, co: Company, template_id: str) -> RoleTemplate:
    row = db.get(RoleTemplate, template_id)
    if not row or row.company_id != co.id:
        raise ApiError(404, "not found")
    return row


@router.get("/api/role-templates", tags=["Roles"])
def templates(co: Company = Depends(signed_in), db=Depends(database)):
    rows = db.scalars(select(RoleTemplate).where(RoleTemplate.company_id == co.id).order_by(RoleTemplate.ts))
    return [{k: r.data.get(k) for k in ("id", "name", "title", "createdAt")} for r in rows]


@router.post("/api/role-templates", status_code=201, tags=["Roles"])
def save_template(body: NewTemplate, co: Company = Depends(signed_in), db=Depends(database)):
    role = db.get(Role, body.fromRole)
    if not role or role.company_id != co.id:
        raise ApiError(404, "role not found")
    template_id, ts = new_id("t_"), now()
    data = {"id": template_id, "companyId": co.id, "name": (body.name or role.title)[:120], "title": role.title,
            "form": {k: str(role.form.get(k) or "") for k in FORM_KEYS}, "createdAt": ts}
    db.add(RoleTemplate(id=template_id, company_id=co.id, ts=ts, data=data))
    db.commit()
    return data


@router.get("/api/role-templates/{template_id}", tags=["Roles"])
def one_template(template_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    return template_of(db, co, template_id).data


@router.delete("/api/role-templates/{template_id}", tags=["Roles"])
def delete_template(template_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    db.delete(template_of(db, co, template_id))
    db.commit()
    return {"ok": True}


@router.get("/api/roles/{role_id}/check", tags=["Roles"])
def check(role_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    return jd_check(own_role(db, co, role_id).form)


class Suggest(Body):
    title: str = ""
    form: dict = {}


@router.post("/api/intro/suggest", tags=["Roles"])
def suggest(body: Suggest, co: Company = Depends(signed_in)):
    form = {k: str(v or "")[:4000] for k, v in body.form.items() if k in FORM_KEYS}
    return {"introDetails": suggest_intro_details({**form, "title": body.title[:120]}), "introTemplate": DEFAULT_INTRO}


@router.get("/api/candidates/{candidate_id}/resume-text", tags=["Applicants"])
def resume_text(candidate_id: str, co: Company = Depends(signed_in), db=Depends(database)):
    row = own(db, co, candidate_id)
    saved = db.get(Resume, row.id)
    if not row.data.get("resumeText") and saved and saved.kind == "docx":
        change(row, resumeText=resumes.docx_text(saved.data))
        db.commit()
    return {"text": row.data.get("resumeText") or "", "kind": (row.data.get("resume") or {}).get("kind", "")}


class ResumeText(Body):
    text: str = ""


@router.post("/api/candidates/{candidate_id}/resume-text", tags=["Applicants"])
def index_resume(candidate_id: str, body: ResumeText, co: Company = Depends(signed_in), db=Depends(database)):
    """PDF text is read in the recruiter's browser and kept for search."""
    row = own(db, co, candidate_id)
    if (row.data.get("resume") or {}).get("kind") != "pdf":
        raise ApiError(400, "only PDF text is sent from the browser")
    text = re.sub(r"\n{3,}", "\n\n", re.sub(r"[ \t]+", " ", body.text)).strip()[:60000]
    change(row, resumeText=text)
    db.commit()
    return {"ok": True, "chars": len(text)}


class Keywords(Body):
    add: list | str | None = None
    remove: list | str | None = None


def words(value) -> list[str]:
    items = value if isinstance(value, list) else [value]
    return [re.sub(r"\s+", " ", str(v or "")).strip()[:60] for v in items]


@router.post("/api/candidates/{candidate_id}/keywords", tags=["Applicants"])
def keywords(candidate_id: str, body: Keywords, co: Company = Depends(signed_in), db=Depends(database)):
    row = own(db, co, candidate_id)
    kept = list(row.data.get("keywords") or [])
    for word in words(body.add):
        if len(word) >= 2 and len(kept) < 100 and word.lower() not in (k.lower() for k in kept):
            kept.append(word)
    gone = {w.lower() for w in words(body.remove)}
    kept = [k for k in kept if k.lower() not in gone]
    change(row, keywords=kept)
    db.commit()
    return {"keywords": kept}


@router.get("/api/briefs/pending", tags=["Applicants"])
def pending_briefs(co: Company = Depends(signed_in), db=Depends(database)):
    roles = {r.id: r for r in db.scalars(select(Role).where(Role.company_id == co.id))}
    out = []
    for row in db.scalars(select(Candidate).where(Candidate.company_id == co.id)):
        c, role = row.data, roles.get(row.role_id)
        if not role or not (c.get("talk") or {}).get("submittedAt") or c.get("brief"):
            continue
        form = role.form
        out.append({**{k: c.get(k) for k in ("id", "name", "score", "reasons", "location", "years", "notice", "title", "headline")},
                    "role": role.title, "company": public_name(form, co),
                    "roleNeeds": {"mustHave": form.get("mustHave"), "hardRequirements": form.get("hardRequirements", ""), "niceToHave": form.get("niceToHave"),
                                  "minYears": form.get("minYears"), "description": str(form.get("description") or "")[:3000]},
                    "talk": c["talk"]["answers"], "resumeText": str(c.get("resumeText") or c.get("text") or "")[:12000], "resumeUrl": c.get("resumeUrl", ""),
                    "keywords": c.get("keywords") or [], "notes": [n["text"] for n in c.get("notes", [])][-5:], "link": f"{BASE_URL}/#role={role.id}"})
    return out[:25]


class Brief(Body):
    text: str = ""
    by: str = ""
    verdict: str = ""
    verdictNote: str = ""
    resend: bool = False


@router.post("/api/candidates/{candidate_id}/brief", tags=["Applicants"])
def write_brief(candidate_id: str, body: Brief, co: Company = Depends(signed_in), db=Depends(database)):
    row = own(db, co, candidate_id)
    text = body.text.strip()[:3500]
    if len(text) < 80:
        raise ApiError(400, "brief too short")
    first = not row.data.get("brief")
    fields = {"brief": {"text": text, "at": now(), "by": (body.by or "agent")[:40]}}
    if body.verdict in ("fit", "maybe", "not-fit") and not row.data.get("verdict"):
        fields.update(verdict=body.verdict, verdictNote=body.verdictNote[:300])
    change(row, "Candidate brief written" + (f" by {body.by[:40]}" if body.by else ""), **fields)
    if first or body.resend:
        alert_desk(db, text)
    db.commit()
    return {"ok": True, "brief": fields["brief"]}
