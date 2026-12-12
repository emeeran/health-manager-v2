"""Household "Today" card: what needs doing across all members."""

import uuid
from datetime import date

from pydantic import BaseModel

from app.schemas._datetime import UTCDateTime


class TodayDose(BaseModel):
    member_id: uuid.UUID
    member_name: str
    medication_id: uuid.UUID
    medicine: str
    dosage: str | None
    slot: str
    dose_count: int
    scheduled_time: UTCDateTime
    annotation: str | None


class TodayAppointment(BaseModel):
    id: uuid.UUID
    member_id: uuid.UUID
    member_name: str
    title: str
    scheduled_at: UTCDateTime
    location: str | None


class TodayReminder(BaseModel):
    id: uuid.UUID
    member_id: uuid.UUID
    member_name: str
    title: str
    remind_at: UTCDateTime
    overdue: bool


class TodayResponse(BaseModel):
    date: date
    doses: list[TodayDose]
    appointments: list[TodayAppointment]
    reminders: list[TodayReminder]
