"""Tenants (hospitals), branches, departments and hospital-level configuration."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import CheckConstraint, Index, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Archivable, AuthorTracking, Base, BigInteger, JSONB, LegacyId, PG_UUID, RecordVersion, TenantOwned,
    Timestamps, UUIDPrimaryKey, tenant_fk, tenant_unique,
)

TENANT_STATUSES = ("onboarding", "trial", "active", "suspended", "inactive", "archived")


class Tenant(UUIDPrimaryKey, Timestamps, AuthorTracking, RecordVersion, Base):
    __tablename__ = "tenants"
    __table_args__ = (
        CheckConstraint(f"status IN {TENANT_STATUSES}", name="status"),
        UniqueConstraint("tenant_code"),
        UniqueConstraint("hospital_code"),
        UniqueConstraint("subdomain"),
        UniqueConstraint("onboarding_key"),
    )

    tenant_code: Mapped[str]
    hospital_code: Mapped[str]
    name: Mapped[str]
    legal_name: Mapped[str | None]
    hospital_type: Mapped[str | None]
    registration_number: Mapped[str | None]
    gst_number: Mapped[str | None]
    contact_person: Mapped[str | None]
    primary_email: Mapped[str | None]
    primary_mobile: Mapped[str | None]
    alternate_mobile: Mapped[str | None]
    address_line: Mapped[str | None]
    city: Mapped[str | None]
    district: Mapped[str | None]
    state: Mapped[str | None]
    country: Mapped[str] = mapped_column(server_default="India", default="India")
    postal_code: Mapped[str | None]
    website: Mapped[str | None]
    subdomain: Mapped[str | None]
    time_zone: Mapped[str] = mapped_column(server_default="Asia/Kolkata", default="Asia/Kolkata")
    currency: Mapped[str] = mapped_column(server_default="INR", default="INR")
    status: Mapped[str] = mapped_column(server_default="onboarding", default="onboarding")
    status_reason: Mapped[str | None]
    onboarding_status: Mapped[str] = mapped_column(server_default="pending", default="pending")
    onboarding_step: Mapped[int] = mapped_column(server_default=text("1"), default=1)
    onboarding_key: Mapped[str | None]
    enabled_modules: Mapped[list[Any]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"), default=list)
    max_doctors: Mapped[int | None]
    max_staff: Mapped[int | None]
    max_branches: Mapped[int | None]
    max_monthly_scans: Mapped[int | None]
    max_storage_mb: Mapped[int | None]
    activated_at: Mapped[datetime | None]
    suspended_at: Mapped[datetime | None]
    archived_at: Mapped[datetime | None]


class TenantDomain(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    __tablename__ = "tenant_domains"
    __table_args__ = (UniqueConstraint("domain"), tenant_unique())

    domain: Mapped[str]
    is_primary: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    verification_token: Mapped[str | None]
    verified_at: Mapped[datetime | None]


class TenantBranding(TenantOwned, Timestamps, Base):
    __tablename__ = "tenant_branding"
    __table_args__ = (UniqueConstraint("tenant_id"),)

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()"))
    primary_color: Mapped[str] = mapped_column(server_default="#0e7490", default="#0e7490")
    accent_color: Mapped[str] = mapped_column(server_default="#0284c7", default="#0284c7")
    logo_file_id: Mapped[uuid.UUID | None]
    logo_url: Mapped[str | None]
    favicon_url: Mapped[str | None]
    report_header_html: Mapped[str | None]
    report_footer_html: Mapped[str | None]


class HospitalSettings(TenantOwned, Timestamps, RecordVersion, Base):
    """Hospital configuration. Keeps every column of the legacy ``settings`` table."""
    __tablename__ = "hospital_settings"
    __table_args__ = (UniqueConstraint("tenant_id"),)

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()"))
    company_name: Mapped[str | None]
    short_name: Mapped[str | None]
    registration_no: Mapped[str | None]
    tax_id: Mapped[str | None]
    comments: Mapped[str | None]
    inactive: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    street: Mapped[str | None]
    area: Mapped[str | None]
    area_po: Mapped[str | None]
    zip_code: Mapped[str | None]
    city: Mapped[str | None]
    state: Mapped[str | None]
    country: Mapped[str | None]
    phone: Mapped[str | None]
    mobile: Mapped[str | None]
    fax: Mapped[str | None]
    email: Mapped[str | None]
    id_mode: Mapped[str] = mapped_column(server_default="Auto ID", default="Auto ID")
    auto_start: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    auto_backup: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    centre_name: Mapped[str | None]
    date_format: Mapped[str | None]
    font: Mapped[str | None]
    font_size: Mapped[str | None]
    report_type: Mapped[str | None]
    normal_comments: Mapped[str | None]
    image_config: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    patient_visibility: Mapped[str] = mapped_column(server_default="hospital", default="hospital")  # hospital | branch
    extra: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)


class Branch(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, RecordVersion, Archivable, Base):
    __tablename__ = "branches"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("tenant_id", "branch_code"),
        CheckConstraint("status IN ('active', 'inactive')", name="status"),
    )

    branch_code: Mapped[str]
    name: Mapped[str]
    address_line: Mapped[str | None]
    city: Mapped[str | None]
    district: Mapped[str | None]
    state: Mapped[str | None]
    country: Mapped[str | None]
    postal_code: Mapped[str | None]
    phone: Mapped[str | None]
    email: Mapped[str | None]
    admin_membership_id: Mapped[uuid.UUID | None]
    working_hours: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)
    slot_minutes: Mapped[int] = mapped_column(server_default=text("20"), default=20)
    scan_types: Mapped[list[Any]] = mapped_column(
        JSONB, server_default=text("'[\"Adult Echo\", \"Fetal Echo\", \"Pediatric Echo\"]'::jsonb"),
        default=lambda: ["Adult Echo", "Fetal Echo", "Pediatric Echo"],
    )
    report_header: Mapped[str | None]
    report_footer: Mapped[str | None]
    billing_config: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)
    is_default: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    status: Mapped[str] = mapped_column(server_default="active", default="active")


class Department(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, Archivable, Base):
    __tablename__ = "departments"
    __table_args__ = (tenant_unique(), UniqueConstraint("tenant_id", "code"), tenant_fk("branch_id", "branches"))

    branch_id: Mapped[uuid.UUID | None]
    code: Mapped[str]
    name: Mapped[str]
    status: Mapped[str] = mapped_column(server_default="active", default="active")


class NumberingSequence(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    """Per-tenant (optionally per-branch) human-readable code generator.

    ``scope_key`` is ``'tenant'`` or a branch UUID so the unique constraint works
    without NULLs. Values are claimed with ``UPDATE ... RETURNING`` which takes a
    row lock, so concurrent requests never receive the same number.
    """
    __tablename__ = "numbering_sequences"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("tenant_id", "entity", "scope_key"),
        CheckConstraint("reset_policy IN ('never', 'yearly', 'financial_year', 'monthly')", name="reset_policy"),
        CheckConstraint("padding BETWEEN 1 AND 12", name="padding"),
    )

    entity: Mapped[str]  # patient | visit | scan | report | invoice | receipt | appointment
    scope_key: Mapped[str] = mapped_column(server_default="tenant", default="tenant")
    prefix: Mapped[str]
    padding: Mapped[int] = mapped_column(server_default=text("6"), default=6)
    format: Mapped[str] = mapped_column(server_default="{prefix}-{seq}", default="{prefix}-{seq}")
    reset_policy: Mapped[str] = mapped_column(server_default="never", default="never")
    fy_start_month: Mapped[int] = mapped_column(server_default=text("4"), default=4)
    current_period: Mapped[str] = mapped_column(server_default="", default="")
    current_value: Mapped[int] = mapped_column(BigInteger, server_default=text("0"), default=0)
    manual_allowed: Mapped[bool] = mapped_column(server_default=text("true"), default=True)


class LookupOption(UUIDPrimaryKey, TenantOwned, LegacyId, Base):
    __tablename__ = "lookup_options"
    __table_args__ = (tenant_unique(), UniqueConstraint("tenant_id", "category", "value"))

    category: Mapped[str]
    value: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class CustomOption(UUIDPrimaryKey, TenantOwned, LegacyId, Base):
    __tablename__ = "custom_options"
    __table_args__ = (tenant_unique(), UniqueConstraint("tenant_id", "field", "value"))

    field: Mapped[str]
    value: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class ZScoreReference(UUIDPrimaryKey, TenantOwned, LegacyId, Base):
    """Hospital-configured reference values. Values are entered by clinicians, never invented."""
    __tablename__ = "zscore_references"
    __table_args__ = (tenant_unique(), UniqueConstraint("tenant_id", "parameter_key"))

    parameter_key: Mapped[str]
    parameter_name: Mapped[str]
    mean: Mapped[float | None]
    standard_deviation: Mapped[float | None]
    unit: Mapped[str] = mapped_column(server_default="mm", default="mm")
    report_type: Mapped[str] = mapped_column(server_default="Fetal Echo", default="Fetal Echo")
    updated_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
