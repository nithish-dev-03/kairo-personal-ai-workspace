import json
import logging
import re
from contextvars import ContextVar
from datetime import UTC, datetime

request_id_ctx: ContextVar[str] = ContextVar("request_id", default="-")

_SENSITIVE_PATTERNS = [
    re.compile(r"(AIza[0-9A-Za-z\-_]{12,})"),
    re.compile(r"(Bearer\s+[A-Za-z0-9\-_\.]+)", re.IGNORECASE),
    re.compile(r"(x-goog-api-key[\"':=\s]+)[^\s\"',}]+", re.IGNORECASE),
]


def redact_sensitive(text: str) -> str:
    masked = text
    for pattern in _SENSITIVE_PATTERNS:
        masked = pattern.sub("[REDACTED]", masked)
    return masked


class StructuredJsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, object] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "request_id": request_id_ctx.get(),
            "message": redact_sensitive(record.getMessage()),
        }
        for field in (
            "method",
            "path",
            "status_code",
            "duration_ms",
            "user_id",
            "code",
            "google_status_code",
            "google_status",
            "google_message",
        ):
            val = getattr(record, field, None)
            if val is not None:
                if field == "google_message":
                    val = redact_sensitive(str(val))[:500]
                payload[field] = val
        if record.exc_info and record.levelno >= logging.ERROR:
            payload["exception"] = redact_sensitive(self.formatException(record.exc_info))
        return json.dumps(payload)


def configure_logging(level: str = "INFO") -> None:
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    handler = logging.StreamHandler()
    handler.setFormatter(StructuredJsonFormatter())
    root.handlers = [handler]
