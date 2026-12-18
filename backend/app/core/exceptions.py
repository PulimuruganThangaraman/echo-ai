"""Consistent error responses for the v1 API.

Every error has the shape::

    {"success": false, "error": {"code": "...", "message": "...", "details": ..., "request_id": "..."}}

The legacy ``detail`` key is also set so existing frontend code that reads
``error.response.data.detail`` keeps showing the message.
"""
from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.tenancy import request_id_var


class AppError(Exception):
    status_code = 400
    code = "bad_request"

    def __init__(self, message: str, *, code: str | None = None, status_code: int | None = None, details: Any = None):
        super().__init__(message)
        self.message = message
        if code:
            self.code = code
        if status_code:
            self.status_code = status_code
        self.details = details


class NotAuthenticated(AppError):
    status_code = 401
    code = "not_authenticated"


class PermissionDenied(AppError):
    status_code = 403
    code = "permission_denied"


class NotFound(AppError):
    status_code = 404
    code = "not_found"


class Conflict(AppError):
    status_code = 409
    code = "conflict"


class TenantRequired(AppError):
    status_code = 403
    code = "tenant_context_required"


class FeatureNotAvailable(AppError):
    status_code = 402
    code = "feature_not_available"


class LimitExceeded(AppError):
    status_code = 402
    code = "plan_limit_exceeded"


class RateLimited(AppError):
    status_code = 429
    code = "rate_limited"


def error_body(status_code: int, code: str, message: str, details: Any = None) -> dict:
    return {
        "success": False,
        "detail": message,
        "error": {"code": code, "message": message, "details": details, "request_id": request_id_var.get()},
    }


def install_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError):
        headers = {"WWW-Authenticate": "Bearer"} if exc.status_code == 401 else None
        return JSONResponse(error_body(exc.status_code, exc.code, exc.message, exc.details), status_code=exc.status_code, headers=headers)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError):
        details = [
            {"field": ".".join(str(p) for p in err.get("loc", []) if p != "body"), "message": err.get("msg")}
            for err in exc.errors()
        ]
        return JSONResponse(error_body(422, "validation_error", "Some fields are missing or invalid.", details), status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException):
        message = exc.detail if isinstance(exc.detail, str) else "Request failed"
        code = {401: "not_authenticated", 403: "permission_denied", 404: "not_found", 405: "method_not_allowed"}.get(exc.status_code, "http_error")
        return JSONResponse(error_body(exc.status_code, code, message), status_code=exc.status_code, headers=getattr(exc, "headers", None))
