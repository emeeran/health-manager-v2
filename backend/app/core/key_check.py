"""Startup guard: refuse to run with an encryption key that can't read the data.

`decrypt_secret` passes undecryptable values through as "legacy plaintext",
so a wrong or regenerated ENCRYPTION_KEY would otherwise boot fine, show
ciphertext everywhere, and re-encrypt edited fields under the new key —
mixing two keys in one database. Fail fast instead, with a message that says
what to restore.
"""

import logging

from sqlalchemy import text

from app.core.database import Base, engine
from app.core.encryption import is_decryptable
from app.models.types import EncryptedText

logger = logging.getLogger(__name__)

# Fernet tokens are base64 of 0x80 + a 64-bit timestamp, so they all start so.
_FERNET_PREFIX = "gAAAAA"
_SAMPLES_PER_COLUMN = 3
_MAX_SAMPLES = 30


class EncryptionKeyMismatch(RuntimeError):
    pass


async def verify_encryption_key() -> None:
    """Raise EncryptionKeyMismatch when no configured key decrypts sampled data."""
    import app.models  # noqa: F401, PLC0415  (register every table)

    samples: list[str] = []
    async with engine.connect() as conn:
        for table in Base.metadata.sorted_tables:
            for column in table.columns:
                if not isinstance(column.type, EncryptedText):
                    continue
                rows = await conn.execute(
                    text(
                        f'SELECT "{column.name}" FROM "{table.name}" '
                        f'WHERE "{column.name}" LIKE :prefix LIMIT {_SAMPLES_PER_COLUMN}'
                    ),
                    {"prefix": f"{_FERNET_PREFIX}%"},
                )
                samples.extend(row[0] for row in rows)
                if len(samples) >= _MAX_SAMPLES:
                    break
            if len(samples) >= _MAX_SAMPLES:
                break

    if not samples:
        return  # fresh install, or nothing encrypted yet
    failed = sum(not is_decryptable(s) for s in samples)
    if failed == len(samples):
        raise EncryptionKeyMismatch(
            "ENCRYPTION_KEY does not match the existing data: none of the sampled "
            "encrypted values can be decrypted. Restore the original ENCRYPTION_KEY "
            "(desktop: the config.env next to your data folder) — do not start the app "
            "with a new key, or new edits will be encrypted under it."
        )
    if failed:
        logger.warning(
            "%d of %d sampled encrypted values could not be decrypted with the "
            "configured keys; some data may be unreadable.",
            failed,
            len(samples),
        )
