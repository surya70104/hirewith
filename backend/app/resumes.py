"""Resume files: checking what was uploaded and reading text out of it."""
import base64
import binascii
import io
import re
import zipfile

MAX_BYTES = 5 * 1024 * 1024
TYPES = {
    "pdf": "application/pdf",
    "doc": "application/msword",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def sniff(data: bytes) -> str | None:
    """The kind is decided by the content, never by the file name."""
    if data[:4] == b"%PDF":
        return "pdf"
    if data[:4] == b"\xd0\xcf\x11\xe0":
        return "doc"
    if data[:2] == b"PK" and b"word/" in data:
        return "docx"
    return None


def parse(upload) -> dict | None:
    """{name, data: base64} from the browser into {name, kind, data}, or None when nothing was attached."""
    if not isinstance(upload, dict) or not upload.get("data"):
        return None
    try:
        data = base64.b64decode(re.sub(r"^data:[^,]*,", "", str(upload["data"])))
    except (binascii.Error, ValueError):
        raise ValueError("Resume must be a PDF, DOC or DOCX file")
    if not data:
        return None
    if len(data) > MAX_BYTES:
        raise ValueError("Resume must be smaller than 5 MB")
    kind = sniff(data)
    if not kind:
        raise ValueError("Resume must be a PDF, DOC or DOCX file")
    name = re.sub(r"[^A-Za-z0-9_.\- ()]", "_", str(upload.get("name") or f"resume.{kind}"))[:90]
    return {"name": name, "kind": kind, "data": data}


def docx_text(data: bytes) -> str:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            info = archive.getinfo("word/document.xml")
            if info.file_size > 20_000_000:
                return ""
            xml = archive.read(info).decode("utf-8", "replace")
    except (zipfile.BadZipFile, KeyError):
        return ""
    xml = re.sub(r"<w:tab/>", "\t", xml)
    xml = re.sub(r"<w:br[^>]*/>|</w:p>", "\n", xml)
    xml = re.sub(r"<[^>]+>", "", xml)
    for entity, char in (("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"'), ("&apos;", "'"), ("&amp;", "&")):
        xml = xml.replace(entity, char)
    return re.sub(r"\n{3,}", "\n\n", re.sub(r"[ \t]+\n", "\n", xml)).strip()[:60000]


def pdf_text(sent: str) -> str:
    """PDF text is read in the uploader's browser and sent along with the file."""
    text = re.sub(r"\n{3,}", "\n\n", re.sub(r"[ \t]+", " ", str(sent or ""))).strip()[:60000]
    return text if len(text) >= 40 else ""
