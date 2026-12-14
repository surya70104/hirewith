"""Builds the blank job description templates served by "File format" (public/templates/).

Run after the New role form changes: python tools/make-jd-templates.py  (needs python-docx, openpyxl, reportlab)
One entry per New role field, in the form's order. Every label must be one the reader in server.js knows and be
under 45 characters; test/jd.test.js checks both. Salary is left out on purpose (ADR-0008). No headings or written
instructions: any extra line could be read as the value of an empty field above it.
"""
from pathlib import Path

from docx import Document
from docx.shared import Pt
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

OUT = Path(__file__).resolve().parent.parent / "public" / "templates"
NAME = "job-description-template"
# (label in the file, form field)
FIELDS = [
    ("Job title", "title"),
    ("Role description", "description"),
    ("Must-have skills (comma separated)", "mustHave"),
    ("Nice-to-have skills (comma separated)", "niceToHave"),
    ("Minimum years of experience", "minYears"),
    ("Maximum years", "maxYears"),
    ("Locations (comma separated)", "locations"),
    ("Work mode (onsite / hybrid / remote)", "workMode"),
    ("Openings", "headcount"),
    ("Hiring manager", "hiringManager"),
    ("Partner company", "onBehalfOf"),
    ("Public employer name", "publicName"),
    ("Office location", "officeLocation"),
    ("Preferred current or past employers", "preferredCompanies"),
    ("Deal-breakers (comma separated)", "excludeTerms"),
    ("Hard requirements (one per line)", "hardRequirements"),
    ("Knowledge pass mark, %", "knowledgeMin"),
    ("Score weights", "scoreWeights"),
    ("Required questions on the apply page", "screeningQuestion"),
    ("Answer rubric", "screeningRubric"),
    ("Assignment questions", "assignmentQuestions"),
    ("Assignment auto-check keywords", "assignmentKeywords"),
    ("Assignment due in days", "assignmentDueDays"),
    ("Intro message details", "introDetails"),
    ("Intro message template", "introTemplate"),
]


def word():
    d = Document()
    d.styles["Normal"].font.name = "Calibri"
    d.styles["Normal"].font.size = Pt(11)
    for label, _ in FIELDS:
        p = d.add_paragraph()
        p.add_run(label + ":-").bold = True
        p.paragraph_format.space_after = Pt(16)
    d.save(OUT / f"{NAME}.docx")


def excel():
    wb = Workbook()
    ws = wb.active
    ws.title = "Job description"
    line = Side(style="thin", color="C9D2DE")
    for label, _ in FIELDS:
        ws.append([label, None])
        for col in (1, 2):
            cell = ws.cell(ws.max_row, col)
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            cell.border = Border(left=line, right=line, top=line, bottom=line)
        ws.cell(ws.max_row, 1).font = Font(bold=True)
        ws.cell(ws.max_row, 1).fill = PatternFill("solid", fgColor="EEF2F7")
    ws.column_dimensions["A"].width, ws.column_dimensions["B"].width = 40, 80
    wb.save(OUT / f"{NAME}.xlsx")


def pdf():
    style = getSampleStyleSheet()["Normal"]
    story = []
    for label, _ in FIELDS:
        story += [Paragraph(f"<b>{label}:-</b>", style), Spacer(1, 17)]
    SimpleDocTemplate(str(OUT / f"{NAME}.pdf"), pagesize=A4, title="Job description template").build(story)


OUT.mkdir(exist_ok=True)
word()
excel()
pdf()
print("\n".join(sorted(p.name for p in OUT.iterdir())))
