"""Support tickets and time-limited, audited support access grants."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, JSONB, TenantOwned, Timestamps, UUIDPrimaryKey, tenant_fk, tenant_unique


class SupportTicket(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    __tablename__ = "support_tickets"
    __table_args__ = (
        tenant_unique(),
        CheckConstraint("status IN ('open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed')", name="status"),
        CheckConstraint("priority IN ('low', 'normal', 'high', 'urgent')", name="priority"),
    )

    ticket_number: Mapped[str]
    subject: Mapped[str]
    category: Mapped[str | None]
    priority: Mapped[str] = mapped_column(server_default="normal", default="normal")
    status: Mapped[str] = mapped_column(server_default="open", default="open")
    opened_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    assigned_to: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    resolved_at: Mapped[datetime | None]


class SupportMessage(UUIDPrimaryKey, TenantOwned, Base):
    __tablename__ = "support_messages"
    __table_args__ = (tenant_unique(), tenant_fk("ticket_id", "support_tickets"))

    ticket_id: Mapped[uuid.UUID]
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    is_platform_staff: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    body: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class SupportAccessGrant(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    """A hospital admin lets a named support user see its data for a stated purpose and time."""
    __tablename__ = "support_access_grants"
    __table_args__ = (
        tenant_unique(),
        tenant_fk("ticket_id", "support_tickets"),
        CheckConstraint("expires_at > starts_at", name="window"),
    )

    support_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    granted_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    ticket_id: Mapped[uuid.UUID | None]
    purpose: Mapped[str]
    scope: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{\"read_only\": true}'::jsonb"), default=lambda: {"read_only": True})
    starts_at: Mapped[datetime]
    expires_at: Mapped[datetime]
    revoked_at: Mapped[datetime | None]
