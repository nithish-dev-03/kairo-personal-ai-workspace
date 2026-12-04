from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from kairo_api.ai.tools.location import ToolExecutionContext


def _resolve_timezone_name(context: ToolExecutionContext, requested: str | None) -> str:
    if requested and requested.strip():
        return requested.strip()
    client_loc = context.client_location or {}
    loc_tz = str(client_loc.get("timezone") or "").strip()
    if loc_tz:
        return loc_tz
    ctx_tz = str(context.client_timezone or "").strip()
    return ctx_tz or "UTC"


def _format_utc_offset(dt: datetime) -> str:
    offset = dt.utcoffset()
    if offset is None:
        return "+00:00"
    total_minutes = int(offset.total_seconds() // 60)
    sign = "+" if total_minutes >= 0 else "-"
    abs_minutes = abs(total_minutes)
    hours, minutes = divmod(abs_minutes, 60)
    return f"{sign}{hours:02d}:{minutes:02d}"


def get_current_datetime(
    context: ToolExecutionContext,
    args: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Return the current date, time, weekday, and UTC offset for a timezone."""
    raw_args = args or {}
    raw_timezone = raw_args.get("timezone")
    requested_tz = str(raw_timezone).strip() if isinstance(raw_timezone, str) else None
    fmt = str(raw_args.get("format") or "24h").strip().lower()
    if fmt not in ("12h", "24h"):
        fmt = "24h"

    tz_name = _resolve_timezone_name(context, requested_tz)
    utc_now = datetime.now(UTC)

    try:
        zone = ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, ValueError):
        return {
            "error": (
                f"Unknown timezone '{tz_name}'. Use a valid IANA timezone such as "
                "'UTC', 'America/New_York', or 'Asia/Kolkata'."
            ),
            "utc_iso": utc_now.isoformat(),
            "unix_timestamp": int(utc_now.timestamp()),
        }

    local_now = utc_now.astimezone(zone)
    time_str = local_now.strftime("%I:%M:%S %p") if fmt == "12h" else local_now.strftime("%H:%M:%S")
    date_str = local_now.strftime("%Y-%m-%d")
    day_of_week = local_now.strftime("%A")
    utc_offset = _format_utc_offset(local_now)

    return {
        "iso": local_now.isoformat(),
        "utc_iso": utc_now.isoformat(),
        "date": date_str,
        "time": time_str,
        "day_of_week": day_of_week,
        "timezone": zone.key,
        "utc_offset": utc_offset,
        "format": fmt,
        "unix_timestamp": int(utc_now.timestamp()),
        "formatted": f"{day_of_week}, {date_str} {time_str} UTC{utc_offset} ({zone.key})",
    }
