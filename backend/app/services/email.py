"""Outgoing email.

Sends through SMTP when ``SMTP_HOST`` is set. Otherwise messages go to an
in-memory outbox (visible in tests and in the server log) so development never
needs real credentials. Email bodies must not contain clinical details.
"""
from __future__ import annotations

import logging
import smtplib
import ssl
from collections import deque
from dataclasses import dataclass
from email.message import EmailMessage

from app.core.config import get_settings

log = logging.getLogger("echoai.email")


@dataclass
class OutgoingEmail:
    to: str
    subject: str
    body: str


OUTBOX: deque[OutgoingEmail] = deque(maxlen=200)


def render(template: str, values: dict[str, str]) -> str:
    out = template
    for key, value in values.items():
        out = out.replace("{{" + key + "}}", str(value))
    return out


def send_email(to: str, subject: str, body: str) -> None:
    settings = get_settings()
    if not settings.smtp_host:
        OUTBOX.append(OutgoingEmail(to, subject, body))
        log.info("email (outbox, SMTP not configured) to=%s subject=%s", to, subject)
        return
    msg = EmailMessage()
    msg["From"] = settings.smtp_from
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
            smtp.starttls(context=ssl.create_default_context())
            if settings.smtp_username:
                smtp.login(settings.smtp_username, settings.smtp_password)
            smtp.send_message(msg)
    except Exception:  # pragma: no cover - depends on external SMTP
        log.exception("Failed to send email to %s", to)
        raise
