"""Condition episode schemas."""

import uuid
from datetime import date
from typing import Annotated

from pydantic import BaseModel, Field, model_validator

from app.models.condition import ConditionStatus
from app.schemas._datetime import UTCDateTime
from app.schemas.appointment import AppointmentResponse
from app.schemas.lab import TrendSeriesResponse


class ConditionCreate(BaseModel):
    """Condition episode creation request."""

    name: str = Field(min_length=1, max_length=200)
    icd10_code: str | None = Field(
        default=None, min_length=3, max_length=10, description="ICD-10 code (e.g. E11.9)"
    )
    status: ConditionStatus = ConditionStatus.ACTIVE
    onset_date: date | None = None
    resolution_date: date | None = None
    notes: str | None = Field(default=None, max_length=4000)

    @model_validator(mode="after")
    def _check_dates(self) -> "ConditionCreate":
        if self.resolution_date and self.onset_date and self.resolution_date < self.onset_date:
            raise ValueError("resolution_date cannot precede onset_date")
        if self.status == ConditionStatus.RESOLVED and not self.resolution_date:
            raise ValueError("resolved conditions require a resolution_date")
        return self


class ConditionUpdate(BaseModel):
    """Condition episode update request (partial)."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    icd10_code: str | None = Field(default=None, min_length=3, max_length=10)
    status: ConditionStatus | None = None
    onset_date: date | None = None
    resolution_date: date | None = None
    notes: str | None = Field(default=None, max_length=4000)
    # Lab-trend keys to follow on the condition page; null = suggestions.
    tracked_labs: list[Annotated[str, Field(min_length=1, max_length=220)]] | None = Field(
        default=None, max_length=30
    )


class ConditionResponse(BaseModel):
    """Condition episode response with linked-entity counts."""

    id: uuid.UUID
    member_id: uuid.UUID
    name: str
    icd10_code: str | None
    status: ConditionStatus
    onset_date: date | None
    resolution_date: date | None
    notes: str | None
    created_at: UTCDateTime
    record_count: int = 0
    medication_count: int = 0
    tracked_labs: list[str] = []
    # False while tracked_labs are the automatic suggestions.
    tracked_labs_custom: bool = False

    model_config = {"from_attributes": True}


class ConditionRecordBrief(BaseModel):
    id: uuid.UUID
    record_type: str
    record_date: date
    doctor_name: str | None
    diagnosis: str | None


class ConditionMedicationBrief(BaseModel):
    id: uuid.UUID
    medicine: str
    dosage: str | None
    timing: str | None
    status: str
    start_date: date | None
    end_date: date | None


class TrackedLab(BaseModel):
    key: str
    name: str
    has_data: bool


class ConditionOverview(BaseModel):
    """Everything the condition page shows, in one round trip."""

    condition: ConditionResponse
    records: list[ConditionRecordBrief]
    medications: list[ConditionMedicationBrief]
    tracked_labs: list[TrackedLab]
    lab_trends: list[TrendSeriesResponse]
    # Every test with numeric results for this member (for the picker).
    available_labs: list[TrackedLab]
    upcoming_appointments: list[AppointmentResponse]
