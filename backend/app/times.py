"""India time, as the old app shows it."""
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def parse_time(value) -> datetime | None:
    if not value:
        return None
    try:
        when = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return when if when.tzinfo else when.replace(tzinfo=timezone.utc)


def in_ist(value) -> str:
    when = parse_time(value)
    if not when:
        return "time to be confirmed"
    d = when.astimezone(IST)
    return f"{d.day} {MONTHS[d.month - 1]}, {(d.hour + 11) % 12 + 1}:{d.minute:02d} {'AM' if d.hour < 12 else 'PM'} IST"
