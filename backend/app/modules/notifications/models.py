"""In-app notifications and per-tenant notification templates."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, LegacyId, PG_UUID, TenantOwned, Timestamps, UUIDPrimaryKey, tenant_unique


class Notification(UUIDPrimaryKey, TenantOwned, LegacyId, Base):
    __tablename__ = "notifications"
    __table_args__ = (
        tenant_unique(),
        Index("uq_notifications_event", "tenant_id", "event_key", "target_role", unique=True,
              postgresql_where=text("event_key IS NOT NULL")),
        Index("ix_notifications_tenant_role_created", "tenant_id", "target_role", "created_at"),
    )

    branch_id: Mapped[uuid.UUID | None]
    target_role: Mapped[str]  # doctor | clinician | front_desk | admin (legacy buckets)
    target_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    event_key: Mapped[str | None]
    category: Mapped[str] = mapped_column(server_default="General", default="General")
    title: Mapped[str]
    message: Mapped[str]
    priority: Mapped[str] = mapped_column(server_default="normal", default="normal")
    patient_ref: Mapped[str | None]
    visit_ref: Mapped[str | None]
    scan_ref: Mapped[str | None]
    link: Mapped[str | None]
    channel: Mapped[str] = mapped_column(server_default="in_app", default="in_app")
    is_read: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    read_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class NotificationTemplate(UUIDPrimaryKey, Timestamps, Base):
    """``tenant_id`` NULL rows are platform defaults; tenants override by event and channel."""
    __tablename__ = "notification_templates"
    __table_args__ = (
        Index("uq_notification_templates_scope", text("COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid)"),
              "event_code", "channel", unique=True),
        CheckConstraint("channel IN ('in_app', 'email', 'sms', 'whatsapp')", name="channel"),
    )

    tenant_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("tenants.id"), index=True)
    event_code: Mapped[str]
    channel: Mapped[str]
    subject: Mapped[str | None]
    body: Mapped[str]
    is_active: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    contains_clinical_data: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
