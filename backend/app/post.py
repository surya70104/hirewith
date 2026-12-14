"""The job post and the pre-publish check (FEAT-024). Ported from server.js; tests/test_post.py compares them.

A post carries every detail an applicant may see and ends with the apply link. Never the salary, the office address,
the hiring manager or the scoring rules (ADR-0008, ADR-0015). A hidden employer also leaves the skills out.
"""
import re
from urllib.parse import quote

from .core import split_list
from .jdreader import PAY_RX
from .scoring import hard_requirements, knowledge_questions, number, rubric_lines, shown


def _cap(text: str) -> str:
    return text[:1].upper() + text[1:]


def _tag(text: str) -> str:
    return "#" + re.sub(r"[^A-Za-z0-9]", "", text)


def _no_pay(line: str) -> str:
    return " ".join(s for s in re.split(r"(?<=[.!?])\s+", line) if not PAY_RX.search(s))


def _list(head: str, items: list[str]) -> str:
    return f"\n{head}\n" + "\n".join("• " + i for i in items) if items else ""


def _join(lines: list[str]) -> str:
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def _about(body: str) -> str:
    """Headings in capitals, and the lines under a list heading as bullets."""
    bullets = False
    out = []
    for raw in body.split("\n"):
        line = _no_pay(re.sub(r"^\s*[-*]\s+", "• ", raw)).strip()
        heading = re.fullmatch(r"([A-Za-z][A-Za-z ,&'’-]{2,45}):", line)
        if heading:
            name = heading.group(1)
            bullets = bool(re.search(r"responsibilit|dut(y|ies)|what you|benefit|offer|requirement", name, re.I))
            generic = re.fullmatch(r"(role overview|overview|job summary|about the role|role description|job description|position overview)", name, re.I)
            out.append("" if generic else name.upper())
        else:
            out.append("• " + line if line and bullets and not line.startswith("•") else line)
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip()


def share_kit(title: str, form: dict, journey: list, company_name: str, url: str) -> dict:
    """company_name is the public name: the role's publicName when the employer is hidden."""
    places_list = split_list(form.get("locations"))
    loc = places_list[0] if places_list else ""
    must, nice = split_list(form.get("mustHave")), split_list(form.get("niceToHave"))
    low, high = number(form.get("minYears")), number(form.get("maxYears"))
    years = f"{shown(low)} to {shown(high)} years" if high else f"{shown(low)}+ years" if low else ""
    places = ", ".join(places_list)
    hidden = bool(form.get("publicName"))
    company = _cap(company_name) if hidden else company_name
    openings_number = number(form.get("headcount"))
    openings = shown(openings_number) if openings_number else ""
    description = str(form.get("description") or "")
    parts = re.split(r"\n+what you need:", description, flags=re.I)
    body, needs = parts[0], parts[1] if len(parts) > 1 else ""
    about = _about(body)
    known = {m.lower() for m in must}
    quals = []
    for raw in needs.split("\n"):
        line = _no_pay(re.sub(r"^\s*[-*•]\s*", "", raw).strip())
        if line and line.lower() not in known and not all(p.lower() in known for p in split_list(line)):
            quals.append(line)
    stages = [("Application" if s.get("name") == "Applied" else s.get("name")) for s in journey]
    stages = [n for n in stages if n and not re.search(r"hired|not moving|reject", n, re.I)]
    questions = len([q for q in str(form.get("screeningQuestion") or "").split("\n") if q.strip()])
    head = [
        f"We're hiring: {title}{' | ' + loc if loc else ''}",
        "Immediate joiners (0-day notice) only." if re.search("immediate", description, re.I) else "",
        "",
        f"{company} is hiring for the position of {title}{' in ' + places if places else ''}"
        f"{f', with {openings} openings' if openings_number > 1 else ''}. If your experience matches what is described below, we would be glad to hear from you.",
        "",
        "ROLE AT A GLANCE",
        f"• Company: {company}",
        f"• Position: {title}",
        f"• Openings: {openings}" if openings else "",
        f"• Experience: {years}" if years else "",
        f"• Location: {places}" if places else "",
        f"• Work mode: {_cap(form['workMode'])}" if form.get("workMode") else "",
    ]
    tags = ["#Hiring", "#JobOpening", loc and _tag(loc), _tag(re.sub(r"\(.*?\)", "", title)), *([] if hidden else [_tag(m) for m in must[:3]])]
    tail = [
        "" if hidden else _list("QUALIFICATIONS", quals),
        "" if hidden else _list("MUST-HAVE SKILLS", must),
        "" if hidden else _list("GOOD TO HAVE", nice),
        _list("MANDATORY REQUIREMENTS", [" or ".join(alts) for alts in hard_requirements(form)]),
        "\nOUR HIRING PROCESS\n" + "\n".join(f"{i + 1}. {s}" for i, s in enumerate(stages)) if len(stages) > 1 else "",
        "\nHOW TO APPLY",
        "• Open the link at the end of this post",
        "• Fill in your details and attach your resume",
        f"• Answer {questions} short question{'s' if questions > 1 else ''} about the role" if questions else "",
        "",
        "Know someone who would be a good fit? Please share this post.",
        "",
        " ".join(dict.fromkeys(t for t in tags if t and len(t) > 1)),
        "",
        f"Apply here: {url}",
    ]
    # LinkedIn stops at 3000 characters, so a long description is the part that gets shortened
    room = 2850 - len(_join(head + tail))
    cut = about if len(about) <= room else re.sub(r"\s+\S*$", "", about[:max(0, room)]) + "…"
    text = _join(head + (["\nABOUT THE ROLE\n" + cut] if cut and room > 100 else [""]) + tail)
    # WhatsApp stays a short message that is easy to forward
    short = "\n".join(x for x in [
        f"We're hiring: {title}{' (' + loc + ')' if loc else ''}", years and f"Experience: {years}", openings and f"Openings: {openings}",
        "" if hidden or not must else f"Must have: {', '.join(must)}", f"Apply in 2 minutes: {url}"] if x)
    return {"text": text, "url": url, "whatsapp": "https://wa.me/?text=" + quote(short, safe="-_.!~*'()")}


