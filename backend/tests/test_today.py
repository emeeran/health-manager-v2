"""GET /dashboard/today: household-wide doses, appointments (48h), reminders."""

from datetime import UTC, date, datetime, timedelta

import httpx

URL = "/api/v1/dashboard/today"


def _iso(delta: timedelta) -> str:
    return (datetime.now(UTC) + delta).isoformat()


async def _member(client, name: str = "Asha") -> str:
    resp = await client.post("/api/v1/members", json={"name": name})
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


async def _med(client, member_id: str, **overrides) -> dict:
    payload = {
        "medicine": "Metformin",
        "dosage": "500 mg",
        "schedule_type": "daily",
        "slots": ["morning", "evening"],
        "start_date": date.today().isoformat(),
        **overrides,
    }
    resp = await client.post(f"/api/v1/members/{member_id}/medications", json=payload)
    assert resp.status_code == 201, resp.text
    return resp.json()


async def _appt(client, member_id: str, title: str, delta: timedelta, **extra) -> dict:
    resp = await client.post(
        f"/api/v1/members/{member_id}/appointments",
        json={"title": title, "scheduled_at": _iso(delta), **extra},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


async def _reminder(client, member_id: str, title: str, delta: timedelta) -> dict:
    resp = await client.post(
        "/api/v1/reminders",
        json={"title": title, "member_id": member_id, "remind_at": _iso(delta)},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


async def test_today_requires_auth(client):
    assert (await client.get(URL)).status_code == 401


async def test_today_empty_household(auth_client):
    body = (await auth_client.get(URL)).json()
    assert body["date"] == date.today().isoformat()
    assert body["doses"] == [] and body["appointments"] == [] and body["reminders"] == []

    await _member(auth_client)
    body = (await auth_client.get(URL)).json()
    assert body["doses"] == [] and body["appointments"] == [] and body["reminders"] == []


async def test_today_doses_across_members(auth_client):
    asha = await _member(auth_client, "Asha")
    ravi = await _member(auth_client, "Ravi")
    await _med(auth_client, asha)
    await _med(auth_client, ravi, medicine="Aspirin", slots=["noon"])
    await _med(auth_client, ravi, medicine="Ibuprofen", schedule_type="prn", slots=[])
    stopped = await _med(auth_client, asha, medicine="Old")
    await auth_client.patch(
        f"/api/v1/members/{asha}/medications/{stopped['id']}", json={"status": "stopped"}
    )

    doses = (await auth_client.get(URL)).json()["doses"]
    assert sorted((d["member_name"], d["medicine"], d["slot"]) for d in doses) == [
        ("Asha", "Metformin", "evening"),
        ("Asha", "Metformin", "morning"),
        ("Ravi", "Aspirin", "noon"),
    ]
    times = [d["scheduled_time"] for d in doses]
    assert times == sorted(times)
    assert {d["member_id"] for d in doses} == {asha, ravi}


async def test_today_appointments_48h_window(auth_client):
    mid = await _member(auth_client)
    await _appt(auth_client, mid, "Past", timedelta(hours=-1))
    await _appt(auth_client, mid, "Tomorrow", timedelta(hours=30), location="Clinic")
    await _appt(auth_client, mid, "Soon", timedelta(hours=2))
    await _appt(auth_client, mid, "Too far", timedelta(hours=49))
    cancelled = await _appt(auth_client, mid, "Cancelled", timedelta(hours=3))
    await auth_client.patch(
        f"/api/v1/members/{mid}/appointments/{cancelled['id']}", json={"status": "cancelled"}
    )

    appts = (await auth_client.get(URL)).json()["appointments"]
    assert [a["title"] for a in appts] == ["Soon", "Tomorrow"]
    assert appts[1]["location"] == "Clinic"
    assert appts[0]["member_name"] == "Asha" and appts[0]["member_id"] == mid


async def test_today_reminders_due_or_overdue(auth_client):
    mid = await _member(auth_client)
    await _reminder(auth_client, mid, "Overdue", timedelta(days=-2))
    await _reminder(auth_client, mid, "Later", timedelta(days=5))
    finished = await _reminder(auth_client, mid, "Finished", timedelta(days=-1))
    await auth_client.patch(f"/api/v1/reminders/{finished['id']}", json={"done": True})
    # Just past now: overdue; just before local midnight would be today but
    # not overdue, so only assert flags for unambiguous cases.
    await _reminder(auth_client, mid, "Just now", timedelta(minutes=-1))

    reminders = (await auth_client.get(URL)).json()["reminders"]
    assert [r["title"] for r in reminders] == ["Overdue", "Just now"]
    assert all(r["overdue"] for r in reminders)
    assert reminders[0]["member_name"] == "Asha"


async def test_today_is_household_scoped(auth_client):
    from app.main import app

    mid = await _member(auth_client)
    await _med(auth_client, mid)
    await _appt(auth_client, mid, "Mine", timedelta(hours=2))
    await _reminder(auth_client, mid, "Mine", timedelta(days=-1))

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as intruder:
        await intruder.post(
            "/api/v1/auth/register", json={"username": "today_intruder", "password": "Password1!"}
        )
        other = await _member(intruder, "Other")
        await _med(intruder, other, medicine="Theirs")
        body = (await intruder.get(URL)).json()
        assert {d["member_name"] for d in body["doses"]} == {"Other"}
        assert body["appointments"] == [] and body["reminders"] == []

    mine = (await auth_client.get(URL)).json()
    assert {d["member_name"] for d in mine["doses"]} == {"Asha"}
    assert len(mine["appointments"]) == 1 and len(mine["reminders"]) == 1
