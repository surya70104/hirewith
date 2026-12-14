"""Builds the example job description templates served by "File format" (public/templates/).

Run after changing the example: python tools/make-jd-templates.py  (needs python-docx, openpyxl, reportlab)
The labels and headings must stay ones the reader in server.js knows; test/jd.test.js checks the files.
No salary field and no written instructions: anything in the file can end up in the role (ADR-0008).
"""
from pathlib import Path
from xml.sax.saxutils import escape

from docx import Document
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate

OUT = Path(__file__).resolve().parent.parent / "public" / "templates"
NAME = "job-description-template"
TITLE = "Job description template"
FACTS = [("Job Title", "Accounts Executive"), ("Location", "Hyderabad"), ("Work Mode", "Hybrid"),
         ("Experience", "2 to 4 years"), ("Openings", "1")]
SECTIONS = [
    ("Role Overview", ["You will keep our books accurate and close the accounts on time every month."]),
    ("Key Responsibilities", ["Record daily transactions", "Reconcile bank and vendor accounts", "Prepare monthly reports"]),
    ("Must-Have Skills", ["Tally", "GST", "Advanced Excel"]),
    ("Nice to Have", ["SAP", "TDS filing"]),
    ("Hard Requirements", ["B.Com | M.Com"]),
    ("Screening Questions", ["How do you find the cause of a bank reconciliation difference?"]),
]


def word():
    d = Document()
    d.add_heading(TITLE, level=1)
    for label, value in FACTS:
        p = d.add_paragraph()
        p.add_run(label + ": ").bold = True
        p.add_run(value)
    for heading, items in SECTIONS:
        d.add_heading(heading, level=2)
        for item in items:
            d.add_paragraph(item, style=None if heading == "Role Overview" else "List Bullet")
    d.save(OUT / f"{NAME}.docx")


def excel():
    wb = Workbook()
    ws = wb.active
    ws.title = "Job description"
    ws.append([TITLE])
    ws.merge_cells("A1:B1")
    for label, value in FACTS:
        ws.append([label, value])
    for heading, items in SECTIONS:
        ws.append([heading, "\n".join(items)])
    line = Side(style="thin", color="C9D2DE")
    for row in ws.iter_rows():
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            cell.border = Border(left=line, right=line, top=line, bottom=line)
        row[0].font = Font(bold=True)
        row[0].fill = PatternFill("solid", fgColor="EEF2F7")
    ws["A1"].font = Font(bold=True, size=14)
    ws.column_dimensions["A"].width, ws.column_dimensions["B"].width = 26, 80
    wb.save(OUT / f"{NAME}.xlsx")


def pdf():
    style = getSampleStyleSheet()
    story = [Paragraph(TITLE, style["Title"])]
    story += [Paragraph(f"<b>{label}:</b> {escape(value)}", style["Normal"]) for label, value in FACTS]
    for heading, items in SECTIONS:
        story.append(Paragraph(heading, style["Heading2"]))
        bullet = None if heading == "Role Overview" else "•"
        story += [Paragraph(escape(x), style["Normal"], bulletText=bullet) if not bullet else
                  Paragraph(escape(x), style["Bullet"], bulletText=bullet) for x in items]
    SimpleDocTemplate(str(OUT / f"{NAME}.pdf"), pagesize=A4, title=TITLE).build(story)


OUT.mkdir(exist_ok=True)
word()
excel()
pdf()
print("\n".join(sorted(p.name for p in OUT.iterdir())))
