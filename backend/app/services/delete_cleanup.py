"""Explicit cascades for hard deletes.

SQLite ``foreign_keys`` is deliberately OFF (see docs/PLAN.md), so the
database never cascades or nulls anything. Every hard delete of a parent row
must clean up its dependants here, or they linger as orphans (and, for a
member, as health data the user believes is gone).
"""

import logging
import uuid

from sqlalchemy import delete, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage, thumbnails
from app.models import (
    Allergy,
    Appointment,
    Attachment,
    ConditionEpisode,
    HealthRecord,
    LabResult,
    Medication,
    ProviderAssignment,
    Reminder,
    SearchMirror,
    VitalMeasurement,
)
from app.services.search_index_service import FTS_TABLE

logger = logging.getLogger(__name__)

# Tables whose rows belong to exactly one member and go with them.
_MEMBER_OWNED = (
    LabResult,
    VitalMeasurement,
    Medication,
    Allergy,
    ConditionEpisode,
    Appointment,
    Reminder,
    ProviderAssignment,
    SearchMirror,
)


async def purge_member_data(db: AsyncSession, member_id: uuid.UUID) -> list[tuple[str, str]]:
    """Delete every row owned by ``member_id`` (not the member row itself).

    Returns ``(content_hash, file_path)`` of the removed attachments so the
    caller can GC files from disk *after* the transaction commits.
    """
    record_ids = select(HealthRecord.id).where(HealthRecord.member_id == member_id)
    removed_files = [
        (row.content_hash, row.file_path)
        for row in (
            await db.execute(
                select(Attachment.content_hash, Attachment.file_path).where(
                    Attachment.record_id.in_(record_ids)
                )
            )
        ).all()
    ]
    await db.execute(delete(Attachment).where(Attachment.record_id.in_(record_ids)))
    for model in _MEMBER_OWNED:
        await db.execute(delete(model).where(model.member_id == member_id))
    await db.execute(delete(HealthRecord).where(HealthRecord.member_id == member_id))
    # The FTS5 table is created lazily, so it may not exist yet.
    exists = await db.execute(
        text("SELECT 1 FROM sqlite_master WHERE type='table' AND name=:n"), {"n": FTS_TABLE}
    )
    if exists.first():
        await db.execute(
            text(f"DELETE FROM {FTS_TABLE} WHERE member_id = :m"), {"m": str(member_id)}
        )
    return removed_files


async def gc_unreferenced_files(db: AsyncSession, files: list[tuple[str, str]]) -> int:
    """Unlink stored files (and thumbnails) no Attachment row references any more.

    Files are content-addressed and may be shared across records/members, so
    only hashes with zero remaining rows are removed. Call after commit.
    """
    removed = 0
    for content_hash, file_path in dict(files).items():
        still_used = await db.scalar(
            select(Attachment.id).where(Attachment.content_hash == content_hash).limit(1)
        )
        if still_used is not None:
            continue
        for path in (
            storage.storage_root() / file_path,
            thumbnails.thumbnail_path_for(content_hash),
        ):
            try:
                path.unlink(missing_ok=True)
                removed += 1
            except OSError as exc:  # never fail the request over disk cleanup
                logger.warning("Could not remove %s: %s", path, exc)
    return removed


async def detach_condition(db: AsyncSession, condition_id: uuid.UUID) -> None:
    """Null out links to a condition episode that is about to be deleted."""
    await db.execute(
        update(HealthRecord)
        .where(HealthRecord.condition_id == condition_id)
        .values(condition_id=None)
    )
    await db.execute(
        update(Medication).where(Medication.condition_id == condition_id).values(condition_id=None)
    )


async def detach_provider(db: AsyncSession, provider_id: uuid.UUID) -> None:
    """Null out links to a provider that is about to be deleted; drop its assignments."""
    await db.execute(
        update(HealthRecord).where(HealthRecord.provider_id == provider_id).values(provider_id=None)
    )
    await db.execute(
        update(Appointment).where(Appointment.provider_id == provider_id).values(provider_id=None)
    )
    await db.execute(
        delete(ProviderAssignment).where(ProviderAssignment.provider_id == provider_id)
    )
