"""Stages, the messages they send, assignments and the intro. Carried over from server.js."""
import re

from .company import settings_of
from .core import DEFAULT_INTRO, new_id, now, split_list
from .db import Company, Hire, Message, Role
from .deps import BASE_URL, plan_of, public_name
from .messaging import deliver
from .scoring import score_candidate


def change(row, event: str | None = None, actor: str = "", **fields) -> None:
    """JSON columns are only saved when a new value is assigned."""
    data = dict(row.data)
    data.update(fields)
    if event:
        data["history"] = [*data.get("history", []), {"ts": now(), "event": event, **({"by": actor} if actor else {})}]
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


def send_message(db, co: Company, row, channel: str, to: str, subject: str, body: str, values: list[str] | None = None, template: str = "") -> str:
    """Sends when a provider is connected; otherwise the message waits in the outbox for the recruiter."""
    if channel == "whatsapp" and not plan_of(co)["whatsapp"]:
        status, note = "skipped", "WhatsApp needs a paid plan"
    else:
        status, note = deliver(co.id, settings_of(db, co.id), channel, to, subject, body, values, template)
        if channel == "whatsapp" and note.startswith("template "):
            body = f"[{note}] " + " | ".join(values or [])  # record what was really sent
    record_message(db, co, row, channel, to, subject, body, status, note)
    change(row, f"{channel} {status}")
    return status


def talk_invite(role: Role, c: dict, co: Company) -> dict:
    """Invitation to the hiring-team conversation, by score. Never reveals scoring keywords."""
    first, company, link = first_name(c), public_name(role.form, co), f"{BASE_URL}/c/{c.get('token', '')}"
    at = f" at {company}" if company else ""
    sign = "\n\nThanks,\nRavi\nWhhoohh Hiring"
    if (c.get("score") or 0) >= 40:
        return {"subject": f"{role.title}: your next step", "body": (
            f"Hi {first},\n\nThanks for applying for the {role.title} role{at}. We've read your application and would like to know you beyond your resume.\n\n"
            "Please take about 10 minutes to answer a few questions on your application page: the work you're proudest of, a time you pushed harder than expected, "
            "a time you led, a time you put the team first, and what you'd achieve in your first 90 days. Real examples help most.\n\n"
            f"{link}\n\nOn the same page you can ask us anything about the role and read answers to other applicants' questions. If you prefer, just reply to this email.{sign}")}
    years = str(role.form.get("minYears") or "").strip()
    need = f"{years}+ years of hands-on experience in this kind of role" if years.isdigit() and int(years) else "more hands-on experience in this kind of role than your application shows"
    return {"subject": f"Your application for {role.title}", "body": (
        f"Hi {first},\n\nThank you for applying for the {role.title} role{at}. We read every application ourselves.\n\n"
        f"To be honest with you: this role needs {need}, so we can't move your application forward for it right now. We'd still like to know you. "
        "On your application page you can tell us about your best work, from a job, college, an internship or your own projects, and what you're aiming for. "
        "It takes about 10 minutes, we read every answer, and we'll reach out when a role that fits you opens up.\n\n"
        f"{link}\n\nYou can also ask us anything there, or just reply to this email.{sign}")}


def draft_outreach(role: Role, c: dict, co: Company) -> str:
    """A first note to a sourced profile, using only facts present in the profile."""
    first = (c.get("name") or "").split(" ")[0] or "there"
    hit = score_candidate(role.form, c)["matched"][:3]
    why = f"Your background in {', '.join(hit)} stood out." if hit else "Your profile caught my eye."
    form = role.form
    if form.get("publicName"):
        on = form["publicName"]
    elif form.get("onBehalfOf") and form["onBehalfOf"].lower() != co.name.lower():
        on = f"{co.name}, for {form['onBehalfOf']}"
    else:
        on = co.name
    places = split_list(form.get("locations"))
    return (f"Hi {first}, I'm hiring a {role.title} at {on}{f' ({places[0]})' if places else ''}. {why} "
            "Would you be open to a quick chat? If not interested, just say so and I won't follow up.")[:600]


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
    change(row, f"Moved to {stage['name']}", by, stageId=stage_id)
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
                send_message(db, co, row, channel, to, f"{role.title} at {company}: {stage['name']}", body, [first_name(c), role.title, values["link"]])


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
