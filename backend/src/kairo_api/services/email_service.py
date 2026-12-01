"""Email delivery boundary for password reset messages."""

import logging
from typing import Protocol

logger = logging.getLogger("kairo_api.email")


class EmailDeliveryService(Protocol):
    def send_password_reset_email(self, *, email: str, token: str) -> None:
        ...


class LoggingEmailDeliveryService:
    """
    Placeholder transactional email adapter for password recovery.

    Logs dispatch metadata without leaking sensitive tokens so production
    SMTP/SES/Resend adapters can be plugged in behind this boundary.
    """

    def send_password_reset_email(self, *, email: str, token: str) -> None:
        _ = email, token
        logger.info("Password reset email queued", extra={"code": "PASSWORD_RESET_QUEUED"})
