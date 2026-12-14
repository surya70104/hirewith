"""Copy accounts, invites, roles and candidates from the current app's data/db.json into the new database.

    python import_json.py ../data/db.json

Rows already there are left alone, so it is safe to run again. Resume files are read from the resumes folder beside db.json.
"""
import json
import sys
from pathlib import Path

from app.core import clean, now
from app.db import Candidate, Company, Invite, Resume, Role, Session


def main(path: str) -> None:
    with open(path, encoding="utf-8") as handle:
        old = clean(json.load(handle))
    added = {"companies": 0, "invites": 0, "roles": 0, "candidates": 0, "resumes": 0}
    with Session() as db:
        for c in old.get("companies", []):
            if not db.get(Company, c["id"]):
                db.add(Company(id=c["id"], name=c["name"], email=c["email"], salt=c["salt"], hash=c["hash"],
                               plan=c.get("plan") or "free", created_at=c.get("createdAt") or now()))
                added["companies"] += 1
        db.flush()
        for i in old.get("invites", []):
            if not db.get(Invite, i["code"]):
                db.add(Invite(code=i["code"], plan=i.get("plan") or "", expires=i.get("expires") or now(), used_by=i.get("usedBy") or ""))
                added["invites"] += 1
        for r in old.get("roles", []):
            if db.get(Company, r["companyId"]) and not db.get(Role, r["id"]):
                db.add(Role(id=r["id"], company_id=r["companyId"], slug=r["slug"], title=r["title"], status=r.get("status") or "open",
                            created_at=r.get("createdAt") or now(), form=r.get("form") or {}, journey=r.get("journey") or []))
                added["roles"] += 1
        db.flush()
        for c in old.get("candidates", []):
            if db.get(Role, c["roleId"]) and not db.get(Candidate, c["id"]):
                db.add(Candidate(id=c["id"], company_id=c["companyId"], role_id=c["roleId"], data=c))
                added["candidates"] += 1
        db.flush()
        for c in old.get("candidates", []):
            file = Path(path).parent / "resumes" / c["id"]
            meta = c.get("resume")
            if meta and file.is_file() and db.get(Candidate, c["id"]) and not db.get(Resume, c["id"]):
                db.add(Resume(candidate_id=c["id"], name=meta.get("name") or "resume", kind=meta.get("kind") or "pdf",
                              at=meta.get("at") or now(), data=file.read_bytes()))
                added["resumes"] += 1
        db.commit()
    print("Added:", ", ".join(f"{n} {name}" for name, n in added.items()))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
