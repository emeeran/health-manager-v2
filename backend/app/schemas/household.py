"""Schemas for household info."""

import uuid

from pydantic import BaseModel, Field


class HouseholdInfo(BaseModel):
    id: uuid.UUID
    name: str
    my_role: str


class HouseholdUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
