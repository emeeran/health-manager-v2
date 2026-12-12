"""Startup guard: refuse to run when ENCRYPTION_KEY can't read existing data."""

import pytest
from cryptography.fernet import Fernet
from sqlalchemy import text


async def test_key_check_passes_on_empty_and_matching_data(auth_client):
    from app.core.key_check import verify_encryption_key

    await verify_encryption_key()  # nothing encrypted yet
    created = await auth_client.post("/api/v1/members", json={"name": "Asha", "phone": "+91 1"})
    assert created.status_code == 201
    await verify_encryption_key()


async def test_key_check_refuses_data_from_another_key(auth_client):
    from app.core.database import engine
    from app.core.key_check import EncryptionKeyMismatch, verify_encryption_key

    await auth_client.post("/api/v1/members", json={"name": "Asha", "phone": "+91 1"})
    foreign = Fernet(Fernet.generate_key()).encrypt(b"+91 1").decode()
    async with engine.begin() as conn:
        await conn.execute(text("UPDATE family_members SET phone = :p"), {"p": foreign})

    with pytest.raises(EncryptionKeyMismatch, match="ENCRYPTION_KEY does not match"):
        await verify_encryption_key()
