"""Request correlation ids, security headers, rate limiting and CSRF checks."""
from __future__ import annotations

import re
import threading
import time
import uuid
from collections import defaultdict, deque

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core.config import get_settings
from app.core.exceptions import error_body
from app.core.tenancy import request_id_var

_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{8,64}$")


class RequestContextMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        incoming = request.headers.get("x-request-id", "")
        request_id = incoming if _REQUEST_ID_RE.match(incoming) else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        try:
            response = await call_next(request)
        finally:
            request_id_var.reset(token)
        response.headers["X-Request-ID"] = request_id
        return response


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response: Response = await call_next(request)
        headers = response.headers
        headers.setdefault("X-Content-Type-Options", "nosniff")
        headers.setdefault("X-Frame-Options", "DENY")
        headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
        if request.url.path.startswith("/api/"):
            headers.setdefault("Cache-Control", "no-store")
        if get_settings().cookie_secure:
            headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return response


class _Window:
    def __init__(self) -> None:
        self.hits: dict[str, deque[float]] = defaultdict(deque)
        self.lock = threading.Lock()

    def allow(self, key: str, limit: int, period: float = 60.0) -> bool:
        now = time.monotonic()
        with self.lock:
            q = self.hits[key]
            while q and now - q[0] > period:
                q.popleft()
            if len(q) >= limit:
                return False
            q.append(now)
            if len(self.hits) > 50_000:  # bound memory under attack
                self.hits.clear()
            return True


_window = _Window()

# Sensitive endpoints get a tight per-IP budget; everything else a generous one.
_STRICT = ("/api/v1/auth/login", "/api/v1/auth/forgot-password", "/api/v1/auth/reset-password",
           "/api/v1/auth/invitations/accept", "/api/v1/auth/refresh", "/api/v1/reports/verify")


class RateLimitMiddleware(BaseHTTPMiddleware):
    """In-process sliding window. With several workers, put a Redis-backed limiter or the edge in front."""

    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        if not path.startswith("/api/"):
            return await call_next(request)
        settings = get_settings()
        forwarded = request.headers.get("x-forwarded-for", "")
        ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else "unknown")
        strict = path.startswith(_STRICT)
        limit = settings.rate_limit_login_per_minute if strict else settings.rate_limit_default_per_minute
        key = f"{ip}:{path if strict else 'api'}"
        if not _window.allow(key, limit):
            return JSONResponse(error_body(429, "rate_limited", "Too many requests. Wait a minute and try again."),
                                status_code=429, headers={"Retry-After": "60"})
        return await call_next(request)


def reset_rate_limits() -> None:
    _window.hits.clear()


def verify_csrf(request: Request) -> None:
    """For endpoints authenticated by the refresh cookie.

    Requires a custom header (a cross-site form or image cannot set it, and a
    cross-site script cannot send it without a CORS preflight we reject) and,
    when the browser sends Origin, that it is an allowed origin.
    """
    from app.core.exceptions import PermissionDenied

    if request.headers.get("x-csrf-protection") != "1":
        raise PermissionDenied("Missing CSRF protection header.", code="csrf_failed")
    origin = request.headers.get("origin")
    if origin and origin.rstrip("/") not in {o.rstrip("/") for o in get_settings().allowed_origins}:
        # Same origin is always allowed: the page was served by this server (e.g. the
        # built frontend at http://127.0.0.1:8002). A cross-site page has another host.
        from urllib.parse import urlsplit

        origin_host = urlsplit(origin).netloc.lower()
        if not origin_host or origin_host != (request.headers.get("host") or "").lower():
            raise PermissionDenied("Request origin is not allowed.", code="csrf_failed")
