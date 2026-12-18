"""Engine, sessions and transaction-scoped tenant context.

Tenant isolation relies on three PostgreSQL settings that are set with
``set_config(..., is_local => true)`` at the start of every transaction:

* ``app.tenant_id``  - the workspace the caller is acting in
* ``app.user_id``    - the authenticated user
* ``app.platform``   - ``on`` only for verified platform-admin operations

Because they are transaction-local, they are discarded on COMMIT/ROLLBACK and
can never leak to the next request that reuses a pooled connection. The
application connects through a role without BYPASSRLS (``SET ROLE
echoai_app`` on connect), so the policies apply even to code that forgets a
``WHERE tenant_id = ...`` clause.
"""
from __future__ import annotations

import uuid
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Iterator

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None


@dataclass(frozen=True)
class DbContext:
    tenant_id: uuid.UUID | None = None
    user_id: uuid.UUID | None = None
    platform: bool = False


SYSTEM = DbContext()


def _install_role_switch(engine: Engine, role: str) -> None:
    @event.listens_for(engine, "connect")
    def _set_role(dbapi_connection, _record):  # pragma: no cover - exercised via integration tests
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("SELECT current_user")
            current = cursor.fetchone()[0]
            if current != role:
                cursor.execute(f'SET ROLE "{role}"')
            dbapi_connection.commit()
        finally:
            cursor.close()


def get_engine() -> Engine:
    global _engine, _session_factory
    if _engine is None:
        settings = get_settings()
        if not settings.database_url:
            raise RuntimeError("DATABASE_URL is not configured; the multi-tenant backend is disabled.")
        _engine = create_engine(
            settings.database_url,
            pool_size=settings.db_pool_size,
            max_overflow=settings.db_max_overflow,
            pool_pre_ping=True,
            pool_reset_on_return="rollback",
            future=True,
        )
        if settings.db_app_role:
            _install_role_switch(_engine, settings.db_app_role)
        _session_factory = sessionmaker(bind=_engine, expire_on_commit=False, autoflush=False)
    return _engine


def dispose_engine() -> None:
    global _engine, _session_factory
    if _engine is not None:
        _engine.dispose()
    _engine = None
    _session_factory = None


def apply_context(session: Session, ctx: DbContext) -> None:
    session.execute(
        text(
            "SELECT set_config('app.tenant_id', :tenant, true),"
            " set_config('app.user_id', :user, true),"
            " set_config('app.platform', :platform, true)"
        ),
        {
            "tenant": str(ctx.tenant_id) if ctx.tenant_id else "",
            "user": str(ctx.user_id) if ctx.user_id else "",
            "platform": "on" if ctx.platform else "",
        },
    )


@contextmanager
def db_session(ctx: DbContext = SYSTEM) -> Iterator[Session]:
    """Open a session whose single transaction carries the given tenant context.

    Commits on success, rolls back on error. Use one ``db_session`` per unit of
    work; never share a session between tenants.
    """
    get_engine()
    assert _session_factory is not None
    session = _session_factory()
    try:
        session.begin()
        apply_context(session, ctx)
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def set_context(session: Session, ctx: DbContext) -> None:
    """Change context inside an open transaction (e.g. after login resolves the user)."""
    apply_context(session, ctx)
