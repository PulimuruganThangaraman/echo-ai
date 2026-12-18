"""Append-only audit trail and security events.

The application role has INSERT and SELECT only; a trigger also rejects
UPDATE and DELETE so even the table owner cannot alter history without first
dropping the trigger (which itself would be visible in migration history).
"""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, ForeignKey, Identity, Index, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, JSONB, PG_UUID


class AuditLog(Base):
    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("ix_audit_logs_tenant_created", "tenant_id", "created_at"),
        Index("ix_audit_logs_tenant_entity", "tenant_id", "entity_type", "entity_id"),
        Index("ix_audit_logs_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    audit_uuid: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), server_default=text("gen_random_uuid()"), unique=True)
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("tenants.id"))
    branch_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True))
    user_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id"))
    user_role: Mapped[str | None]
    action: Mapped[str]
    module: Mapped[str]
    entity_type: Mapped[str | None]
    entity_id: Mapped[str | None]
    changed_fields: Mapped[list[Any] | None] = mapped_column(JSONB)
    old_values: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    new_values: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    ip_address: Mapped[str | None]
    user_agent: Mapped[str | None]
    request_id: Mapped[str | None]
    status: Mapped[str] = mapped_column(server_default="success", default="success")
    failure_reason: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class SecurityEvent(Base):
    __tablename__ = "security_events"
    __table_args__ = (Index("ix_security_events_created", "created_at"), Index("ix_security_events_tenant", "tenant_id"))

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("tenants.id"))
    user_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id"))
    event_type: Mapped[str]
    severity: Mapped[str] = mapped_column(server_default="medium", default="medium")
    details: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)
    ip_address: Mapped[str | None]
    request_id: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
