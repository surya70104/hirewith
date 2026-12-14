"""Stages, the messages they send, assignments and the intro. Carried over from server.js."""
import re

from .core import DEFAULT_INTRO, new_id, now, split_list
from .db import Company, Hire, Message, Role
from .deps import BASE_URL, plan_of, public_name


def change(row, event: str | None = None, **fields) -> None:
    """JSON columns are only saved when a new value is assigned."""
    data = dict(row.data)
    data.update(fields)
    if event:
        data["history"] = [*data.get("history", []), {"ts": now(), "event": event}]
    row.data = data


def fill(template: str, values: dict) -> str:
    return re.sub(r"\{\{(\w+)\}\}", lambda m: str(values.get(m.group(1), "")), template or "")


def wa_number(phone) -> str:
    """Full international number without '+'; ten-digit Indian numbers get 91."""
    d = re.sub(r"\D", "", str(phone or "")).lstrip("0")
    if len(d) == 10:
        d = "91" + d
    return d if len(d) >= 11 else ""


def first_name(c: dict) -> str:
    if c.get("firstName"):
        return c["firstName"]
    words = [w for w in str(c.get("name") or "").split() if len(w.replace(".", "")) > 1]  # skip initials
    name = words[0] if words else "there"
    return name[:1].upper() + name[1:].lower()


def record_message(db, co: Company, row, channel: str, to: str, subject: str, body: str, status: str, note: str) -> None:
    message_id, ts = new_id("m_"), now()
    db.add(Message(id=message_id, company_id=co.id, candidate_id=row.id, ts=ts, data={
        "id": message_id, "companyId": co.id, "candidateId": row.id, "channel": channel, "to": to,
        "subject": subject, "body": body, "ts": ts, "status": status, "note": note}))


def send_message(db, co: Company, row, channel: str, to: str, subject: str, body: str) -> None:
    """No provider is connected yet (stage 5): the message is kept in the outbox for the recruiter to send."""
    if channel == "whatsapp" and not plan_of(co)["whatsapp"]:
        status, note = "skipped", "WhatsApp needs a paid plan"
    else:
        status, note = "dry-run", "No provider configured: stored in outbox only"
    record_message(db, co, row, channel, to, subject, body, status, note)
    change(row, f"{channel} {status}")


def build_assignment(role: Role) -> list[dict]:
    form = role.form
    given = [q.strip() for q in re.split(r"\r?\n", str(form.get("assignmentQuestions") or "")) if q.strip()]
    skills = ", ".join(split_list(form.get("mustHave"))[:3]) or "your core skills"
    questions = given or [f"Describe a recent project where you used {skills}. What was your role and the outcome?",
                          f"How would you approach the first 30 days as {role.title}?"]
    return [{"id": f"q{i + 1}", "q": q} for i, q in enumerate(questions)]


def move(db, co: Company, role: Role, row, stage_id: str, by: str = "") -> None:
    stage = next((s for s in role.journey if s["id"] == stage_id), None)
    if not stage:
        raise ValueError("unknown stage")
    change(row, f"Moved to {stage['name']}" + (f" ({by})" if by else ""), stageId=stage_id)
    if re.fullmatch(r"joined|hired", stage["name"], re.I) and not row.data.get("hireLogged"):
        change(row, hireLogged=True)
        if not db.get(Hire, row.id):
            db.add(Hire(candidate_id=row.id, company_id=co.id, role_id=role.id, name=str(row.data.get("name", ""))[:120], ts=now()))
    if stage.get("type") == "assignment" and not row.data.get("assignment"):
        days = str(role.form.get("assignmentDueDays") or "").strip()
        due = int(days) if days.isdigit() and int(days) else 5
        change(row, assignment={"questions": build_assignment(role), "answers": None, "sentAt": now(), "dueDays": due})
    message = stage.get("message")
    c = row.data
    if message and c.get("consent") is not False and c.get("outreachOk"):
        company = public_name(role.form, co)
        values = {"name": (c.get("name") or "").split(" ")[0] or "there", "role": role.title, "company": company,
                  "link": f"{BASE_URL}/c/{c.get('token', '')}", "stage": stage["name"]}
        body = fill(message.get("template", ""), values)
        for channel in message.get("channels", []):
            to = c.get("email") if channel == "email" else c.get("phone")
            if to:
                send_message(db, co, row, channel, to, f"{role.title} at {company}: {stage['name']}", body)


def intro_message(role: Role, c: dict, co: Company) -> str:
    """The first personal message to an applicant: what the role needs from them, ready to send."""
    form = role.form
    company = public_name(form, co)
    places = split_list(form.get("locations"))
    mode = form.get("workMode") or ""
    if re.search("remote", mode, re.I):
        how = ", remote"
    elif re.search("hybrid", mode, re.I):
        how = " (hybrid)"
    else:
        how = ", working from the office" if re.search(r"on-?site|office", mode, re.I) else ""
    who = company[:1].lower() + company[1:] if re.match(r"(a|an)\s", company, re.I) else company
    about = f"The role is with {who}. It's a full-time job{' in ' + places[0] if places else ''}{how}."
    if not (c.get("resume") or c.get("resumeUrl")) and c.get("token"):
        about += (f"\n\nFirst, please read the full job description here: {BASE_URL}/apply/{role.slug}\n"
                  f"Then upload your resume on your own page (takes a minute), so we can review you properly: {BASE_URL}/c/{c['token']}")
    lines = [re.sub(r"^\s*(\d+[.)]|[-*•])\s*", "", s).strip() for s in str(form.get("introDetails") or "").split("\n")]
    details = "\n".join(f"{i + 1}. {s}" for i, s in enumerate(x for x in lines if x))
    has_task = any(s.get("type") == "assignment" for s in role.journey)
    if form.get("publicName"):
        sender = "The hiring team"
    else:
        sender = co.name if re.search(r"hiring|talent|recruit", co.name, re.I) else f"{co.name} Hiring"
    text = fill(form.get("introTemplate") or DEFAULT_INTRO, {
        "firstName": first_name(c), "name": first_name(c), "role": role.title, "company": company,
        "location": places[0] if places else "", "about": about, "details": details,
        "nextStep": "share a short case task and confirm the call" if has_task else "confirm the call", "sender": sender})
    return re.sub(r"\n{3,}", "\n\n", text).strip()[:3000]


def talk_questions(role: Role, co: Company) -> list[dict]:
    company = public_name(role.form, co) or "the company"
    article = "an" if role.title[:1].lower() in "aeiou" else "a"
    required = [
        "What is the piece of work you are proudest of, at a job, an internship or in college? What exactly did you do yourself, and what changed because of it?",
        "Tell us about a time you pushed harder than anyone expected: a tough deadline, long hours, or learning something new fast. What kept you going?",
        "Tell us about a time you led, with or without a title. What did you decide, and how did the people around you respond?",
        "Describe a time you put the team's result ahead of your own credit, or stepped in when something went wrong for a teammate. What did you do, and what was the outcome?",
        f"If you join {company} as {article} {role.title}, what would you want to have achieved in your first 90 days, and why are you the right person to do it?",
    ]
    return [{"q": q, "required": True} for q in required] + [{"q": "Anything else you want us to know that a resume cannot show?", "required": False}]
