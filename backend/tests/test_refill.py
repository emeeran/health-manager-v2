"""Refill tracking: shared supply-end helper, API fields, job and dashboard."""

from datetime import date, timedelta
from types import SimpleNamespace

from app.services.refill import days_remaining, needs_refill, supply_ends_on

TODAY = date(2026, 6, 10)


def _med(**kw):
    base = {"start_date": None, "duration_days": None, "end_date": None}
    return SimpleNamespace(**(base | kw))


def test_end_date_wins_over_duration():
    med = _med(end_date=TODAY + timedelta(days=3), start_date=TODAY, duration_days=30)
    assert supply_ends_on(med) == TODAY + timedelta(days=3)
    assert days_remaining(med, TODAY) == 3


def test_start_plus_duration():
    # Inclusive: day 1 is start_date, so a 30-day course ends on start + 29.
    med = _med(start_date=TODAY - timedelta(days=28), duration_days=30)
    assert supply_ends_on(med) == TODAY + timedelta(days=1)
    assert supply_ends_on(_med(start_date=TODAY, duration_days=1)) == TODAY
    assert days_remaining(med, TODAY) == 1


def test_open_ended_has_no_refill_date():
    for med in (_med(), _med(start_date=TODAY), _med(duration_days=30)):
        assert supply_ends_on(med) is None
        assert days_remaining(med, TODAY) is None
        assert not needs_refill(med, 5, TODAY)


def test_past_is_negative_and_needs_refill():
    med = _med(end_date=TODAY - timedelta(days=4))
    assert days_remaining(med, TODAY) == -4
    assert needs_refill(med, 5, TODAY)


def test_window_boundary():
    assert needs_refill(_med(end_date=TODAY + timedelta(days=5)), 5, TODAY)
    assert not needs_refill(_med(end_date=TODAY + timedelta(days=6)), 5, TODAY)


async def _member(auth_client) -> str:
    resp = await auth_client.post("/api/v1/members", json={"name": "Asha"})
    assert resp.status_code in (200, 201), resp.text
    return resp.json()["id"]


async def _add(auth_client, member, **body):
    resp = await auth_client.post(
        f"/api/v1/members/{member}/medications",
        json={"medicine": "Amoxicillin", "schedule_type": "daily"} | body,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


async def test_api_exposes_supply_fields(auth_client):
    member = await _member(auth_client)
    start = date.today() - timedelta(days=8)
    med = await _add(auth_client, member, start_date=start.isoformat(), duration_days=10)
    assert med["supply_ends_on"] == (start + timedelta(days=9)).isoformat()
    assert med["days_remaining"] == 1  # 10-day course, day 9 today → 1 day left

    open_ended = await _add(auth_client, member, medicine="Vitamin D")
    assert open_ended["supply_ends_on"] is None
    assert open_ended["days_remaining"] is None

    patched = await auth_client.patch(
        f"/api/v1/members/{member}/medications/{med['id']}",
        json={"end_date": (date.today() - timedelta(days=2)).isoformat()},
    )
    assert patched.json()["days_remaining"] == -2


async def test_refill_job_covers_start_plus_duration(auth_client):
    from app.core import jobs

    member = await _member(auth_client)
    start = date.today() - timedelta(days=8)
    await _add(auth_client, member, start_date=start.isoformat(), duration_days=10)
    await _add(
        auth_client,
        member,
        medicine="Far away",
        start_date=date.today().isoformat(),
        duration_days=90,
    )
    assert await jobs.check_refill_alerts() == 1
    assert await jobs.check_refill_alerts() == 0


async def test_dashboard_refill_reminders(auth_client):
    member = await _member(auth_client)
    start = date.today() - timedelta(days=8)
    await _add(auth_client, member, start_date=start.isoformat(), duration_days=10)
    await _add(auth_client, member, medicine="Overdue", end_date=None)
    overdue = (await _add(auth_client, member, medicine="Late"))["id"]
    await auth_client.patch(
        f"/api/v1/members/{member}/medications/{overdue}",
        json={"end_date": (date.today() - timedelta(days=3)).isoformat()},
    )
    resp = await auth_client.get("/api/v1/dashboard")
    reminders = resp.json()["medication_summary"]["refill_reminders"]
    assert [(r["medicine"], r["days_remaining"]) for r in reminders] == [
        ("Late", -3),
        ("Amoxicillin", 1),
    ]
