"""Database tables. DATABASE_URL points at Neon (PostgreSQL); without it a local SQLite file is used."""
import os
from pathlib import Path

from sqlalchemy import JSON, BigInteger, ForeignKey, LargeBinary, String, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

BACKEND = Path(__file__).resolve().parent.parent


def load_env() -> None:
    """Read backend/.env without overriding what is already set."""
    path = BACKEND / ".env"
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            key, sep, value = line.partition("=")
            if sep and not key.strip().startswith("#") and value.strip():
                os.environ.setdefault(key.strip(), value.strip().strip("'\""))


def database_url() -> str:
    url = os.environ.get("DATABASE_URL") or f"sqlite:///{(BACKEND / 'dev.db').as_posix()}"
    # Neon hands out postgresql://...; SQLAlchemy needs to be told to use psycopg 3
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


load_env()
# pre_ping: Neon closes idle connections when it scales to zero
engine = create_engine(database_url(), pool_pre_ping=True)
Session = sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


class Company(Base):
    __tablename__ = "companies"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    email: Mapped[str] = mapped_column(String(254), unique=True)
    salt: Mapped[str] = mapped_column(String(64))
    hash: Mapped[str] = mapped_column(String(128))
    plan: Mapped[str] = mapped_column(String(20), default="free")
    created_at: Mapped[str] = mapped_column(String(30))


class LoginSession(Base):
    __tablename__ = "sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    created_ms: Mapped[int] = mapped_column(BigInteger)


class Invite(Base):
    __tablename__ = "invites"
    code: Mapped[str] = mapped_column(String(80), primary_key=True)
    plan: Mapped[str] = mapped_column(String(20), default="")
    expires: Mapped[str] = mapped_column(String(30))
    used_by: Mapped[str] = mapped_column(String(254), default="")


class Role(Base):
    __tablename__ = "roles"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    title: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(10), default="open")
    created_at: Mapped[str] = mapped_column(String(30))
    form: Mapped[dict] = mapped_column(JSON)
    journey: Mapped[list] = mapped_column(JSON)


class Candidate(Base):
    """One document per applicant, with the same fields server.js uses."""

    __tablename__ = "candidates"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    role_id: Mapped[str] = mapped_column(ForeignKey("roles.id", ondelete="CASCADE"), index=True)
    data: Mapped[dict] = mapped_column(JSON)


class Resume(Base):
    __tablename__ = "resumes"
    candidate_id: Mapped[str] = mapped_column(ForeignKey("candidates.id", ondelete="CASCADE"), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    kind: Mapped[str] = mapped_column(String(5))
    at: Mapped[str] = mapped_column(String(30))
    data: Mapped[bytes] = mapped_column(LargeBinary)


class Message(Base):
    __tablename__ = "messages"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    company_id: Mapped[str] = mapped_column(String(40), index=True)
    candidate_id: Mapped[str] = mapped_column(String(40), index=True)
    ts: Mapped[str] = mapped_column(String(30))
    data: Mapped[dict] = mapped_column(JSON)


class Question(Base):
    __tablename__ = "questions"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    company_id: Mapped[str] = mapped_column(String(40), index=True)
    role_id: Mapped[str] = mapped_column(String(40), index=True)
    candidate_id: Mapped[str] = mapped_column(String(40), index=True)
    ts: Mapped[str] = mapped_column(String(30))
    data: Mapped[dict] = mapped_column(JSON)


class Hire(Base):
    """A candidate moved to Hired: kept for the monthly bill even if their record is later erased."""

    __tablename__ = "hires"
    candidate_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    company_id: Mapped[str] = mapped_column(String(40), index=True)
    role_id: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(120))
    ts: Mapped[str] = mapped_column(String(30))


class Activity(Base):
    """What was done for a role: posts, searches, notes."""

    __tablename__ = "activity"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    company_id: Mapped[str] = mapped_column(String(40), index=True)
    role_id: Mapped[str] = mapped_column(String(40), index=True)
    ts: Mapped[str] = mapped_column(String(30))
    data: Mapped[dict] = mapped_column(JSON)


class LinkedInAccount(Base):
    """A company's permission to publish on a recruiter's profile. The token never leaves the server."""

    __tablename__ = "linkedin_accounts"
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True)
    token: Mapped[str] = mapped_column(String(2000))
    sub: Mapped[str] = mapped_column(String(200))
    name: Mapped[str] = mapped_column(String(120))
    expires_ms: Mapped[int] = mapped_column(BigInteger)


class CompanySettings(Base):
    """Mail and WhatsApp keys, LinkedIn limits, the calendar feed secret."""

    __tablename__ = "company_settings"
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON)

class ApiKey(Base):
    """A company's key for a browser agent. Only the hash is stored."""

    __tablename__ = "api_keys"
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True)
    key_hash: Mapped[str] = mapped_column(String(64), unique=True)

class Task(Base):
    """Work on the hiring team's calendar."""

    __tablename__ = "tasks"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    company_id: Mapped[str] = mapped_column(String(40), index=True)
    ts: Mapped[str] = mapped_column(String(30))
    data: Mapped[dict] = mapped_column(JSON)

class RoleSourcing(Base):
    """A role's search sources and agent targets."""

    __tablename__ = "role_sourcing"
    role_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON)

class Run(Base):
    """One run of the sourcing agent."""

    __tablename__ = "runs"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    company_id: Mapped[str] = mapped_column(String(40), index=True)
    role_id: Mapped[str] = mapped_column(String(40), index=True)
    ts: Mapped[str] = mapped_column(String(30))
    data: Mapped[dict] = mapped_column(JSON)

class Alert(Base):
    """What the hiring desk was told."""

    __tablename__ = "alerts"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    ts: Mapped[str] = mapped_column(String(30))
    data: Mapped[dict] = mapped_column(JSON)

class AccessRequest(Base):
    """Someone asking to be invited."""

    __tablename__ = "access_requests"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    ts: Mapped[str] = mapped_column(String(30))
    data: Mapped[dict] = mapped_column(JSON)

class PlanLog(Base):
    """Every plan change, for billing."""

    __tablename__ = "plan_log"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    ts: Mapped[str] = mapped_column(String(30))
    data: Mapped[dict] = mapped_column(JSON)

class InviteInfo(Base):
    """Who an invite is for."""

    __tablename__ = "invite_info"
    code: Mapped[str] = mapped_column(String(80), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON)

class RoleTemplate(Base):
    """A saved role form that new roles can start from."""

    __tablename__ = "role_templates"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    company_id: Mapped[str] = mapped_column(String(40), index=True)
    ts: Mapped[str] = mapped_column(String(30))
    data: Mapped[dict] = mapped_column(JSON)

class GoogleAccount(Base):
    """A company's permission to add interview events to a Google calendar."""

    __tablename__ = "google_accounts"
    company_id: Mapped[str] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True)
    refresh_token: Mapped[str] = mapped_column(String(2000))
    email: Mapped[str] = mapped_column(String(254))

class SessionInfo(Base):
    """Which browser a sign-in belongs to, so the owner can recognise it on the Account page."""

    __tablename__ = "session_info"
    token_hash: Mapped[str] = mapped_column(ForeignKey("sessions.token_hash", ondelete="CASCADE"), primary_key=True)
    device: Mapped[str] = mapped_column(String(80), default="")
    ip: Mapped[str] = mapped_column(String(64), default="")

Base.metadata.create_all(engine)
