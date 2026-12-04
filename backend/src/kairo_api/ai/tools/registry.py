from __future__ import annotations

import json
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

from kairo_api.ai.tools.date_time import get_current_datetime
from kairo_api.ai.tools.location import ToolExecutionContext, get_current_location
from kairo_api.ai.tools.weather import get_current_weather
from kairo_api.ai.tools.web_search import web_search


@dataclass(slots=True)
class WorkspaceToolSpec:
    id: str
    name: str
    description: str
    category: str
    parameters_schema: dict[str, Any]
    handler: Callable[[ToolExecutionContext, dict[str, Any] | None], dict[str, Any]]
    default_enabled: bool = True


@dataclass(slots=True)
class ToolExecutionTrace:
    id: str
    tool_name: str
    arguments_summary: str
    duration_ms: int
    result: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tool_name": self.tool_name,
            "arguments_summary": self.arguments_summary,
            "duration_ms": self.duration_ms,
        }


TOOL_REGISTRY: dict[str, WorkspaceToolSpec] = {
    "get_current_datetime": WorkspaceToolSpec(
        id="get_current_datetime",
        name="Date & Time",
        description=(
            "Get the live current date, time, day of the week, UTC offset, and Unix timestamp "
            "for the user's browser timezone or a requested IANA timezone."
        ),
        category="Context & Geo",
        default_enabled=True,
        parameters_schema={
            "type": "object",
            "properties": {
                "timezone": {
                    "type": "string",
                    "description": (
                        "Optional IANA timezone name (e.g. 'Asia/Kolkata', 'America/New_York', 'UTC'). "
                        "Omit to use the user's current browser timezone."
                    ),
                },
                "format": {
                    "type": "string",
                    "enum": ["24h", "12h"],
                    "description": "Time display format ('24h' or '12h').",
                },
            },
            "required": [],
        },
        handler=get_current_datetime,
    ),
    "get_current_location": WorkspaceToolSpec(
        id="get_current_location",
        name="Location Getter",
        description=(
            "Detect the user's current city, region, country, timezone, and optional coordinates "
            "using browser geolocation or IP geolocation."
        ),
        category="Context & Geo",
        default_enabled=True,
        parameters_schema={
            "type": "object",
            "properties": {
                "include_coordinates": {
                    "type": "boolean",
                    "description": "Include latitude and longitude coordinates in the result.",
                }
            },
            "required": [],
        },
        handler=get_current_location,
    ),
    "get_current_weather": WorkspaceToolSpec(
        id="get_current_weather",
        name="Weather",
        description=(
            "Fetch live current weather conditions, temperature, feels-like temperature, "
            "humidity, wind speed, and daily high/low for a city or the user's current location."
        ),
        category="Context & Geo",
        default_enabled=True,
        parameters_schema={
            "type": "object",
            "properties": {
                "location": {
                    "type": "string",
                    "description": (
                        "Optional city or place name (e.g. 'Tokyo', 'London'). "
                        "Omit to use the user's current location."
                    ),
                },
                "latitude": {
                    "type": "number",
                    "description": "Optional explicit latitude coordinate.",
                },
                "longitude": {
                    "type": "number",
                    "description": "Optional explicit longitude coordinate.",
                },
                "unit": {
                    "type": "string",
                    "enum": ["celsius", "fahrenheit"],
                    "description": "Temperature unit ('celsius' or 'fahrenheit').",
                },
            },
            "required": [],
        },
        handler=get_current_weather,
    ),
    "web_search": WorkspaceToolSpec(
        id="web_search",
        name="Web Search",
        description=(
            "Search the live web using Google Search grounding (with DuckDuckGo fallback) "
            "for current events, documentation, facts, and verified source URLs."
        ),
        category="Search & Web",
        default_enabled=True,
        parameters_schema={
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Search query keywords or phrase to look up on the web.",
                },
                "max_results": {
                    "type": "integer",
                    "description": "Maximum number of results to return (1-10, default 5).",
                },
                "region": {
                    "type": "string",
                    "description": "Optional search region code such as 'wt-wt', 'us-en', or 'in-en'.",
                },
            },
            "required": ["query"],
        },
        handler=web_search,
    ),
}


def list_tool_specs() -> list[WorkspaceToolSpec]:
    return list(TOOL_REGISTRY.values())


def get_tool_spec(tool_id: str) -> WorkspaceToolSpec | None:
    return TOOL_REGISTRY.get(tool_id)


def _summarize_args(args: dict[str, Any] | None) -> str:
    if not args:
        return ""
    parts = [f"{k}={json.dumps(v)}" for k, v in list(args.items())[:3]]
    return ", ".join(parts)


def execute_tool(
    tool_id: str,
    context: ToolExecutionContext,
    args: dict[str, Any] | None = None,
) -> ToolExecutionTrace:
    spec = TOOL_REGISTRY.get(tool_id)
    if spec is None:
        return ToolExecutionTrace(
            id=f"tc-{uuid4().hex[:8]}",
            tool_name=tool_id,
            arguments_summary=_summarize_args(args),
            duration_ms=0,
            result={"error": f"Tool '{tool_id}' is not registered"},
        )

    started = time.perf_counter()
    result = spec.handler(context, args)
    duration_ms = max(1, round((time.perf_counter() - started) * 1000))
    return ToolExecutionTrace(
        id=f"tc-{uuid4().hex[:8]}",
        tool_name=tool_id,
        arguments_summary=_summarize_args(args),
        duration_ms=duration_ms,
        result=result,
    )
