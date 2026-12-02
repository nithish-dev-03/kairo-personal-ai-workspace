from __future__ import annotations

import ipaddress
import logging
from dataclasses import dataclass
from typing import Any

import httpx

from kairo_api.config import get_settings

logger = logging.getLogger("kairo_api.tools.location")


@dataclass(slots=True)
class ToolExecutionContext:
    workspace_id: str
    user_id: str
    client_ip: str | None = None
    client_timezone: str | None = None
    client_location: dict[str, Any] | None = None


def _is_public_ip(raw_ip: str | None) -> bool:
    if not raw_ip:
        return False
    try:
        parsed = ipaddress.ip_address(raw_ip.strip())
        return not (
            parsed.is_private
            or parsed.is_loopback
            or parsed.is_link_local
            or parsed.is_reserved
        )
    except ValueError:
        return False


def _format_location(
    *,
    city: str | None,
    region: str | None,
    country: str | None,
    timezone: str | None,
    latitude: float | None,
    longitude: float | None,
) -> str:
    place_parts = [part for part in (city, region, country) if part]
    place = ", ".join(place_parts) if place_parts else "Unknown location"
    extras: list[str] = []
    if timezone:
        extras.append(timezone)
    if latitude is not None and longitude is not None:
        extras.append(f"{latitude:.4f}, {longitude:.4f}")
    return f"{place} ({', '.join(extras)})" if extras else place


def get_current_location(
    context: ToolExecutionContext,
    args: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Resolve the user's current geographic location and timezone."""
    include_coordinates = bool((args or {}).get("include_coordinates", True))
    client_loc = context.client_location or {}
    tz = str(client_loc.get("timezone") or context.client_timezone or "").strip() or "UTC"

    # 1. Prefer high-accuracy browser GPS/synced location when provided
    lat = client_loc.get("latitude")
    lon = client_loc.get("longitude")
    if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
        city = str(client_loc.get("city") or "").strip() or None
        region = str(client_loc.get("region") or "").strip() or None
        country = str(client_loc.get("country") or "").strip() or None
        result: dict[str, Any] = {
            "city": city,
            "region": region,
            "country": country,
            "timezone": tz,
            "source": "browser_geolocation",
            "formatted": str(
                client_loc.get("label")
                or _format_location(
                    city=city,
                    region=region,
                    country=country,
                    timezone=tz,
                    latitude=float(lat) if include_coordinates else None,
                    longitude=float(lon) if include_coordinates else None,
                )
            ),
        }
        if include_coordinates:
            result["latitude"] = round(float(lat), 5)
            result["longitude"] = round(float(lon), 5)
        if client_loc.get("accuracy_m") is not None:
            result["accuracy_m"] = client_loc.get("accuracy_m")
        return result

    # 2. Deterministic offline stub during pytest runs
    settings = get_settings()
    if settings.environment == "test":
        city = "San Francisco"
        region = "California"
        country = "United States"
        test_lat = 37.7749 if include_coordinates else None
        test_lon = -122.4194 if include_coordinates else None
        payload: dict[str, Any] = {
            "city": city,
            "region": region,
            "country": country,
            "timezone": context.client_timezone or "America/Los_Angeles",
            "ip": context.client_ip or "127.0.0.1",
            "source": "test_location_stub",
            "formatted": _format_location(
                city=city,
                region=region,
                country=country,
                timezone=context.client_timezone or "America/Los_Angeles",
                latitude=test_lat,
                longitude=test_lon,
            ),
        }
        if include_coordinates:
            payload["latitude"] = test_lat
            payload["longitude"] = test_lon
        return payload

    # 3. Resolve IP geolocation (use explicit public IP if present, else outbound server IP for localhost)
    target = context.client_ip.strip() if _is_public_ip(context.client_ip) else ""
    url = f"https://ipwho.is/{target}" if target else "https://ipwho.is/"
    try:
        with httpx.Client(timeout=4.0) as client:
            response = client.get(url)
            if response.status_code == 200:
                data = response.json()
                if isinstance(data, dict) and data.get("success", True):
                    city = data.get("city") or None
                    region = data.get("region") or None
                    country = data.get("country") or None
                    tz_info = data.get("timezone")
                    resolved_tz = (
                        tz_info.get("id")
                        if isinstance(tz_info, dict) and tz_info.get("id")
                        else tz
                    )
                    geo_lat = data.get("latitude")
                    geo_lon = data.get("longitude")
                    out: dict[str, Any] = {
                        "city": city,
                        "region": region,
                        "country": country,
                        "timezone": resolved_tz,
                        "ip": data.get("ip") or context.client_ip or "unknown",
                        "source": "ip_geolocation",
                        "formatted": _format_location(
                            city=city,
                            region=region,
                            country=country,
                            timezone=resolved_tz,
                            latitude=float(geo_lat)
                            if include_coordinates and isinstance(geo_lat, (int, float))
                            else None,
                            longitude=float(geo_lon)
                            if include_coordinates and isinstance(geo_lon, (int, float))
                            else None,
                        ),
                    }
                    if include_coordinates and isinstance(geo_lat, (int, float)) and isinstance(geo_lon, (int, float)):
                        out["latitude"] = round(float(geo_lat), 5)
                        out["longitude"] = round(float(geo_lon), 5)
                    return out
    except (httpx.HTTPError, ValueError, RuntimeError) as exc:
        logger.warning("IP geolocation lookup failed: %s", type(exc).__name__)

    return {
        "city": None,
        "region": None,
        "country": None,
        "timezone": tz,
        "ip": context.client_ip or "127.0.0.1",
        "source": "timezone_fallback",
        "formatted": f"Local Workspace ({tz})",
    }
