"""Doctor profiles and schedules. A doctor may or may not have a login (membership)."""
from __future__ import annotations

import uuid
from datetime import time
from decimal import Decimal
from typing import Any

from sqlalchemy import CheckConstraint, Time, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Archivable, AuthorTracking, Base, JSONB, LegacyId, Money, RecordVersion, TenantOwned, Timestamps,
    UUIDPrimaryKey, tenant_fk, tenant_unique,
)


class Doctor(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, RecordVersion, Archivable, LegacyId, Base):
    __tablename__ = "doctors"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("tenant_id", "doctor_code"),
        UniqueConstraint("tenant_id", "membership_id"),
        tenant_fk("membership_id", "tenant_memberships"),
        tenant_fk("department_id", "departments"),
        CheckConstraint("status IN ('active', 'inactive')", name="status"),
    )

    membership_id: Mapped[uuid.UUID | None]
    department_id: Mapped[uuid.UUID | None]
    doctor_code: Mapped[str]
    full_name: Mapped[str]
    photo_file_id: Mapped[uuid.UUID | None]
    qualification: Mapped[str | None]
    specialization: Mapped[str | None]
    registration_number: Mapped[str | None]
    experience_years: Mapped[int | None]
    designation: Mapped[str | None]
    email: Mapped[str | None]
    mobile: Mapped[str | None]
    consultation_fee: Mapped[Decimal | None] = mapped_column(Money)
    authorized_scan_types: Mapped[list[Any]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"), default=list)
    can_approve_reports: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    signature_text: Mapped[str | None]
    signature_file_id: Mapped[uuid.UUID | None]
    status: Mapped[str] = mapped_column(server_default="active", default="active")


class DoctorSchedule(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    __tablename__ = "doctor_schedules"
    __table_args__ = (
        tenant_unique(),
        tenant_fk("doctor_id", "doctors"),
        tenant_fk("branch_id", "branches"),
        CheckConstraint("weekday BETWEEN 0 AND 6", name="weekday"),
        CheckConstraint("end_time > start_time", name="time_order"),
    )

    doctor_id: Mapped[uuid.UUID]
    branch_id: Mapped[uuid.UUID]
    weekday: Mapped[int]
    start_time: Mapped[time] = mapped_column(Time)
    end_time: Mapped[time] = mapped_column(Time)
    slot_minutes: Mapped[int] = mapped_column(server_default=text("20"), default=20)
    is_active: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
