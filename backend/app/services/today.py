"""Shared read-only queries behind the per-member schedule and the household
"Today" card. Doses are naive local-clock datetimes for ``date.today()``
(as the adherence view has always done); appointments and reminders are
stored naive-UTC and compared against naive-UTC bounds.
"""

import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Appointment, Medication, Reminder
from app.schemas.adherence import DoseView, PrnView
from app.services import dosing


def utc_now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def end_of_local_day_utc() -> datetime:
    """Start of tomorrow in the server's local zone, as naive UTC."""
    local_midnight = datetime.combine(date.today() + timedelta(days=1), datetime.min.time())
    return local_midnight.astimezone(UTC).replace(tzinfo=None)


async def schedule_for_day(
    db: AsyncSession, member_ids, day: date
) -> dict[uuid.UUID, tuple[list[DoseView], list[PrnView]]]:
    """Scheduled doses and PRN meds of active medications, keyed by member."""
    meds = (
        await db.scalars(
            select(Medication)
            .where(Medication.member_id.in_(member_ids), Medication.status == "active")
            .order_by(Medication.medicine)
        )
    ).all()
    out: dict[uuid.UUID, tuple[list[DoseView], list[PrnView]]] = {}
    for med in meds:
        doses, prn = out.setdefault(med.member_id, ([], []))
        if med.schedule_type == "prn":
            prn.append(PrnView(medication_id=med.id, medicine=med.medicine, dosage=med.dosage))
            continue
        for dose in dosing.expand_day(med, day):
            doses.append(
                DoseView(
                    medication_id=med.id,
                    medicine=med.medicine,
                    dosage=med.dosage,
                    slot=dose.slot,
                    dose_count=dose.dose_count,
                    scheduled_time=dose.scheduled_time,
                    annotation=dose.annotation,
                )
            )
    return out


def scheduled_appointments_query(member_ids, start: datetime, end: datetime | None = None):
    query = select(Appointment).where(
        Appointment.member_id.in_(member_ids),
        Appointment.status == "scheduled",
        Appointment.scheduled_at >= start,
    )
    if end is not None:
        query = query.where(Appointment.scheduled_at <= end)
    return query.order_by(Appointment.scheduled_at)


def due_reminders_query(member_ids, before: datetime):
    """Not-done reminders due before ``before`` (overdue ones included)."""
    return (
        select(Reminder)
        .where(
            Reminder.member_id.in_(member_ids),
            Reminder.done.is_(False),
            Reminder.remind_at < before,
        )
        .order_by(Reminder.remind_at)
    )
