"""Hook that lets the existing ``backend/main.py`` run in multi-tenant mode.

Without ``DATABASE_URL`` nothing here changes the application: the legacy
single-tenant SQLite server runs exactly as before. With ``DATABASE_URL``:

* ``/api/v1/*`` is served by the multi-tenant API;
* legacy ``/api/*`` paths are answered by the tenant-aware compatibility layer
  (PostgreSQL), so the SQLite handlers become unreachable;
* the public ``/uploads`` mount is closed;
* CORS uses the explicit ``ALLOWED_ORIGINS`` list instead of ``*``.
"""
from __future__ import annotations

from fastapi import FastAPI

from app.core.config import get_settings


def multitenant_enabled() -> bool:
    return get_settings().multi_tenant_enabled


def install_multitenant(app: FastAPI) -> bool:
    """Install the multi-tenant stack on ``app``. Returns False (and does nothing) in legacy mode.

    Call it right after creating the app, before any route is declared, so the
    v1 routes are matched before the legacy catch-all that serves the frontend.
    """
    settings = get_settings()
    if not settings.multi_tenant_enabled:
        return False
    settings.validate()
    from app.main import install_platform_stack

    install_platform_stack(app)
    return True
