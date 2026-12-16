"""The duplicate finder: the same person applying again, with the same email or phone (FEAT-035)."""
import re

from sqlalchemy import select

from .db import Candidate, Company, Role


def email_key(value) -> str:
    """The mailbox: lower case, no +tag, and no dots or googlemail.com for Gmail."""
    local, _, domain = str(value or "").strip().lower().partition("@")
    if not (local and domain):
        return ""
    local = local.split("+")[0]
    if domain in ("gmail.com", "googlemail.com"):
        local, domain = local.replace(".", ""), "gmail.com"
    return f"{local}@{domain}"


def phone_key(value) -> str:
    digits = re.sub(r"\D", "", str(value or ""))
    return digits[-10:] if len(digits) >= 10 else ""


def of_role(db, co: Company, role_id: str) -> dict:
    """{candidate id: the other applications of the same person}, for the candidates of one role."""
    roles = {r.id: r for r in db.scalars(select(Role).where(Role.company_id == co.id))}
    people = [c for c in db.scalars(select(Candidate).where(Candidate.company_id == co.id)) if c.role_id in roles]
    by_email, by_phone = {}, {}
    for c in people:
        for table, key in ((by_email, email_key(c.data.get("email"))), (by_phone, phone_key(c.data.get("phone")))):
            if key:
                table.setdefault(key, []).append(c)
    found = {}
    for c in (p for p in people if p.role_id == role_id):
        matches = {}
        for kind, table, key in (("email", by_email, email_key(c.data.get("email"))), ("phone", by_phone, phone_key(c.data.get("phone")))):
            for other in table.get(key, []) if key else []:
                if other.id != c.id:
                    matches.setdefault(other.id, {"other": other, "by": []})["by"].append(kind)
        if matches:
            found[c.id] = [{"id": m["other"].id, "name": m["other"].data.get("name", ""), "roleId": m["other"].role_id, "role": roles[m["other"].role_id].title,
                            "stage": next((s["name"] for s in roles[m["other"].role_id].journey if s["id"] == m["other"].data.get("stageId")), ""),
                            "verdict": m["other"].data.get("verdict", ""), "by": m["by"], "appliedAt": m["other"].data.get("createdAt", "")}
                           for m in sorted(matches.values(), key=lambda m: m["other"].data.get("createdAt", ""), reverse=True)[:10]]
    return found
