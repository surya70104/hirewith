"""Shared request body base."""
from pydantic import BaseModel, model_validator

from .core import clean


class Body(BaseModel):
    """Request bodies, without characters the database cannot store. Passwords are left exactly as typed."""

    @model_validator(mode="before")
    @classmethod
    def storable(cls, data):
        if not isinstance(data, dict):
            return data
        return {k: v if k in ("password", "old", "next") else clean(v) for k, v in data.items()}
