"""Per-company settings: mail and WhatsApp keys, LinkedIn limits, the calendar feed secret."""
import hashlib

from sqlalchemy.orm import Session

from .db import CompanySettings
from .vault import seal, unseal

SECRET = ("key", "token", "secret")


def logo_version(s: dict) -> str:
    """Changes when the logo does, so browsers fetch the new one."""
    logo = s.get("logo")
    return hashlib.sha1(logo["b64"].encode()).hexdigest()[:8] if isinstance(logo, dict) and logo.get("b64") else ""


def secret(name: str) -> bool:
    return any(s in name.lower() for s in SECRET)


def settings_of(db: Session, company_id: str) -> dict:
    row = db.get(CompanySettings, company_id)
    return {k: unseal(v) if secret(k) else v for k, v in row.data.items()} if row else {}


def save_settings(db: Session, company_id: str, data: dict) -> None:
    data = {k: seal(v) if secret(k) and isinstance(v, str) else v for k, v in data.items()}
    row = db.get(CompanySettings, company_id)
    if row:
        row.data = data
    else:
        db.add(CompanySettings(company_id=company_id, data=data))
        db.flush()


def masked(data: dict) -> dict:
    """What the browser may see: secrets show only their last three characters."""
    return {k: ("••••" + str(v)[-3:] if v else "") if secret(k) else v for k, v in data.items() if not isinstance(v, dict)}
