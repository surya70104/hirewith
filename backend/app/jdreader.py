"""Fill the New role form from a job description (FEAT-027, ADR-0014). Rules only, no AI.

Ported from server.js; tests/test_jd.py checks both read documents the same way.
"""
import base64
import binascii
import io
import re
import zipfile

from .core import split_list

I = re.IGNORECASE


def _unescape(text: str) -> str:
    text = re.sub(r"<[^>]+>", "", text)
    for entity, char in (("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"'), ("&apos;", "'")):
        text = text.replace(entity, char)

    def numbered(value: str, base: int) -> str:
        code = int(value, base)
        return chr(code) if code < 0x110000 else ""

    text = re.sub(r"&#([0-9]+);", lambda m: numbered(m.group(1), 10), text)
    text = re.sub(r"&#x([0-9a-f]+);", lambda m: numbered(m.group(1), 16), text, flags=I)
    return text.replace("&amp;", "&")


def _zip_entry(data: bytes, name: str) -> str | None:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        try:
            info = archive.getinfo(name)
        except KeyError:
            return None
        if info.file_size > 20_000_000:
            raise ValueError("invalid file")
        return archive.read(info).decode("utf-8", "replace")


def docx_text(data: bytes) -> str:
    xml = _zip_entry(data, "word/document.xml")
    if xml is None:
        raise ValueError("no word/document.xml")
    # Word bullet lists keep their bullets
    paragraph = r'<w:p[ >](?:(?!</w:p>)[\s\S])*?(?:<w:numPr>|<w:pStyle w:val="List)(?:(?!</w:p>)[\s\S])*?<w:t[ >]'
    xml = re.sub(paragraph, lambda m: re.sub(r"<w:t([ >])(?![\s\S]*<w:t[ >])", "<w:t>• </w:t><w:t\\1", m.group(0), count=1), xml)
    xml = re.sub(r"<w:tab/>", "\t", xml)
    xml = re.sub(r"<w:br[^>]*/>|</w:p>", "\n", xml)
    xml = re.sub(r"<[^>]+>", "", xml)
    for entity, char in (("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"'), ("&apos;", "'"), ("&amp;", "&")):
        xml = xml.replace(entity, char)
    return re.sub(r"\n{3,}", "\n\n", re.sub(r"[ \t]+\n", "\n", xml)).strip()[:60000]


def rows_to_text(rows: list) -> str:
    """Rows of cells (from a sheet or CSV) as "label: value" lines."""
    rows = [[str(v if v is not None else "").strip() for v in r] for r in rows]
    rows = [r for r in rows if any(r)]
    out: list[str] = []

    def put(label: str, value: str) -> None:
        out.extend([label + ":", value] if "\n" in value else [label + ": " + value])

    # one header row of field names, then one row per role: take the first role
    if len(rows) > 1 and len([v for v in rows[0] if label_of(v)]) >= 3:
        for i, heading in enumerate(rows[0]):
            if heading and i < len(rows[1]) and rows[1][i]:
                put(heading, rows[1][i])
        return "\n".join(out)
    i = 0
    while i < len(rows):
        first, rest = rows[i][0], rows[i][1:]
        value = [v for v in rest if v]
        if first and label_of(first):
            while i + 1 < len(rows) and not rows[i + 1][0]:  # rows under a label belong to it
                i += 1
                value += [v for v in rows[i] if v]
            if value:
                put(first, "\n".join(value))
            else:
                out.append(first)
        else:
            out.append(" ".join(v for v in rows[i] if v))
        i += 1
    return "\n".join(out)


def xlsx_text(data: bytes) -> str:
    shared = _zip_entry(data, "xl/sharedStrings.xml") or ""
    strings = [_unescape(re.sub(r"<rPh[\s\S]*?</rPh>", "", m)) for m in re.findall(r"<si>([\s\S]*?)</si>", shared)]
    rows: list[list] = []
    for n in range(1, 11):
        sheet = _zip_entry(data, f"xl/worksheets/sheet{n}.xml")
        if sheet is None:
            break
        for row in re.finditer(r"<row[^>]*>([\s\S]*?)</row>", sheet):
            cells: dict[int, str] = {}
            count = 0
            for attrs, inner in re.findall(r"<c\b([^>]*?)(?:/>|>([\s\S]*?)</c>)", row.group(1)):
                ref = re.search(r'\br="([A-Z]+)', attrs)
                if ref:
                    column = 0
                    for ch in ref.group(1):
                        column = column * 26 + ord(ch) - 64
                    column -= 1
                else:
                    column = count
                found = re.search(r"<v>([\s\S]*?)</v>", inner)
                value = found.group(1) if found else ""
                if column < 50:
                    if 't="s"' in attrs:
                        index = int(value) if value.isdigit() else -1
                        cells[column] = strings[index] if 0 <= index < len(strings) else ""
                    elif 't="inlineStr"' in attrs:
                        cells[column] = _unescape(inner)
                    else:
                        cells[column] = _unescape(value)
                    count = max(count, column + 1)
            rows.append([cells.get(c, "") for c in range(max(cells, default=-1) + 1)])
            if len(rows) >= 2000:
                break
    return rows_to_text(rows)


def csv_rows(text: str) -> list[list[str]]:
    rows: list[list[str]] = [[]]
    cell, quoted, i = "", False, 0
    while i < len(text):
        ch = text[i]
        if quoted:
            if ch != '"':
                cell += ch
            elif text[i + 1:i + 2] == '"':
                cell += '"'
                i += 1
            else:
                quoted = False
        elif ch == '"' and not cell:
            quoted = True
        elif ch == ",":
            rows[-1].append(cell)
            cell = ""
        elif ch == "\n":
            rows[-1].append(re.sub(r"\r$", "", cell))
            cell = ""
            rows.append([])
        else:
            cell += ch
        i += 1
    rows[-1].append(cell)
    return rows


def file_text(name: str, encoded: str) -> str:
    name = str(name or "").lower()
    try:
        data = base64.b64decode(re.sub(r"^data:[^,]*,", "", str(encoded or "")))
    except (binascii.Error, ValueError):
        raise ValueError("Could not read this file. Save it again as DOCX, XLSX or PDF")
    if not data:
        raise ValueError("The file is empty")
    if len(data) > 5 * 1024 * 1024:
        raise ValueError("The file must be smaller than 5 MB")
    zipped = data[:2] == b"PK"
    try:
        if name.endswith(".docx") and zipped:
            return docx_text(data)
        if name.endswith(".xlsx") and zipped:
            return xlsx_text(data)
    except Exception:
        raise ValueError("Could not read this file. Save it again as DOCX, XLSX or PDF")
    if name.endswith(".csv"):
        return rows_to_text(csv_rows(data.decode("utf-8", "replace").removeprefix("﻿")))
    if name.endswith((".txt", ".md")):
        return data.decode("utf-8", "replace").removeprefix("﻿")
    raise ValueError("Upload a PDF, DOCX, XLSX, CSV or TXT file. Save old .doc or .xls files in the newer format first")


# Headings and labels people use, mapped to form fields. "skip" sections are not copied anywhere.
_NAMES = {
    "title": "job title|job|title|position|position title|role|role title|designation|job role|job position",
    "description": "position overview|job purpose|purpose of the role|the role|your role|compensation and benefits|benefits and perks|employee benefits|why join us|job description|description|role description|about the role|about this role|role overview|overview|job summary|summary|responsibilities|key responsibilities|your responsibilities|roles and responsibilities|roles responsibilities|what you will do|what you ll do|duties|who should apply|benefits|perks|what we offer",
    "mustHave": "essential skills|essential requirements|required skills and qualifications|skills and qualifications|skills and experience|qualifications and skills|candidate requirements|skill set|skillset|skills needed|skill required|must have|must haves|must have skills|required skills|skills required|key skills|skills|technical skills|requirements|job requirements|what you need|what you must have|what we are looking for|what we re looking for|qualifications|required qualifications|mandatory skills",
    "niceToHave": "desirable|desirable skills|nice to have|nice to have skills|good to have|good to have skills|preferred skills|preferred qualifications|preferred|bonus|plus points",
    "minYears": "minimum years of experience|exp|exp min|min exp|exp required|experience min|exp in years|experience|experience required|required experience|minimum experience|min experience|years of experience|work experience|total experience",
    "maxYears": "exp max|max exp|experience max|maximum experience|max experience|maximum years",
    "locations": "location|locations|job location|work location|city|place of work",
    "workMode": "mode|work mode|mode of work|work type|workplace type|work arrangement",
    "salary": "salary|salary range|ctc|budget|compensation|package|pay|stipend|remuneration|ctc range",
    "headcount": "openings|number of openings|no of openings|vacancies|number of vacancies|no of vacancies|headcount|positions|no of positions|number of positions",
    "hiringManager": "reporting to|hiring manager|reporting manager",
    "onBehalfOf": "partner company|on behalf of|hiring on behalf of",
    "publicName": "public employer name|public company name",
    "preferredCompanies": "preferred current or past employers|preferred companies|preferred employers|target companies",
    "excludeTerms": "deal breakers|dealbreakers|exclude|not suitable|do not apply if",
    "hardRequirements": "hard requirements|mandatory requirements|mandatory|certifications|certification required|certifications required|licences|licenses|licences required",
    "knowledgeMin": "knowledge pass mark|pass mark",
    "screeningQuestion": "required questions on the apply page|screening questions|screening question|questions|questions for applicants|knowledge questions",
    "screeningRubric": "answer rubric|rubric|expected answers",
    "scoreWeights": "score weights",
    "assignmentQuestions": "assignment|assignment questions|take home task|take home assignment|task",
    "assignmentKeywords": "assignment auto check keywords|assignment keywords",
    "assignmentDueDays": "assignment due|assignment due days|assignment due in days|due in days",
    "officeLocation": "office location|office address",
    "introDetails": "intro message details",
    "introTemplate": "intro message template",
    "skip": "position details|interview process|selection process|hiring process|application process|equal opportunity|equal opportunity statement|about us|about the company|about company|company overview|who we are|how to apply|contact|contact us|disclaimer",
}
LABELS = {name: field for field, names in _NAMES.items() for name in names.split("|")}


def label_of(text) -> str:
    key = re.sub(r"\([^)]*\)", " ", str(text or "").lower())
    key = re.sub(r"[^a-z]+", " ", re.sub(r"^\s*[0-9]+[.)]\s*", "", key)).strip()
    return LABELS.get(key, "") if len(key) < 45 else ""


PAY_RX = re.compile(r"\b(salary|ctc|stipend|remuneration|lpa)\b|₹|\binr\b|\b(lakhs?|lacs?)\b|per annum|\b(budget|compensation|package|pay)\b\s*(:|-|–|range\b)|\bbudget\b.*[0-9]", I)
CITIES = "Hyderabad|Secunderabad|Bengaluru|Bangalore|Chennai|Mumbai|Navi Mumbai|Pune|Delhi|New Delhi|Gurugram|Gurgaon|Noida|Kolkata|Ahmedabad|Jaipur|Kochi|Coimbatore|Indore|Chandigarh|Lucknow|Nagpur|Vizag|Visakhapatnam|Vijayawada|Bhubaneswar|Trivandrum|Mysuru|Surat|Vadodara".split("|")
STATES = re.compile(r"(india|telangana|karnataka|tamil nadu|maharashtra|andhra pradesh|kerala|gujarat|uttar pradesh|haryana|west bengal|rajasthan)", I)
YRS = r"(?:yea+rs?|yrs?)"
LIST_FIELDS = ["mustHave", "niceToHave", "locations", "preferredCompanies", "excludeTerms", "assignmentKeywords"]
LINE_FIELDS = ["hardRequirements", "screeningQuestion", "screeningRubric", "assignmentQuestions", "introDetails", "introTemplate"]
CARRY_ON = ["description", "screeningQuestion", "screeningRubric", "assignmentQuestions", "introDetails", "introTemplate"]


def skills_of(lines: list[str]) -> list[str]:
    """Short skill names out of requirement lines; long sentences stay in the description only."""
    out: list[str] = []
    for line in lines:
        parts = re.split(r"[,;•]|\band\b", line, flags=I)
        lead = re.sub(r"^\s*(?:strong |good )?(?:knowledge|experience|understanding|proficiency) (?:of|in|with) ", "", parts[0], count=1, flags=I)
        if len(lead.split()) > 4:
            continue
        for part in parts:
            s = re.sub(r"^\s*(?:(?:very |a )?(?:strong|good|solid|excellent|sound|basic|deep|proven|hands[- ]on)\s+)?(?:(?:knowledge|understanding|experience|command|grasp)\s+(?:of|in|with)\s+|(?:proficiency|proficient|expertise|skilled|familiarity|familiar)\s+(?:in|with|of)\s+)?", "", part, count=1, flags=I)
            s = re.sub(r"[.:]+$", "", re.sub(r"\s+skills?\.?$", "", s, count=1, flags=I)).strip()
            if s and len(s) <= 40 and len(s.split()) <= 4 and not re.search(rf"\b{YRS}\b", s, I) and not any(x.lower() == s.lower() for x in out):
                out.append(s)
    return out[:20]


NICE_RX = re.compile(r"(?:(?:good|nice|great) to have|(?:good|great|bonus) if (?:they|you|the candidate) (?:knows?|has|have))\s*(?:skills?\s*)?(?::|-|such as|like|is|are)?\s*([^.!?]+)|([^.!?,]+?)\s+(?:is|would be|will be) (?:a )?(?:plus|bonus|an advantage)", I)
MUST_RX = re.compile(r"(?:skills?\s*(?:required|needed)?\s*(?:such as|like|including|includes?|are|:)|must (?:know|have (?:skills? )?(?:in|of))|should (?:know|be (?:good|strong) (?:in|at))|proficient in)\s*:?-?\s*([^.!?]+)", I)


def _prose(text: str) -> dict:
    """Sentences: "we need a developer ... must have skills such as python, java. Docker is a plus." """
    must, nice = [], []
    for sentence in re.split(r"(?<=[.!?])\s+", re.sub(r"\s+", " ", text)):
        wanted_nice = NICE_RX.search(sentence)
        if wanted_nice:
            nice.append(wanted_nice.group(1) or wanted_nice.group(2))
        else:
            wanted = MUST_RX.search(sentence)
            if wanted:
                must.append(wanted.group(1))
    said = re.sub(r"^subject\s*:.*$", "", text, flags=I | re.M)

    def job_after(lead: str):
        return re.search(lead + r"\s+(?:an?\s+)?([A-Za-z][A-Za-z/&+ -]{2,60}?)(?=\s+(?:and|to|who|with|for|in|at)\b|[.,!\n(]|$)", said)

    named = (job_after(r"\b(?:[Ww]e (?:need|require)|[Ll]ooking for|[Ww]e are hiring)")
             or job_after(r"\b(?:[Hh]iring|[Oo]pening for)(?!\s+[Mm]anager\b)")
             or re.match(r"\s*(?!(?:we|the|a|an|our|candidates?|you|they|this)\b)([A-Za-z][A-Za-z/&+ -]{2,40}?)\s+(?:and\s+)?(?:needs?|should|must|with|having|who)\b", said, I))
    title = named.group(1).strip() if named else ""
    return {"title": title[:1].upper() + title[1:], "must": must, "nice": nice}


COMPANY_RX = re.compile(r"\b(private limited|pvt\.?|ltd\.?|limited|llp|inc\.?|solutions|technologies|advisors|learning)\s*$", I)
SIGNOFF_RX = re.compile(r"(thanks|thank you|regards|kind regards|best regards|warm regards|sincerely)\b", I)
NOT_TITLE = re.compile(r"(job description|jd|hiring|we are hiring|hi|hello|hey|dear|thanks|thank you|regards|best regards)\b", I)
SENTENCE = r"(?<=[.!?])\s+"


def _body_lines(lines: list[str]) -> list[str]:
    """The covering-letter parts of an unlabelled document do not belong in a public description."""
    end = next((i for i, l in enumerate(lines) if SIGNOFF_RX.match(l)), None)
    kept = [l for l in (lines if end is None else lines[:end])
            if not re.match(r"(dear\b|hi\b|hello\b|subject\s*:)", l, I) and not (len(l) < 80 and COMPANY_RX.search(l))]
    kept = [" ".join(x for x in re.split(SENTENCE, l) if not re.search(r"do not (publish|share|disclose)|internal only", x, I)) for l in kept]
    return [l for l in kept if l]


def role_from_text(text: str) -> dict:
    # a long line that stops mid-sentence was only wrapped (PDF text)
    text = re.sub(r"^(.{60,}[a-z,])\n(?=[a-z])", r"\1 ", str(text or "")[:60000].replace("\r", ""), flags=re.M)
    sec: dict[str, list[str]] = {}
    lead: list[str] = []
    notes: list[str] = []
    open_field = ""

    def add(field: str, value: str, heading: str = "") -> None:
        lines = sec.setdefault(field, [])
        if field == "description" and heading and not re.fullmatch(r"(job |role )?description", heading, I):
            lines.extend(["", heading + ":"])
        if value:
            lines.append(value)

    bullet = re.compile(r"^\s*(?:[•●▪◦‣*·-]|[0-9]{1,2}[.)])\s+")
    for raw in text.split("\n"):
        line = bullet.sub("", raw, count=1).strip()
        if not line:
            if open_field in ("description", "introTemplate"):
                sec[open_field].append("")
            continue
        pair = re.match(r"([^:\t|]{2,45}?)\s*(?::\s*[-–=>]*|\t|\||\s[-–—=]\s)\s*(.*)$", line)
        bare = re.sub(r"[:\-–—\s]+$", "", line)
        field = label_of(pair.group(1)) if pair else label_of(bare)
        if field:
            value = pair.group(2).strip() if pair else ""
            add(field, value, pair.group(1).strip() if pair else bare)
            open_field = "" if value and field not in CARRY_ON else field
            continue
        if open_field:
            add(open_field, "- " + line if open_field == "description" and bullet.match(raw) else line)
            if open_field not in ["description", *LIST_FIELDS, *LINE_FIELDS, "skip", "salary"]:
                open_field = ""
        else:
            lead.append(line)

    def first(field: str) -> str:
        return next((v for v in sec.get(field, []) if v), "")

    form: dict[str, str] = {}
    prose = _prose(text)
    if "title" in sec:
        title = first("title")
    else:
        title = next((l for l in lead[:4] if len(l) <= 80 and len(l.split()) <= 9 and not re.search(r":|[.?!,]$", l)
                      and not COMPANY_RX.search(l) and not NOT_TITLE.match(l) and not PAY_RX.search(l)), "") or prose["title"]

    # pay never reaches a public field (ADR-0008)
    pay_found = "salary" in sec

    def no_pay(lines: list[str]) -> list[str]:
        nonlocal pay_found
        out = []
        for l in lines:
            if not l:
                out.append(l)
                continue
            keep = []
            for x in re.split(r"(?<=[.!?])(?<!\bRs\.)(?<!\brs\.)(?<!\bINR\.)(?<!\bapprox\.)\s+", l):
                if PAY_RX.search(x):
                    pay_found = True
                else:
                    keep.append(x)
            if " ".join(keep):
                out.append(" ".join(keep))
        return out

    desc = "\n".join(no_pay(sec["description"] if "description" in sec else _body_lines([l for l in lead if l != title])))
    desc = re.sub(r"^[^\n]{2,40}:\n\n(?=[^\n]{2,40}:\n)", "", desc, flags=re.M)
    needs = no_pay(sec.get("mustHave", []))
    if needs and desc:
        desc += "\n\nWhat you need:\n" + "\n".join("- " + re.sub(r"^[-•]\s*", "", l) for l in needs)
    form["description"] = re.sub(r"\n{3,}", "\n\n", desc).strip()

    for field, said in (("mustHave", prose["must"]), ("niceToHave", prose["nice"])):
        form[field] = ", ".join(skills_of(no_pay(sec[field] if field in sec else said)))
    for field in ("preferredCompanies", "excludeTerms", "assignmentKeywords"):
        form[field] = ", ".join(split_list("\n".join(sec.get(field, []))))
    for field in ("screeningRubric", "assignmentQuestions", "introDetails"):
        form[field] = "\n".join(v for v in sec.get(field, []) if v)
    form["introTemplate"] = "\n".join(sec.get("introTemplate", [])).strip()
    form["screeningQuestion"] = "\n".join([v for v in sec.get("screeningQuestion", []) if v][:10])
    for field in ("hiringManager", "onBehalfOf", "publicName", "scoreWeights", "officeLocation"):
        form[field] = first(field)
    for field in ("headcount", "assignmentDueDays", "knowledgeMin", "maxYears"):
        found = re.search(r"[0-9]+", first(field))
        form[field] = found.group(0) if found else ""
    if not form["headcount"]:
        found = re.search(r"\b([0-9]{1,3})\s+(?:openings?|vacanc(?:y|ies)|positions?)\b", text, I)
        form["headcount"] = found.group(1) if found else ""

    year_lines = [first("minYears"), *sec.get("mustHave", []),
                  *[l for l in re.split(r"\n|(?<=[.!?])\s+", text) if re.search(r"experience|\bexp\b", l, I)]]
    for l in year_lines:
        m = (re.search(rf"([0-9]{{1,2}})\s*(?:-|–|to)\s*([0-9]{{1,2}})\s*\+?\s*{YRS}", l, I)
             or re.search(rf"([0-9]{{1,2}})\s*\+?\s*{YRS}\b", l, I))
        if m:
            form["minYears"] = m.group(1)
            if m.re.groups > 1 and m.group(2) and not form["maxYears"]:
                form["maxYears"] = m.group(2)
            break
    if not form.get("minYears") and first("minYears"):
        m = re.match(r"[^0-9]{0,12}([0-9]{1,2})(?:\s*(?:-|–|to)\s*([0-9]{1,2}))?", first("minYears"))
        if m:
            form["minYears"] = m.group(1)
            if m.group(2) and not form["maxYears"]:
                form["maxYears"] = m.group(2)
        elif re.search("fresher", first("minYears"), I):
            form["minYears"] = "0"

    where = ", ".join(no_pay(sec.get("locations", [])))
    if where:
        places = re.sub(r"\b(on-?site|hybrid|remote)\b", "", re.sub(r"\s*[/(|].*?(\)|$)", "", where), flags=I)
        form["locations"] = ", ".join(c for c in split_list(places) if not STATES.fullmatch(c))
    else:
        form["locations"] = ", ".join([c for c in CITIES if re.search(rf"\b{c}\b", text, I)][:3])
    mode = first("workMode") or where or ("" if "workMode" in sec else text)
    if re.search(r"\bhybrid\b", mode, I):
        form["workMode"] = "hybrid"
    elif re.search(r"\bremote\b|work from home", mode, I):
        form["workMode"] = "remote"
    elif re.search(r"\bon-?site\b|work from office|in[- ]office|^office$", mode, I):
        form["workMode"] = "onsite"
    else:
        form["workMode"] = first("workMode")

    hard = [v for v in sec.get("hardRequirements", []) if v]
    if not hard:
        certificate = r"\b(?:NISM[\s-]*(?:Series[\s-]*)?[IVXLA0-9]+(?:-[A-Z])?|CFA|FRM|CFP|CPA|ACCA|CWM)\b"
        hard = [" | ".join(re.findall(certificate, l, I)) for l in text.split("\n") if re.search(r"\b(mandatory|required|must)\b", l, I)]
        hard = [h for h in hard if h]
    form["hardRequirements"] = "\n".join(dict.fromkeys(
        re.sub(r"\s+or\s+|\s*/\s*", " | ", re.sub(r"[.;]+$", "", l), flags=I) for l in hard))

    form = {k: v[:4000] for k, v in form.items() if v}
    if pay_found:
        notes.append("Salary or budget details were left out, so they are never published (ADR-0008).")
    if not title:
        notes.append("No job title found. Type it in.")
    missing = [label for key, label in (("description", "description"), ("mustHave", "must-have skills"), ("minYears", "experience"), ("locations", "location")) if key not in form]
    if missing:
        notes.append("Not found in the document: " + ", ".join(missing) + ".")
    return {"title": title[:120], "form": form, "filled": (["title"] if title else []) + list(form), "notes": notes}
