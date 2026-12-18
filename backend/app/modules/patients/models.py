"""Patients, their contacts and consent records.

All demographic fields of the legacy ``patients`` table are kept. Aadhaar is
treated as restricted: it is stored encrypted, indexed with a keyed hash for
duplicate detection, and displayed masked.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import CheckConstraint, Index, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Archivable, AuthorTracking, Base, JSONB, LegacyId, RecordVersion, TenantOwned, Timestamps,
    UUIDPrimaryKey, tenant_fk, tenant_unique,
)

PATIENT_STATUSES = ("active", "inactive", "deceased", "merged", "archived")


class Patient(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, RecordVersion, Archivable, LegacyId, Base):
    __tablename__ = "patients"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("tenant_id", "patient_code"),
        tenant_fk("branch_id", "branches"),
        tenant_fk("referral_doctor_id", "referral_doctors"),
        tenant_fk("referral_institute_id", "referral_institutes"),
        tenant_fk("assigned_doctor_id", "doctors"),
        tenant_fk("merged_into_id", "patients"),
        CheckConstraint(f"status IN {PATIENT_STATUSES}", name="status"),
        Index("ix_patients_tenant_mobile", "tenant_id", "mobile"),
        Index("ix_patients_tenant_name", "tenant_id", func.lower(text("first_name")), func.lower(text("last_name"))),
        Index("ix_patients_tenant_dob", "tenant_id", "dob"),
        Index("ix_patients_tenant_aadhaar_index", "tenant_id", "aadhaar_blind_index"),
        Index("ix_patients_tenant_created", "tenant_id", "created_at"),
    )

    branch_id: Mapped[uuid.UUID | None]
    patient_code: Mapped[str]
    code_source: Mapped[str] = mapped_column(server_default="auto", default="auto")  # auto | manual | legacy
    salutation: Mapped[str | None]
    first_name: Mapped[str]
    middle_name: Mapped[str | None]
    last_name: Mapped[str | None]
    gender: Mapped[str | None]
    age: Mapped[int | None]
    age_unit: Mapped[str] = mapped_column(server_default="Years", default="Years")
    dob: Mapped[date | None]
    marital_status: Mapped[str | None]
    ethnic_origin: Mapped[str | None]
    blood_group: Mapped[str | None]
    occupation: Mapped[str | None]
    religion: Mapped[str | None]
    nationality: Mapped[str | None]
    mobile: Mapped[str | None]
    alternate_mobile: Mapped[str | None]
    phone1: Mapped[str | None]
    phone2: Mapped[str | None]
    fax: Mapped[str | None]
    email: Mapped[str | None]
    street: Mapped[str | None]
    area: Mapped[str | None]
    area_po: Mapped[str | None]
    taluk: Mapped[str | None]
    city: Mapped[str | None]
    state: Mapped[str | None]
    country: Mapped[str | None] = mapped_column(server_default="India", default="India")
    zip_code: Mapped[str | None]
    aadhaar_encrypted: Mapped[str | None]
    aadhaar_blind_index: Mapped[str | None]
    aadhaar_last4: Mapped[str | None]
    abha_number: Mapped[str | None]
    family_doctor: Mapped[str | None]
    emergency_contact_name: Mapped[str | None]
    emergency_contact_phone: Mapped[str | None]
    emergency_contact_relation: Mapped[str | None]
    referred_by: Mapped[str | None]
    referral_doctor_id: Mapped[uuid.UUID | None]
    referral_institute_id: Mapped[uuid.UUID | None]
    assigned_doctor_id: Mapped[uuid.UUID | None]
    registration_date: Mapped[date | None]
    last_visit_date: Mapped[date | None]
    status: Mapped[str] = mapped_column(server_default="active", default="active")
    communication_preferences: Mapped[dict[str, Any]] = mapped_column(
        JSONB, server_default=text("'{\"sms\": true, \"email\": true, \"whatsapp\": false}'::jsonb"),
        default=lambda: {"sms": True, "email": True, "whatsapp": False},
    )
    merged_into_id: Mapped[uuid.UUID | None]
    extra: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)


class PatientContact(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    __tablename__ = "patient_contacts"
    __table_args__ = (tenant_unique(), tenant_fk("patient_id", "patients"))

    patient_id: Mapped[uuid.UUID]
    contact_type: Mapped[str]  # emergency | guardian | spouse | other
    name: Mapped[str]
    relation: Mapped[str | None]
    phone: Mapped[str | None]
    email: Mapped[str | None]
    is_primary: Mapped[bool] = mapped_column(server_default=text("false"), default=False)


class PatientConsent(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, Base):
    __tablename__ = "patient_consents"
    __table_args__ = (tenant_unique(), tenant_fk("patient_id", "patients"), tenant_fk("document_file_id", "stored_files"))

    patient_id: Mapped[uuid.UUID]
    consent_type: Mapped[str]  # data_processing | communication_sms | communication_whatsapp | procedure | research
    granted: Mapped[bool]
    granted_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]
    method: Mapped[str | None]  # verbal | written | digital
    notes: Mapped[str | None]
    document_file_id: Mapped[uuid.UUID | None]
