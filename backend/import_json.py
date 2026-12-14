"""Copy accounts, invites, roles and candidates from the current app's data/db.json into the new database.

    python import_json.py ../data/db.json

Rows already there are left alone, so it is safe to run again. Resume files are read from the resumes folder beside db.json.
"""
import json
import sys
from pathlib import Path

from app.company import save_settings
from app.core import clean, new_id, now
from app.db import AccessRequest, Activity, Alert, InviteInfo, PlanLog, RoleTemplate, CompanySettings, RoleSourcing, Task, Candidate, Company, Hire, Invite, Message, Question, Resume, Role, Session


def main(path: str) -> None:
    with open(path, encoding="utf-8") as handle:
        old = clean(json.load(handle))
    added = {"companies": 0, "invites": 0, "roles": 0, "candidates": 0, "resumes": 0, "messages": 0, "questions": 0, "hires": 0, "activity": 0, "settings": 0, "tasks": 0, "sourcing": 0, "requests": 0, "plan changes": 0, "alerts": 0, "templates": 0}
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
        for m in old.get("messages", []):
            if db.get(Candidate, m.get("candidateId")) and not db.get(Message, m["id"]):
                db.add(Message(id=m["id"], company_id=m["companyId"], candidate_id=m["candidateId"], ts=m.get("ts") or now(), data=m))
                added["messages"] += 1
        for q in old.get("questions", []):
            if db.get(Candidate, q.get("candidateId")) and not db.get(Question, q["id"]):
                db.add(Question(id=q["id"], company_id=q["companyId"], role_id=q["roleId"], candidate_id=q["candidateId"], ts=q.get("ts") or now(), data=q))
                added["questions"] += 1
        for h in old.get("hires", []):
            if h.get("candidateId") and db.get(Company, h.get("companyId")) and not db.get(Hire, h["candidateId"]):
                db.add(Hire(candidate_id=h["candidateId"], company_id=h["companyId"], role_id=h.get("roleId") or "",
                            name=str(h.get("name") or "")[:120], ts=h.get("ts") or now()))
                added["hires"] += 1
        for a in old.get("activity", []):
            if a.get("roleId") and db.get(Role, a["roleId"]) and not db.get(Activity, a["id"]):
                db.add(Activity(id=a["id"], company_id=a["companyId"], role_id=a["roleId"], ts=a.get("ts") or now(), data=a))
                added["activity"] += 1
        for c in old.get("companies", []):
            if c.get("settings") and db.get(Company, c["id"]) and not db.get(CompanySettings, c["id"]):
                save_settings(db, c["id"], c["settings"])
                added["settings"] += 1
        for t in old.get("tasks", []):
            if db.get(Company, t.get("companyId")) and not db.get(Task, t["id"]):
                db.add(Task(id=t["id"], company_id=t["companyId"], ts=t.get("createdAt") or now(), data=t))
                added["tasks"] += 1
        for r in old.get("roles", []):
            if (r.get("sources") or r.get("agent")) and db.get(Role, r["id"]) and not db.get(RoleSourcing, r["id"]):
                db.add(RoleSourcing(role_id=r["id"], data={"sources": r.get("sources") or [], "agent": r.get("agent") or {"target": 20, "minScore": 65, "maxRounds": 5}}))
                added["sourcing"] += 1
        for i in old.get("invites", []):
            if db.get(Invite, i["code"]) and not db.get(InviteInfo, i["code"]):
                db.add(InviteInfo(code=i["code"], data={"note": i.get("note", ""), "createdAt": i.get("createdAt", "")}))
        for r in old.get("accessRequests", []):
            if not db.get(AccessRequest, r["id"]):
                db.add(AccessRequest(id=r["id"], ts=r.get("ts") or now(), data=r))
                added["requests"] += 1
        # these two have no ids in the old file, so they are copied only into an empty table
        for key, model, label in (("planLog", PlanLog, "plan changes"), ("alerts", Alert, "alerts")):
            if not db.query(model).first():
                for x in old.get(key, []):
                    db.add(model(id=new_id("x_"), ts=x.get("ts") or now(), data=x))
                    added[label] += 1
        for t in old.get("templates", []):
            if db.get(Company, t.get("companyId")) and not db.get(RoleTemplate, t["id"]):
                db.add(RoleTemplate(id=t["id"], company_id=t["companyId"], ts=t.get("createdAt") or now(), data=t))
                added["templates"] += 1
        db.commit()
    print("Added:", ", ".join(f"{n} {name}" for name, n in added.items()))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
