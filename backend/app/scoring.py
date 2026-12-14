"""Scoring, carried over from scoreCandidate() in server.js. tests/test_scoring.py checks both give the same result.

Each role weighs seven parts out of 100 (form.scoreWeights): must-have skills, graded knowledge answers, preferred
employers, experience, nice-to-haves, location and resume. A part only counts when the role defines it. Deal-breakers
take 40 off, a missing hard requirement or failing the knowledge pass mark caps the score at 30, and the recruiter's
verdict applies last (ADR-0004, ADR-0005).
"""
import math
import re

from .core import split_list

ROMAN = {"i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7, "viii": 8, "ix": 9, "x": 10, "xi": 11, "xii": 12}
DEFAULT_WEIGHTS = {"must": 25, "knowledge": 30, "domain": 15, "experience": 10, "nice": 10, "location": 5, "resume": 5}


def norm(value) -> str:
    return str(value or "").lower()


def number(value) -> float:
    """Like JavaScript's +value || 0."""
    try:
        result = float(str(value or "").strip() or 0)
    except ValueError:
        return 0
    return result if math.isfinite(result) else 0


def shown(value: float) -> str:
    return str(int(value)) if value == int(value) else str(value)


def half_up(value: float) -> int:
    """JavaScript's Math.round (Python's round() rounds halves to even)."""
    return math.floor(value + 0.5)


def has_term(text: str, term: str) -> bool:
    return re.search(rf"(^|[^a-z0-9+#]){re.escape(norm(term))}($|[^a-z0-9+#])", text) is not None


def years_in(text: str) -> int:
    return max((int(n) for n in re.findall(r"([0-9]{1,2})\s*\+?\s*(?:years|yrs|yr)", text)), default=0)


def flat_term(value) -> str:
    """'NISM-Series-VIII', 'NISM Series 8' and 'nism viii' all read as 'nism 8'."""
    text = re.sub(r"\s+", " ", re.sub(r"[-_/]+", " ", norm(value)))
    text = re.sub(r"\bnism series ", "nism ", text, flags=re.A)
    return re.sub(r"\bnism (xii|xi|ix|x|viii|vii|vi|iv|v|iii|ii|i)\b", lambda m: f"nism {ROMAN[m.group(1)]}", text, flags=re.A)


def lines_of(value) -> list[str]:
    return re.split(r"\r?\n", str(value or ""))


def knowledge_questions(form: dict) -> list[str]:
    return [q.strip() for q in lines_of(form.get("screeningQuestion")) if q.strip()][:10]


def hard_requirements(form: dict) -> list[list[str]]:
    rows = ([alt.strip() for alt in line.split("|") if alt.strip()] for line in lines_of(form.get("hardRequirements")))
    return [row for row in rows if row]


def rubric_lines(form: dict) -> list[str]:
    return [line.strip() for line in lines_of(form.get("screeningRubric"))]


def grade_knowledge(form: dict, candidate: dict) -> dict:
    rubric = rubric_lines(form)
    answers = candidate.get("screening") if isinstance(candidate.get("screening"), list) else []
    graded = passed = 0
    for i, question in enumerate(knowledge_questions(form)):
        line = rubric[i] if i < len(rubric) else ""
        groups = [g for g in ([a.strip() for a in part.split("|") if a.strip()] for part in line.split(";")) if g]
        if not groups:
            continue
        graded += 1
        answer = next((a for a in answers if a.get("q") == question), answers[i] if i < len(answers) else None)
        text = flat_term(answer.get("a") if answer else "")
        hit = sum(any(has_term(text, flat_term(alt)) for alt in group) for group in groups)
        passed += bool(answer) and hit >= math.ceil(len(groups) / 2)
    return {"graded": graded, "passed": passed, "answered": bool(answers)}


def weights_of(form: dict) -> dict:
    weights = dict(DEFAULT_WEIGHTS)
    for part in re.split(r"[,;\n]", str(form.get("scoreWeights") or "")):
        m = re.match(r"^([a-z]+)\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)$", part.strip().lower())
        if m and m.group(1) in weights:
            weights[m.group(1)] = float(m.group(2))
    return weights


def score_candidate(form: dict, c: dict) -> dict:
    # deal-breakers are checked on the profile and application only (a CV may mention a past freelance stint)
    profile = norm(" \n ".join([c.get("title") or "", c.get("headline") or "", " ".join(c.get("skills") or []),
                                 c.get("text") or "", c.get("location") or ""]))
    cv = norm(str(c.get("resumeText") or "")[:20000])
    text = profile + " \n " + cv
    weights, parts, reasons = weights_of(form), {}, []

    must, nice = split_list(form.get("mustHave")), split_list(form.get("niceToHave"))
    hit_must = [s for s in must if has_term(text, s)]
    hit_nice = [s for s in nice if has_term(text, s)]
    if must:
        parts["must"] = sum(1 if has_term(profile, s) else 0.7 if has_term(cv, s) else 0 for s in must) / len(must)
    reasons += [f"must-have {len(hit_must)}/{len(must)}", f"nice-to-have {len(hit_nice)}/{len(nice)}"]
    if nice:
        parts["nice"] = min(1, len(hit_nice) / max(1, math.ceil(len(nice) * 0.4)))

    need, years = number(form.get("minYears")), number(c.get("years")) or years_in(text)
    if need:
        parts["experience"] = min(years / need, 1)
        reasons.append(f"experience {shown(years)}y of {shown(need)}y")
    cap = number(form.get("maxYears"))
    if cap and years > cap:
        parts["experience"] = 0 if years > cap + 3 else 0.4
        reasons.append(f"more senior than the role ({shown(years)}y, role is up to {shown(cap)}y)")

    places = split_list(form.get("locations"))
    if places:
        ok = any(has_term(text, p) for p in places) or ("remote" in norm(form.get("workMode")) and "remote" in text)
        parts["location"] = 1 if ok else 0
        reasons.append("location match" if ok else "location mismatch")

    preferred = split_list(form.get("preferredCompanies"))
    hits = [s for s in preferred if has_term(flat_term(text), flat_term(s))]
    if preferred:
        parts["domain"] = 1 if len(hits) >= 2 else 0.6 if hits else 0
    if hits:
        reasons.append("preferred company: " + ", ".join(hits[:3]))

    graded = grade_knowledge(form, c)
    if graded["graded"]:
        if graded["answered"]:
            parts["knowledge"] = graded["passed"] / graded["graded"]
            reasons.append(f"knowledge answers {graded['passed']}/{graded['graded']}")
        else:
            parts["knowledge"] = 0.4
            reasons.append("knowledge questions not answered yet")
    pass_mark = min(number(form.get("knowledgeMin")), 100)

    parts["resume"] = 1 if c.get("resume") or c.get("resumeUrl") or len(cv) > 200 else 0

    applies = [k for k in parts if weights[k] > 0]
    total = sum(weights[k] for k in applies) or 1
    score = sum(weights[k] * parts[k] for k in applies) / total * 100
    reasons.append("score parts: " + ", ".join(
        f"{k} {half_up(weights[k] * parts[k] / total * 100)}/{half_up(weights[k] / total * 100)}" for k in applies))

    broken = [s for s in split_list(form.get("excludeTerms")) if has_term(profile, s)]
    if broken:
        score -= 40
        reasons.append("deal-breaker: " + ", ".join(broken))
    hard = hard_requirements(form)
    if hard:
        flat = flat_term(text)
        missing = [alts for alts in hard if not any(has_term(flat, flat_term(a)) for a in alts)]
        if missing:
            score = min(score, 30)
            reasons.append("missing requirement: " + "; ".join(alts[0] for alts in missing))
        else:
            reasons.append("meets hard requirements")
    if pass_mark and graded["graded"] and graded["answered"] and graded["passed"] / graded["graded"] * 100 < pass_mark:
        score = min(score, 30)
        reasons.append(f"knowledge below the bar ({graded['passed']}/{graded['graded']}, need {shown(pass_mark)}%)")
    if c.get("verdict") == "fit":
        score += 10
        reasons.append("verified fit")
    if c.get("verdict") == "not-fit":
        score -= 40
        reasons.append("verified not a fit")
    return {"score": half_up(max(0, min(score, 100))), "reasons": "; ".join(reasons), "matched": hit_must}
