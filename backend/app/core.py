"""Rules carried over from server.js: passwords, plans, the default journey and intro message."""
import hashlib
import hmac
import re
import secrets
import time
from datetime import datetime, timezone

PLANS = {
    "free": {"name": "Free", "price": 0, "perHire": 0, "roles": 1, "candidates": 50, "copilot": False, "whatsapp": False, "blurb": "1 open role, 50 candidates, apply page listed on Google Jobs, assignments, email messages."},
    "perhire": {"name": "Pay per hire", "price": 0, "perHire": 4999, "roles": 10, "candidates": 500, "copilot": True, "whatsapp": True, "blurb": "No monthly fee. Rs 4,999 only when a hire joins. Everything in Growth."},
    "growth": {"name": "Growth", "price": 2999, "perHire": 0, "roles": 5, "candidates": 500, "copilot": True, "whatsapp": True, "blurb": "5 open roles, 500 candidates, sourcing copilot with portal outreach queue, WhatsApp, API."},
    "agency": {"name": "Agency", "price": 9999, "perHire": 0, "roles": 25, "candidates": 5000, "copilot": True, "whatsapp": True, "blurb": "25 roles, 5,000 candidates, for staffing firms and partners hiring on behalf of many clients."},
}

FORM_KEYS = [
    "description", "mustHave", "niceToHave", "minYears", "locations", "workMode", "salary", "headcount",
    "assignmentQuestions", "assignmentKeywords", "assignmentDueDays", "hiringManager", "onBehalfOf",
    "preferredCompanies", "excludeTerms", "hardRequirements", "knowledgeMin", "maxYears", "screeningQuestion",
    "screeningRubric", "scoreWeights", "publicName", "introDetails", "introTemplate", "officeLocation",
]


def _stage(sid, name, kind, channels=None, template="", **extra):
    stage = {"id": sid, "name": name, "type": kind, **extra}
    if channels:
        stage["message"] = {"channels": channels, "template": template}
    return stage


BOTH = ["email", "whatsapp"]
DEFAULT_JOURNEY = [
    _stage("applied", "Applied", "start", BOTH, "Hi {{name}}, thanks for your interest in {{role}} at {{company}}. We will review your profile and get back to you shortly."),
    _stage("screen", "Shortlisted", "stage", BOTH, "Hi {{name}}, your profile for {{role}} at {{company}} looks like a strong match. A recruiter will contact you soon.", autoAdvanceMin=70),
    _stage("assignment", "Assignment", "assignment", BOTH, "Hi {{name}}, the next step for {{role}} at {{company}} is a short assignment. Please complete it here: {{link}}"),
    _stage("interview", "Interview", "stage", BOTH, "Hi {{name}}, we would like to interview you for {{role}} at {{company}}. We will share timings shortly."),
    _stage("offer", "Offer", "stage", ["email"], "Hi {{name}}, we are pleased to move ahead with an offer for {{role}} at {{company}}. Details to follow."),
    _stage("hired", "Hired", "end"),
    _stage("rejected", "Not moving forward", "end", ["email"], "Hi {{name}}, thank you for your time. We will not be moving ahead with {{role}} at {{company}} this time."),
]

DEFAULT_INTRO = """Hi {{firstName}},

Thanks for applying for the {{role}} role. We've reviewed your profile and would like to move you to the next step.

{{about}}

Please reply to this message with:
{{details}}

Once we have your answers, we'll {{nextStep}}.

Thanks,
{{sender}}"""

CERT_RX = re.compile(r"\b(nism|cfa|frm|cfp|cwm|cpa|acca|series[\s-]*[ivx\d]+|licen[cs]e|certif\w*)\b", re.I)


def split_list(value) -> list[str]:
    return [x.strip() for x in re.split(r"[,\n]", str(value or "")) if x.strip()]


def suggest_intro_details(form: dict) -> str:
    pool = split_list(form.get("mustHave")) + split_list(form.get("niceToHave"))
    certs = list(dict.fromkeys(re.sub(r"\s*certifi(ed|cation)\s*$", "", s, flags=re.I).strip() for s in pool if CERT_RX.search(s)))[:2]
    upper = lambda s: re.sub(r"\b(nism|cfa|frm|cfp|cwm|cpa|acca|sebi|amfi|irdai)\b", lambda m: m.group().upper(), s, flags=re.I)
    lines = [f"Your {upper(c)} certificate number and its expiry date" for c in certs]
    independent = re.search(r"freelanc|contract|independent", form.get("excludeTerms") or "", re.I)
    lines.append("Your current employer and role" + (", and whether you're a full-time employee or work independently" if independent else ""))
    lines += ["Your notice period", "Your current and expected CTC"]
    places = split_list(form.get("locations"))
    if places and re.search(r"on-?site|office", form.get("workMode") or "", re.I):
        lines.append(f"Confirmation that you can work from the office in {places[0]}")
    lines.append("Two time slots this week for a 20-minute call")
    return "\n".join(lines)


def clean(value):
    """Drop what a database cannot store: NUL characters (common in PDF text) and broken halves of emoji."""
    if isinstance(value, str):
        return value.replace("\x00", "").encode("utf-8", "ignore").decode("utf-8")
    if isinstance(value, dict):
        return {clean(k): clean(v) for k, v in value.items()}
    if isinstance(value, list):
        return [clean(v) for v in value]
    return value


def new_id(prefix: str) -> str:
    return prefix + secrets.token_hex(6)


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def now_ms() -> int:
    return int(time.time() * 1000)


def slugify(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:40] + "-" + secrets.token_hex(2)


def hash_password(password: str, salt: str | None = None) -> tuple[str, str]:
    """Same scrypt settings as Node's scryptSync, so existing accounts keep their passwords."""
    salt = salt or secrets.token_hex(16)
    digest = hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1, dklen=64)
    return salt, digest.hex()


def check_password(password: str, salt: str, expected: str) -> bool:
    return hmac.compare_digest(hash_password(password, salt)[1], expected)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Throttle:
    """Eight failed tries in fifteen minutes locks that key out."""

    def __init__(self):
        self.tries: dict[str, list[float]] = {}

    def blocked(self, key: str) -> bool:
        recent = [t for t in self.tries.get(key, []) if time.time() - t < 900]
        self.tries[key] = recent
        return len(recent) >= 8

    def fail(self, key: str) -> None:
        self.tries.setdefault(key, []).append(time.time())
