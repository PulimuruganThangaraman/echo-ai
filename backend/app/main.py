"""Assemble the multi-tenant API.

``create_app()`` builds a standalone application (used by tests and by a
future split deployment). ``backend/main.py`` instead calls
:func:`app.integration.install_multitenant` so the existing Render entry point
(``uvicorn main:app``) keeps working.
"""
from __future__ import annotations

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.core.config import get_settings
from app.core.exceptions import install_exception_handlers
from app.database.session import get_engine

API_VERSION = "1.0.0"


def build_v1_router() -> APIRouter:
    from app.modules.auth.router import router as auth_router
    from app.modules.clinical.router import router as clinical_router
    from app.modules.hospital.router import router as hospital_router
    from app.modules.platform.router import router as platform_router
    from app.modules.users.router import router as users_router

    router = APIRouter(prefix="/api/v1")

    @router.get("/health", tags=["ops"])
    def health():
        return {"status": "ok", "version": API_VERSION, "multi_tenant": True}

    @router.get("/ready", tags=["ops"])
    def ready():
        """Readiness: the database answers and the migrated catalogue is present.

        The application role cannot read ``alembic_version``; a missing seeded
        catalogue is the signal that migrations have not been applied.
        """
        from fastapi.responses import JSONResponse

        try:
            with get_engine().connect() as conn:
                permissions = conn.execute(text("SELECT count(*) FROM permissions")).scalar()
        except Exception as exc:  # pragma: no cover - depends on infrastructure
            return JSONResponse({"status": "not_ready", "database": "unreachable", "error": type(exc).__name__}, status_code=503)
        if not permissions:
            return JSONResponse({"status": "not_ready", "database": "ok", "migrations": "not_applied"}, status_code=503)
        return {"status": "ready", "database": "ok", "migrations": "applied"}

    router.include_router(auth_router)
    router.include_router(users_router)
    router.include_router(platform_router)
    router.include_router(hospital_router)
    router.include_router(clinical_router)
    return router


def install_middleware(app: FastAPI) -> None:
    from app.middleware.request_context import RateLimitMiddleware, RequestContextMiddleware, SecurityHeadersMiddleware

    app.add_middleware(RateLimitMiddleware)
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestContextMiddleware)


CORS_ALLOW_HEADERS = ["Authorization", "Content-Type", "X-CSRF-Protection", "X-Branch-Id", "X-Request-ID",
                      "X-User-Role", "X-User-Name"]


def install_platform_stack(app: FastAPI) -> None:
    """Mount API v1 and wrap ``app`` so legacy /api/* paths are served from PostgreSQL.

    Starlette runs the most recently added middleware first, so the legacy
    switch is added before the security middleware: compat requests still get
    request ids, security headers, rate limiting and CORS.
    """
    from app.compat.router import LegacyApiRouter, build_compat_app

    settings = get_settings()
    install_exception_handlers(app)
    app.include_router(build_v1_router())
    app.add_middleware(LegacyApiRouter, compat=build_compat_app())
    install_middleware(app)
    app.add_middleware(CORSMiddleware, allow_origins=settings.allowed_origins, allow_credentials=True,
                       allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
                       allow_headers=CORS_ALLOW_HEADERS, expose_headers=["X-Request-ID"])


def create_app() -> FastAPI:
    app = FastAPI(title="Echo AI Multi-Tenant API", version=API_VERSION)
    install_platform_stack(app)
    return app
