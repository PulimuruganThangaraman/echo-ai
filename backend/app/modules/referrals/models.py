"""Referral doctors and the hospitals or institutes they refer from."""
from __future__ import annotations

import uuid

from sqlalchemy import CheckConstraint, ForeignKey, Index, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Archivable, AuthorTracking, Base, LegacyId, RecordVersion, TenantOwned, Timestamps, UUIDPrimaryKey,
    tenant_fk, tenant_unique,
)


class ReferralInstitute(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, Archivable, Base):
    __tablename__ = "referral_institutes"
    __table_args__ = (tenant_unique(), Index("ix_referral_institutes_name", "tenant_id", func.lower(text("name"))))

    name: Mapped[str]
    institute_type: Mapped[str | None]  # hospital | clinic | lab
    address: Mapped[str | None]
    phone: Mapped[str | None]
    email: Mapped[str | None]
    status: Mapped[str] = mapped_column(server_default="active", default="active")


class ReferralDoctor(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, RecordVersion, Archivable, LegacyId, Base):
    __tablename__ = "referral_doctors"
    __table_args__ = (
        tenant_unique(),
        tenant_fk("institute_id", "referral_institutes"),
        CheckConstraint("status IN ('active', 'inactive')", name="status"),
        Index("ix_referral_doctors_name", "tenant_id", func.lower(text("name"))),
    )

    institute_id: Mapped[uuid.UUID | None]
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))  # set when the doctor gets portal access
    name: Mapped[str]
    entity_type: Mapped[str] = mapped_column(server_default="Doctor", default="Doctor")  # Doctor | Hospital
    qualification: Mapped[str | None]
    specialty: Mapped[str | None]
    designation: Mapped[str | None]
    hospital: Mapped[str | None]
    clinic_address: Mapped[str | None]
    phone: Mapped[str | None]
    email: Mapped[str | None]
    registration_number: Mapped[str | None]
    is_default: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    status: Mapped[str] = mapped_column(server_default="active", default="active")