SOURCES = ["linkedin", "naukri", "indeed", "iimjobs", "instahyre", "cutshort", "whatsapp", "referral", "campus"]


def extras(form: dict, url: str, base: str) -> dict:
    """One apply link per source, so every application shows where it came from, and where to post for free."""
    places = split_list(form.get("locations"))
    loc = places[0] if places else ""
    colleges = ("College placement cells (IIIT-H, NIT Warangal, BITS Hyderabad, JNTU, Osmania): email the text above" if re.search("hyderabad", loc, re.I)
                else f"College placement cells near {loc or 'the role'}: email the text above")
    channels = [("Google Jobs", f"{base}/sitemap.xml"),
                (f'LinkedIn (free job post + page post). Set "Receive applicants" to this external URL so they land here: {url}?src=linkedin. If you use Easy Apply instead, paste the applicant export in Import > LinkedIn applicants.', "https://www.linkedin.com/talent/post-a-job"),
                ("Indeed (employer, free listing)", "https://employers.indeed.com/"), ("Naukri (free posting, limited)", "https://www.naukri.com/"),
                ("Internshala (free postings, strong for 2023-26 graduates)", "https://internshala.com/"), ("Apna (free for employers, entry level)", "https://apna.co/"),
                ("Cutshort (free base tier, tech roles)", "https://cutshort.io/"), ("Freshersworld (freshers)", "https://www.freshersworld.com/"), (colleges, "")]
    out = [{"name": n, "link": link} for n, link in channels]
    out[0] = {"name": "Google Jobs", "how": "Automatic: this role's page carries JobPosting markup. Submit the sitemap once in Google Search Console.", "link": out[0]["link"]}
    return {"links": {s: f"{url}?src={s}" for s in SOURCES}, "channels": out}


def jd_check(form: dict) -> dict:
    """The standard every job description is held to before it is promoted on job portals."""
    description = str(form.get("description") or "")
    graded = sum(1 for line in rubric_lines(form) if any(g.strip() for g in line.split(";")))
    items = [
        ("length", "Job description of at least 400 characters", len(description.strip()) >= 400),
        ("who", 'Says who should apply (a "What you need" or "Who should apply" section)', bool(re.search(r"who should apply|what you need|what you must have|must have|you should have|requirements", description, re.I))),
        ("salary", "Salary band shown (optional; it usually brings more applicants)", bool(re.search(r"[0-9]", str(form.get("salary") or "")))),
        ("location", "Location", bool(str(form.get("locations") or "").strip())),
        ("mode", "Work mode (on-site, hybrid or remote)", bool(str(form.get("workMode") or "").strip())),
        ("must", "Must-have skills", bool(split_list(form.get("mustHave")))),
        ("questions", "At least 3 knowledge questions on the apply page", len(knowledge_questions(form)) >= 3),
        ("rubric", "Answer rubric for at least 2 of the knowledge questions", graded >= 2),
    ]
    items = [{"key": key, "label": label, "ok": ok, **({"optional": True} if key == "salary" else {})} for key, label, ok in items]
    required = [i["ok"] for i in items if not i.get("optional")]  # optional items are advice, not a blocker
    return {"ok": all(required), "passed": sum(required), "total": len(required), "items": items}
