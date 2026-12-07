"""Appointments: CRUD, household scoping, upcoming list, day-before notice."""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import select

from app.core.database import SessionLocal
from app.core.encryption import decrypt_secret
from app.models import Appointment, Notification


def _iso(delta: timedelta) -> str:
    return (datetime.now(UTC) + delta).isoformat()


async def _member(client, name: str = "Asha") -> str:
    resp = await client.post("/api/v1/members", json={"name": name})
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


async def test_appointment_crud_with_provider(auth_client):
    member_id = await _member(auth_client)
    provider = (
        await auth_client.post("/api/v1/providers", json={"name": "Dr Rao", "specialty": "Endo"})
    ).json()
    created = await auth_client.post(
        f"/api/v1/members/{member_id}/appointments",
        json={
            "title": "Diabetes review",
            "scheduled_at": _iso(timedelta(days=3)),
            "provider_id": provider["id"],
            "location": "City Clinic, room 4",
        },
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["status"] == "scheduled"
    assert body["provider_name"] == "Dr Rao"
    assert body["scheduled_at"].endswith("Z")

    listed = (await auth_client.get(f"/api/v1/members/{member_id}/appointments")).json()
    assert [a["id"] for a in listed] == [body["id"]]

    done = await auth_client.patch(
        f"/api/v1/members/{member_id}/appointments/{body['id']}", json={"status": "completed"}
    )
    assert done.status_code == 200 and done.json()["status"] == "completed"

    deleted = await auth_client.delete(f"/api/v1/members/{member_id}/appointments/{body['id']}")
    assert deleted.status_code == 204
    assert (await auth_client.get(f"/api/v1/members/{member_id}/appointments")).json() == []


async def test_appointment_links_visit_record(auth_client):
    member_id = await _member(auth_client)
    appt = (
        await auth_client.post(
            f"/api/v1/members/{member_id}/appointments",
            json={"title": "Checkup", "scheduled_at": _iso(timedelta(days=-1))},
        )
    ).json()
    record = (
        await auth_client.post(
            f"/api/v1/members/{member_id}/records",
            json={"record_type": "doctor_visit", "record_date": "2026-12-06"},
        )
    ).json()
    linked = await auth_client.patch(
        f"/api/v1/members/{member_id}/appointments/{appt['id']}",
        json={"status": "completed", "record_id": record["id"]},
    )
    assert linked.status_code == 200 and linked.json()["record_id"] == record["id"]

    other = await _member(auth_client, "Ravi")
    other_record = (
        await auth_client.post(
            f"/api/v1/members/{other}/records",
            json={"record_type": "doctor_visit", "record_date": "2026-12-06"},
        )
    ).json()
    bad = await auth_client.patch(
        f"/api/v1/members/{member_id}/appointments/{appt['id']}",
        json={"record_id": other_record["id"]},
    )
    assert bad.status_code == 404


async def test_upcoming_lists_household_scheduled_future_only(auth_client):
    asha = await _member(auth_client, "Asha")
    ravi = await _member(auth_client, "Ravi")
    for member_id, title, delta in (
        (asha, "Soon", timedelta(hours=5)),
        (ravi, "Later", timedelta(days=10)),
        (asha, "Past", timedelta(days=-2)),
    ):
        await auth_client.post(
            f"/api/v1/members/{member_id}/appointments",
            json={"title": title, "scheduled_at": _iso(delta)},
        )
    cancelled = (
        await auth_client.post(
            f"/api/v1/members/{ravi}/appointments",
            json={"title": "Cancelled", "scheduled_at": _iso(timedelta(days=1))},
        )
    ).json()
    await auth_client.patch(
        f"/api/v1/members/{ravi}/appointments/{cancelled['id']}", json={"status": "cancelled"}
    )

    upcoming = (await auth_client.get("/api/v1/appointments/upcoming")).json()
    assert [(a["title"], a["member_name"]) for a in upcoming] == [
        ("Soon", "Asha"),
        ("Later", "Ravi"),
    ]


async def test_appointments_are_household_scoped(auth_client):
    from app.main import app

    member_id = await _member(auth_client)
    appt = (
        await auth_client.post(
            f"/api/v1/members/{member_id}/appointments",
            json={"title": "Mine", "scheduled_at": _iso(timedelta(days=1))},
        )
    ).json()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as intruder:
        await intruder.post(
            "/api/v1/auth/register", json={"username": "appt_intruder", "password": "Password1!"}
        )
        assert (await intruder.get(f"/api/v1/members/{member_id}/appointments")).status_code == 404
        assert (
            await intruder.patch(
                f"/api/v1/members/{member_id}/appointments/{appt['id']}", json={"title": "x"}
            )
        ).status_code == 404
        assert (await intruder.get("/api/v1/appointments/upcoming")).json() == []
        foreign_provider = (
            await intruder.post("/api/v1/providers", json={"name": "Dr Elsewhere"})
        ).json()
    bad = await auth_client.post(
        f"/api/v1/members/{member_id}/appointments",
        json={
            "title": "x",
            "scheduled_at": _iso(timedelta(days=1)),
            "provider_id": foreign_provider["id"],
        },
    )
    assert bad.status_code == 404


async def test_notify_upcoming_appointments_once(auth_client):
    from app.core import jobs

    member_id = await _member(auth_client)
    soon = (
        await auth_client.post(
            f"/api/v1/members/{member_id}/appointments",
            json={"title": "Eye exam", "scheduled_at": _iso(timedelta(hours=20))},
        )
    ).json()
    await auth_client.post(
        f"/api/v1/members/{member_id}/appointments",
        json={"title": "Far away", "scheduled_at": _iso(timedelta(days=5))},
    )

    assert await jobs.notify_upcoming_appointments() == 1
    assert await jobs.notify_upcoming_appointments() == 0  # idempotent

    async with SessionLocal() as db:
        titles = [decrypt_secret(n.title_encrypted) for n in await db.scalars(select(Notification))]
    assert titles == ["Appointment: Eye exam"]

    # Rescheduling re-arms the notice.
    await auth_client.patch(
        f"/api/v1/members/{member_id}/appointments/{soon['id']}",
        json={"scheduled_at": _iso(timedelta(hours=10))},
    )
    async with SessionLocal() as db:
        row = await db.get(Appointment, uuid.UUID(soon["id"]))
        assert row is not None and row.notified_at is None
    assert await jobs.notify_upcoming_appointments() == 1
