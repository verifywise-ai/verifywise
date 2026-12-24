"""Dates given in a query string."""

from datetime import date, datetime, time, timezone

from fastapi import HTTPException


def parse_when(value: str, name: str, end_of_day: bool = False) -> datetime:
    """A date filter as a timezone-aware datetime (asyncpg refuses a string
    for a timestamptz parameter). Takes an ISO 8601 date or date-time; a
    date-time without an offset is UTC. A bare date is the start of that day
    in UTC, or its last moment for an end date, so the day is included.
    422 for anything else."""
    text = value.strip()
    try:
        if len(text) == 10:
            day = date.fromisoformat(text)
            return datetime.combine(day, time.max if end_of_day else time.min, timezone.utc)
        when = datetime.fromisoformat(text)
        # Also refuses a time that is outside the years 1 to 9999 in UTC, which
        # the database driver cannot send.
        return when.astimezone(timezone.utc) if when.tzinfo else when.replace(tzinfo=timezone.utc)
    except (ValueError, OverflowError):
        raise HTTPException(
            status_code=422, detail=f"{name} must be an ISO 8601 date or date-time"
        )
