"""Appointments (planned or walk-in) and visits (the patient actually came in)."""
from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import CheckConstraint, Index, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Archivable, AuthorTracking, Base, LegacyId, RecordVersion, TenantOwned, Timestamps, UUIDPrimaryKey,
    tenant_fk, tenant_unique,
)

APPOINTMENT_STATUSES = ("scheduled", "confirmed", "checked_in", "completed", "cancelled", "no_show", "rescheduled")
VISIT_STATUSES = (
    "scheduled", "checked_in", "waiting", "in_progress", "scan_completed", "pending_review",
    "report_approved", "completed", "cancelled", "no_show",
)


class Appointment(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, RecordVersion, Base):
    __tablename__ = "appointments"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("tenant_id", "appointment_code"),
        tenant_fk("branch_id", "branches"),
        tenant_fk("patient_id", "patients"),
        tenant_fk("doctor_id", "doctors"),
        tenant_fk("rescheduled_from_id", "appointments"),
        CheckConstraint(f"status IN {APPOINTMENT_STATUSES}", name="status"),
        CheckConstraint("appointment_type IN ('scheduled', 'walk_in', 'follow_up')", name="type"),
        Index("ix_appointments_tenant_branch_start", "tenant_id", "branch_id", "scheduled_start"),
    )

    appointment_code: Mapped[str]
    branch_id: Mapped[uuid.UUID]
    patient_id: Mapped[uuid.UUID]
    doctor_id: Mapped[uuid.UUID | None]
    appointment_type: Mapped[str] = mapped_column(server_default="scheduled", default="scheduled")
    scan_type: Mapped[str | None]
    scheduled_start: Mapped[datetime]
    scheduled_end: Mapped[datetime | None]
    status: Mapped[str] = mapped_column(server_default="scheduled", default="scheduled")
    token_number: Mapped[int | None]
    queue_date: Mapped[date | None]
    notes: Mapped[str | None]
    cancel_reason: Mapped[str | None]
    rescheduled_from_id: Mapped[uuid.UUID | None]


class Visit(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, RecordVersion, Archivable, LegacyId, Base):
    """Keeps every legacy ``visits`` column; adds workflow status and tenant/branch links."""
    __tablename__ = "visits"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("tenant_id", "visit_code"),
        tenant_fk("branch_id", "branches"),
        tenant_fk("patient_id", "patients"),
        tenant_fk("appointment_id", "appointments"),
        tenant_fk("assigned_doctor_id", "doctors"),
        tenant_fk("referral_doctor_id", "referral_doctors"),
        CheckConstraint(f"status IN {VISIT_STATUSES}", name="status"),
        Index("ix_visits_tenant_patient_date", "tenant_id", "patient_id", "visit_date"),
        Index("ix_visits_tenant_date", "tenant_id", "visit_date"),
    )

    visit_code: Mapped[str]
    branch_id: Mapped[uuid.UUID | None]
    patient_id: Mapped[uuid.UUID]
    appointment_id: Mapped[uuid.UUID | None]
    visit_date: Mapped[datetime]
    visit_type: Mapped[str | None]
    status: Mapped[str] = mapped_column(server_default="scheduled", default="scheduled")
    assigned_doctor_id: Mapped[uuid.UUID | None]
    legacy_doctor_id: Mapped[int | None]
    referral_doctor_id: Mapped[uuid.UUID | None]
    referral_doctor: Mapped[str | None]
    scan_type: Mapped[str | None]
    report_template: Mapped[str | None]
    diagnosis: Mapped[str | None]
    notes: Mapped[str | None]
    image_count: Mapped[int | None]
    avi: Mapped[int | None]
    pregnancy: Mapped[int | None]
    ob: Mapped[str | None]
    token_number: Mapped[int | None]
    checked_in_at: Mapped[datetime | None]
    completed_at: Mapped[datetime | None]
    follow_up_date: Mapped[date | None]
