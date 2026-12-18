"""Echo scans and their structured details, measurements, versions and reviews.

Every legacy ``scans`` column is kept. The full clinical workspace form (which
differs per scan type and is edited by clinicians) is stored in
``clinical_data`` JSONB; queryable numbers are also written to
``scan_measurements``. Fetal-specific fields that the workflow requires (LMP,
EDD, gestational age, number of fetuses) have their own table.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import CheckConstraint, Index, Numeric, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Archivable, AuthorTracking, Base, JSONB, LegacyId, RecordVersion, TenantOwned, Timestamps,
    UUIDPrimaryKey, tenant_fk, tenant_unique,
)

SCAN_TYPES = ("Adult Echo", "Fetal Echo", "Pediatric Echo")
SCAN_STATUSES = (
    "draft", "in_progress", "submitted_for_review", "corrections_requested", "reviewed",
    "approved", "signed", "released", "amended", "cancelled",
)


class EchoScan(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, RecordVersion, Archivable, LegacyId, Base):
    __tablename__ = "echo_scans"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("tenant_id", "scan_code"),
        tenant_fk("branch_id", "branches"),
        tenant_fk("patient_id", "patients"),
        tenant_fk("visit_id", "visits"),
        tenant_fk("assigned_doctor_id", "doctors"),
        tenant_fk("technician_membership_id", "tenant_memberships"),
        CheckConstraint(f"scan_type IN {SCAN_TYPES}", name="scan_type"),
        CheckConstraint(f"status IN {SCAN_STATUSES}", name="status"),
        Index("ix_echo_scans_tenant_patient_date", "tenant_id", "patient_id", "scan_date"),
        Index("ix_echo_scans_tenant_status", "tenant_id", "status"),
        Index("ix_echo_scans_tenant_type_date", "tenant_id", "scan_type", "scan_date"),
    )

    scan_code: Mapped[str]
    branch_id: Mapped[uuid.UUID | None]
    patient_id: Mapped[uuid.UUID]
    visit_id: Mapped[uuid.UUID | None]
    scan_type: Mapped[str]
    scan_date: Mapped[datetime]
    status: Mapped[str] = mapped_column(server_default="draft", default="draft")
    legacy_status: Mapped[str | None]
    assigned_doctor_id: Mapped[uuid.UUID | None]
    technician_membership_id: Mapped[uuid.UUID | None]
    patient_display_id: Mapped[str | None]
    findings: Mapped[str | None]
    conclusion: Mapped[str | None]
    indication: Mapped[str | None]
    diagnosis: Mapped[str | None]
    icd_code: Mapped[str | None]
    abnormal: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    ambiguity: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    growth_abnormality: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    normal: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    normal_variant: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    referral_doctor: Mapped[str | None]
    primary_consultant: Mapped[str | None]
    signed_by_left: Mapped[str | None]
    signed_by_right: Mapped[str | None]
    typed_by: Mapped[str | None]
    reviewed_by: Mapped[str | None]
    clinical_data: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)
    autosaved_at: Mapped[datetime | None]
    locked_by: Mapped[uuid.UUID | None]
    locked_at: Mapped[datetime | None]
    submitted_at: Mapped[datetime | None]
    approved_at: Mapped[datetime | None]


class FetalEchoDetails(TenantOwned, Timestamps, Base):
    __tablename__ = "fetal_echo_details"
    __table_args__ = (
        tenant_fk("scan_id", "echo_scans"),
        CheckConstraint("number_of_fetuses IS NULL OR number_of_fetuses BETWEEN 1 AND 8", name="fetus_count"),
        CheckConstraint("ga_days IS NULL OR ga_days BETWEEN 0 AND 6", name="ga_days"),
    )

    scan_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    lmp: Mapped[date | None]
    edd: Mapped[date | None]
    ga_weeks: Mapped[int | None]
    ga_days: Mapped[int | None]
    number_of_fetuses: Mapped[int | None]
    report_title: Mapped[str | None]


class FetalEchoFetus(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    __tablename__ = "fetal_echo_fetuses"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("scan_id", "fetus_number"),
        tenant_fk("scan_id", "echo_scans"),
    )

    scan_id: Mapped[uuid.UUID]
    fetus_number: Mapped[int]
    label: Mapped[str | None]
    findings: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)


class ScanMeasurement(UUIDPrimaryKey, TenantOwned, Base):
    __tablename__ = "scan_measurements"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("scan_id", "fetus_number", "parameter_key"),
        tenant_fk("scan_id", "echo_scans"),
        Index("ix_scan_measurements_tenant_param", "tenant_id", "parameter_key"),
    )

    scan_id: Mapped[uuid.UUID]
    fetus_number: Mapped[int] = mapped_column(server_default=text("0"), default=0)
    section: Mapped[str | None]
    parameter_key: Mapped[str]
    value: Mapped[float | None] = mapped_column(Numeric(14, 4))
    text_value: Mapped[str | None]
    unit: Mapped[str | None]
    z_score: Mapped[float | None] = mapped_column(Numeric(8, 3))
    recorded_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class ScanObservation(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, Base):
    __tablename__ = "scan_observations"
    __table_args__ = (tenant_unique(), tenant_fk("scan_id", "echo_scans"))

    scan_id: Mapped[uuid.UUID]
    section: Mapped[str | None]
    observation: Mapped[str]


class ScanVersion(UUIDPrimaryKey, TenantOwned, Base):
    """Snapshot written on every save so edits can be audited and compared."""
    __tablename__ = "scan_versions"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("scan_id", "version_number"),
        tenant_fk("scan_id", "echo_scans"),
    )

    scan_id: Mapped[uuid.UUID]
    version_number: Mapped[int]
    snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB)
    change_reason: Mapped[str | None]
    is_autosave: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    changed_by: Mapped[uuid.UUID | None]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class ScanReview(UUIDPrimaryKey, TenantOwned, Base):
    __tablename__ = "scan_reviews"
    __table_args__ = (
        tenant_unique(),
        tenant_fk("scan_id", "echo_scans"),
        tenant_fk("reviewer_membership_id", "tenant_memberships"),
        CheckConstraint("action IN ('comment', 'request_corrections', 'mark_reviewed', 'approve')", name="action"),
    )

    scan_id: Mapped[uuid.UUID]
    reviewer_membership_id: Mapped[uuid.UUID]
    action: Mapped[str]
    comment: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
