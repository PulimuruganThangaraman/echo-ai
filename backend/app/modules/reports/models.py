"""Report templates and medical reports with versions, approvals and signatures.

Once a version is approved or signed it is immutable (enforced by a database
trigger); amendments create a new version that points at the previous one.
"""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Archivable, AuthorTracking, Base, JSONB, LegacyId, PG_UUID, RecordVersion, TenantOwned, Timestamps,
    UUIDPrimaryKey, tenant_fk, tenant_unique,
)

REPORT_STATUSES = (
    "draft", "in_progress", "pending_approval", "corrections_requested", "approved", "signed",
    "released", "amended", "cancelled",
)


class ReportTemplate(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, Archivable, LegacyId, Base):
    __tablename__ = "report_templates"
    __table_args__ = (tenant_unique(), tenant_fk("branch_id", "branches"))

    branch_id: Mapped[uuid.UUID | None]
    title: Mapped[str]
    scan_type: Mapped[str | None]
    layout: Mapped[str | None]
    views: Mapped[list[Any]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"), default=list)
    config: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)
    is_default: Mapped[bool] = mapped_column(server_default=text("false"), default=False)


class DisclaimerTemplate(UUIDPrimaryKey, TenantOwned, Timestamps, LegacyId, Base):
    __tablename__ = "disclaimer_templates"
    __table_args__ = (tenant_unique(),)

    name: Mapped[str]
    content: Mapped[str]


class ImpressionTemplate(UUIDPrimaryKey, TenantOwned, Timestamps, LegacyId, Base):
    __tablename__ = "impression_templates"
    __table_args__ = (tenant_unique(),)

    name: Mapped[str]
    content: Mapped[str]


class MedicalReport(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, RecordVersion, Archivable, LegacyId, Base):
    __tablename__ = "medical_reports"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("tenant_id", "report_code"),
        tenant_fk("branch_id", "branches"),
        tenant_fk("patient_id", "patients"),
        tenant_fk("visit_id", "visits"),
        tenant_fk("scan_id", "echo_scans"),
        CheckConstraint(f"status IN {REPORT_STATUSES}", name="status"),
        Index("ix_medical_reports_tenant_patient", "tenant_id", "patient_id"),
        Index("ix_medical_reports_tenant_status", "tenant_id", "status"),
    )

    report_code: Mapped[str]
    branch_id: Mapped[uuid.UUID | None]
    patient_id: Mapped[uuid.UUID]
    visit_id: Mapped[uuid.UUID | None]
    scan_id: Mapped[uuid.UUID | None]
    scan_type: Mapped[str | None]
    report_title: Mapped[str | None]
    status: Mapped[str] = mapped_column(server_default="draft", default="draft")
    legacy_status: Mapped[str | None]
    findings: Mapped[str | None]
    conclusion: Mapped[str | None]
    data: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)
    current_version_number: Mapped[int] = mapped_column(server_default=text("1"), default=1)
    approved_at: Mapped[datetime | None]
    signed_at: Mapped[datetime | None]
    released_at: Mapped[datetime | None]


class ReportVersion(UUIDPrimaryKey, TenantOwned, Base):
    __tablename__ = "report_versions"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("report_id", "version_number"),
        tenant_fk("report_id", "medical_reports"),
        tenant_fk("previous_version_id", "report_versions"),
    )

    report_id: Mapped[uuid.UUID]
    version_number: Mapped[int]
    previous_version_id: Mapped[uuid.UUID | None]
    content: Mapped[dict[str, Any]] = mapped_column(JSONB)
    content_sha256: Mapped[str]
    amendment_reason: Mapped[str | None]
    is_locked: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class ReportApproval(UUIDPrimaryKey, TenantOwned, Base):
    __tablename__ = "report_approvals"
    __table_args__ = (
        tenant_unique(),
        tenant_fk("report_id", "medical_reports"),
        tenant_fk("version_id", "report_versions"),
        tenant_fk("approver_membership_id", "tenant_memberships"),
        CheckConstraint("decision IN ('approved', 'rejected', 'corrections_requested')", name="decision"),
    )

    report_id: Mapped[uuid.UUID]
    version_id: Mapped[uuid.UUID]
    approver_membership_id: Mapped[uuid.UUID]
    decision: Mapped[str]
    comment: Mapped[str | None]
    decided_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class ReportSignature(UUIDPrimaryKey, TenantOwned, Base):
    """``visual`` = an image or typed name on the page; ``digital`` = cryptographic signature over the content hash."""
    __tablename__ = "report_signatures"
    __table_args__ = (
        tenant_unique(),
        tenant_fk("report_id", "medical_reports"),
        tenant_fk("version_id", "report_versions"),
        tenant_fk("signer_membership_id", "tenant_memberships"),
        CheckConstraint("signature_type IN ('visual', 'digital')", name="signature_type"),
    )

    report_id: Mapped[uuid.UUID]
    version_id: Mapped[uuid.UUID]
    signer_membership_id: Mapped[uuid.UUID]
    signature_type: Mapped[str]
    signed_content_sha256: Mapped[str]
    signature_image_file_id: Mapped[uuid.UUID | None]
    signature_value: Mapped[str | None]
    certificate_subject: Mapped[str | None]
    signed_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class ReportShareToken(UUIDPrimaryKey, TenantOwned, Base):
    __tablename__ = "report_share_tokens"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("token_hash"),
        tenant_fk("report_id", "medical_reports"),
        CheckConstraint("purpose IN ('verify', 'share')", name="purpose"),
    )

    report_id: Mapped[uuid.UUID]
    version_number: Mapped[int]
    token_hash: Mapped[str]
    purpose: Mapped[str]
    expires_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]
    access_count: Mapped[int] = mapped_column(server_default=text("0"), default=0)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
