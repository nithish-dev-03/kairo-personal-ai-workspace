from __future__ import annotations

import logging
from typing import Any

import httpx

from kairo_api.ai.tools.location import ToolExecutionContext, get_current_location
from kairo_api.config import get_settings

logger = logging.getLogger("kairo_api.tools.weather")

_WMO_WEATHER_CODES: dict[int, str] = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Depositing rime fog",
    51: "Light drizzle",
    53: "Moderate drizzle",
    55: "Dense drizzle",
    56: "Light freezing drizzle",
    57: "Dense freezing drizzle",
    61: "Slight rain",
    63: "Moderate rain",
    65: "Heavy rain",
    66: "Light freezing rain",
    67: "Heavy freezing rain",
    71: "Slight snow",
    73: "Moderate snow",
    75: "Heavy snow",
    77: "Snow grains",
    80: "Slight rain showers",
    81: "Moderate rain showers",
    82: "Violent rain showers",
    85: "Slight snow showers",
    86: "Heavy snow showers",
    95: "Thunderstorm",
    96: "Thunderstorm with slight hail",
    99: "Thunderstorm with heavy hail",
}


def _describe_weather_code(code: Any) -> str:
    if not isinstance(code, int):
        return "Unknown conditions"
    return _WMO_WEATHER_CODES.get(code, f"Weather code {code}")


def _normalize_unit(raw: Any) -> tuple[str, str, str]:
    normalized = str(raw or "celsius").strip().lower()
    if normalized in {"f", "fahrenheit", "imperial"}:
        return "fahrenheit", "°F", "mph"
    return "celsius", "°C", "km/h"


def _geocode_place(query: str) -> dict[str, Any] | None:
    try:
        with httpx.Client(timeout=4.0) as client:
            response = client.get(
                "https://geocoding-api.open-meteo.com/v1/search",
                params={"name": query, "count": 1, "language": "en", "format": "json"},
            )
            if response.status_code != 200:
                return None
            payload = response.json()
    except (httpx.HTTPError, ValueError, RuntimeError) as exc:
        logger.warning("Weather geocoding failed: %s", type(exc).__name__)
        return None

    results = payload.get("results") if isinstance(payload, dict) else None
    if not isinstance(results, list) or not results:
        return None
    top = results[0]
    if not isinstance(top, dict):
        return None

    parts = [str(top.get(k) or "").strip() for k in ("name", "admin1", "country")]
    label = ", ".join(part for part in parts if part) or query
    return {
        "latitude": top.get("latitude"),
        "longitude": top.get("longitude"),
        "timezone": top.get("timezone"),
        "location_label": label,
    }


def _resolve_target_coordinates(
    context: ToolExecutionContext,
    args: dict[str, Any],
) -> dict[str, Any]:
    lat = args.get("latitude")
    lon = args.get("longitude")
    raw_location = str(args.get("location") or "").strip()

    if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
        return {
            "latitude": float(lat),
            "longitude": float(lon),
            "timezone": context.client_timezone or "auto",
            "location_label": raw_location or f"{float(lat):.4f}, {float(lon):.4f}",
            "location_source": "explicit_coordinates",
        }

    settings = get_settings()
    if raw_location:
        if settings.environment == "test":
            return {
                "latitude": 35.6762 if "tokyo" in raw_location.lower() else 51.5072,
                "longitude": 139.6503 if "tokyo" in raw_location.lower() else -0.1276,
                "timezone": "Asia/Tokyo" if "tokyo" in raw_location.lower() else "UTC",
                "location_label": raw_location,
                "location_source": "test_geocoding_stub",
            }
        geocoded = _geocode_place(raw_location)
        if geocoded and isinstance(geocoded.get("latitude"), (int, float)):
            return {
                **geocoded,
                "location_source": "open_meteo_geocoding",
            }
        return {"error": f"Could not find weather coordinates for '{raw_location}'."}

    loc = get_current_location(context, {"include_coordinates": True})
    if isinstance(loc.get("latitude"), (int, float)) and isinstance(
        loc.get("longitude"), (int, float)
    ):
        city = str(loc.get("city") or "").strip()
        country = str(loc.get("country") or "").strip()
        label = ", ".join(part for part in (city, country) if part) or str(
            loc.get("formatted") or "Current Location"
        )
        return {
            "latitude": float(loc["latitude"]),
            "longitude": float(loc["longitude"]),
            "timezone": loc.get("timezone") or context.client_timezone or "auto",
            "location_label": label,
            "location_source": str(loc.get("source") or "current_location"),
        }

    return {
        "error": (
            "No coordinates or city could be resolved. "
            "Pass a city name (e.g. 'London') or sync browser GPS location."
        )
    }


