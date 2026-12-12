"""Refill / supply-end math shared by the API, dashboard and alert job.

Pure functions (no DB, no schema imports) so every caller agrees. "Today" is
the server-local ``date.today()``, matching the dashboard and scheduler jobs.
"""

from datetime import date, timedelta
from typing import Protocol


class _HasSupply(Protocol):
    start_date: date | None
    duration_days: int | None
    end_date: date | None


def supply_ends_on(med: _HasSupply) -> date | None:
    """Last day covered: explicit end_date, else the last day of a course
    of duration_days starting on start_date (inclusive — a 5-day course
    from Monday ends Friday). None when open-ended."""
    if med.end_date is not None:
        return med.end_date
    if med.start_date is not None and med.duration_days:
        return med.start_date + timedelta(days=med.duration_days - 1)
    return None


def days_remaining(med: _HasSupply, today: date | None = None) -> int | None:
    """Whole days until supply ends (negative once it has run out)."""
    ends = supply_ends_on(med)
    if ends is None:
        return None
    return (ends - (today or date.today())).days


def needs_refill(med: _HasSupply, window_days: int, today: date | None = None) -> bool:
    """True when supply ends within ``window_days`` (or already ended)."""
    remaining = days_remaining(med, today)
    return remaining is not None and remaining <= window_days
