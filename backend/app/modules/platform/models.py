"""Platform operations: background jobs, announcements, settings, legacy saved queries and migration bookkeeping."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, JSONB, LegacyId, PG_UUID, TenantOwned, Timestamps, UUIDPrimaryKey, tenant_unique


class BackgroundJob(UUIDPrimaryKey, Timestamps, Base):
    """Jobs always carry the tenant they run for; the worker opens a session with that tenant's context."""
    __tablename__ = "background_jobs"
    __table_args__ = (
        CheckConstraint("status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')", name="status"),
        Index("ix_background_jobs_status_run_after", "status", "run_after"),
    )

    tenant_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("tenants.id"), index=True)
    job_type: Mapped[str]
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)
    status: Mapped[str] = mapped_column(server_default="queued", default="queued")
    attempts: Mapped[int] = mapped_column(server_default=text("0"), default=0)
    max_attempts: Mapped[int] = mapped_column(server_default=text("5"), default=5)
    run_after: Mapped[datetime] = mapped_column(server_default=text("now()"))
    locked_at: Mapped[datetime | None]
    finished_at: Mapped[datetime | None]
    last_error: Mapped[str | None]


class Announcement(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "announcements"

    title: Mapped[str]
    body: Mapped[str]
    severity: Mapped[str] = mapped_column(server_default="info", default="info")
    starts_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
    ends_at: Mapped[datetime | None]
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))


class PlatformSetting(Base):
    __tablename__ = "platform_settings"

    key: Mapped[str] = mapped_column(primary_key=True)
    value: Mapped[dict[str, Any]] = mapped_column(JSONB)
    updated_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class SavedQuery(UUIDPrimaryKey, TenantOwned, LegacyId, Base):
    __tablename__ = "saved_queries"
    __table_args__ = (tenant_unique(),)

    name: Mapped[str]
    query: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


# ---------------------------------------------------------------------------
# Legacy data migration bookkeeping
# ---------------------------------------------------------------------------
class MigrationRun(UUIDPrimaryKey, Base):
    __tablename__ = "migration_runs"

    source: Mapped[str]
    source_sha256: Mapped[str]
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("tenants.id"))
    dry_run: Mapped[bool]
    status: Mapped[str]  # running | succeeded | failed
    report: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)
    started_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
    finished_at: Mapped[datetime | None]


class MigrationIdMap(UUIDPrimaryKey, TenantOwned, Base):
    __tablename__ = "migration_id_map"
    __table_args__ = (tenant_unique(), UniqueConstraint("tenant_id", "source_table", "source_id"))

    source_table: Mapped[str]
    source_id: Mapped[str]
    target_table: Mapped[str]
    target_id: Mapped[uuid.UUID]
    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("migration_runs.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class MigrationQuarantine(UUIDPrimaryKey, TenantOwned, Base):
    """Source rows that could not be migrated safely (e.g. orphans), kept verbatim for review."""
    __tablename__ = "migration_quarantine"
    __table_args__ = (tenant_unique(), UniqueConstraint("tenant_id", "source_table", "source_id"))

    source_table: Mapped[str]
    source_id: Mapped[str]
    reason: Mapped[str]
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB)
    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("migration_runs.id"))
    resolved_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