def get_current_weather(
    context: ToolExecutionContext,
    args: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Fetch live weather metrics for a requested city or resolved user location."""
    parsed_args = args or {}
    unit_name, temp_symbol, wind_unit = _normalize_unit(parsed_args.get("unit"))
    target = _resolve_target_coordinates(context, parsed_args)

    if "error" in target:
        return {"error": target["error"], "unit": unit_name}

    lat = float(target["latitude"])
    lon = float(target["longitude"])
    location_label = str(target["location_label"])
    timezone = str(target.get("timezone") or "UTC")

    if get_settings().environment == "test":
        temp = 68.0 if unit_name == "fahrenheit" else 20.0
        feels_like = 67.1 if unit_name == "fahrenheit" else 19.5
        high = 72.5 if unit_name == "fahrenheit" else 22.5
        low = 59.0 if unit_name == "fahrenheit" else 15.0
        wind = 8.5 if unit_name == "fahrenheit" else 13.7
        condition = "Partly cloudy"
        return {
            "location": location_label,
            "latitude": round(lat, 5),
            "longitude": round(lon, 5),
            "timezone": timezone,
            "condition": condition,
            "temperature": temp,
            "feels_like": feels_like,
            "high": high,
            "low": low,
            "humidity_pct": 58,
            "wind_speed": wind,
            "wind_unit": wind_unit,
            "unit": unit_name,
            "source": "test_weather_stub",
            "formatted": (
                f"{location_label}: {condition}, {temp}{temp_symbol} "
                f"(feels like {feels_like}{temp_symbol}, humidity 58%, wind {wind} {wind_unit})"
            ),
        }

    params: dict[str, Any] = {
        "latitude": lat,
        "longitude": lon,
        "current": (
            "temperature_2m,relative_humidity_2m,apparent_temperature,"
            "weather_code,wind_speed_10m,is_day"
        ),
        "daily": "temperature_2m_max,temperature_2m_min",
        "timezone": timezone or "auto",
        "forecast_days": 1,
        "temperature_unit": unit_name,
        "wind_speed_unit": "mph" if unit_name == "fahrenheit" else "kmh",
    }

    try:
        with httpx.Client(timeout=5.0) as client:
            response = client.get("https://api.open-meteo.com/v1/forecast", params=params)
            if response.status_code != 200:
                return {
                    "error": f"Weather provider returned HTTP {response.status_code}.",
                    "location": location_label,
                }
            data = response.json()
    except (httpx.HTTPError, ValueError, RuntimeError) as exc:
        logger.warning("Weather API request failed: %s", type(exc).__name__)
        return {
            "error": "Unable to reach weather service right now.",
            "location": location_label,
        }

    current = data.get("current") if isinstance(data, dict) else None
    daily = data.get("daily") if isinstance(data, dict) else None
    if not isinstance(current, dict):
        return {
            "error": "Weather provider returned incomplete forecast payload.",
            "location": location_label,
        }

    temp = current.get("temperature_2m")
    feels_like = current.get("apparent_temperature")
    humidity = current.get("relative_humidity_2m")
    wind_speed = current.get("wind_speed_10m")
    condition = _describe_weather_code(current.get("weather_code"))
    high = (
        daily.get("temperature_2m_max", [None])[0]
        if isinstance(daily, dict)
        and isinstance(daily.get("temperature_2m_max"), list)
        and daily.get("temperature_2m_max")
        else None
    )
    low = (
        daily.get("temperature_2m_min", [None])[0]
        if isinstance(daily, dict)
        and isinstance(daily.get("temperature_2m_min"), list)
        and daily.get("temperature_2m_min")
        else None
    )
    resolved_tz = str(data.get("timezone") or timezone)

    formatted = f"{location_label}: {condition}"
    if temp is not None:
        formatted += f", {temp}{temp_symbol}"
    details: list[str] = []
    if feels_like is not None:
        details.append(f"feels like {feels_like}{temp_symbol}")
    if humidity is not None:
        details.append(f"humidity {humidity}%")
    if wind_speed is not None:
        details.append(f"wind {wind_speed} {wind_unit}")
    if details:
        formatted += f" ({', '.join(details)})"

    return {
        "location": location_label,
        "latitude": round(lat, 5),
        "longitude": round(lon, 5),
        "timezone": resolved_tz,
        "observed_at": current.get("time"),
        "is_day": bool(current.get("is_day", 1)),
        "condition": condition,
        "temperature": temp,
        "feels_like": feels_like,
        "high": high,
        "low": low,
        "humidity_pct": humidity,
        "wind_speed": wind_speed,
        "wind_unit": wind_unit,
        "unit": unit_name,
        "source": "open_meteo",
        "formatted": formatted,
    }
