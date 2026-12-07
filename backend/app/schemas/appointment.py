import uuid
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas._datetime import UTCDateTime

AppointmentStatusValue = Literal["scheduled", "completed", "cancelled"]


class AppointmentCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    scheduled_at: UTCDateTime
    provider_id: uuid.UUID | None = None
    location: str | None = Field(default=None, max_length=300)
    notes: str | None = Field(default=None, max_length=2000)


class AppointmentUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    scheduled_at: UTCDateTime | None = None
    provider_id: uuid.UUID | None = None
    location: str | None = Field(default=None, max_length=300)
    notes: str | None = Field(default=None, max_length=2000)
    status: AppointmentStatusValue | None = None
    record_id: uuid.UUID | None = None


class AppointmentResponse(BaseModel):
    id: uuid.UUID
    member_id: uuid.UUID
    member_name: str | None = None
    title: str
    scheduled_at: UTCDateTime
    provider_id: uuid.UUID | None
    provider_name: str | None = None
    location: str | None
    notes: str | None
    status: AppointmentStatusValue
    record_id: uuid.UUID | None
    created_at: UTCDateTime
