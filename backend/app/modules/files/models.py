"""Private file storage metadata (scan images, videos, documents, generated reports).

One table covers what the design calls ``scan_images`` and
``patient_documents``; ``kind`` distinguishes them. Objects live under
``tenants/{tenant}/branches/{branch}/patients/{patient}/visits/{visit}/scans/{scan}/{kind}s/``
and are only reachable through short-lived signed URLs issued after a
permission check.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, Index, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Archivable, AuthorTracking, Base, LegacyId, TenantOwned, Timestamps, UUIDPrimaryKey, tenant_fk, tenant_unique,
)

FILE_KINDS = ("image", "video", "document", "report", "logo", "signature", "dicom")


class StoredFile(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, Archivable, LegacyId, Base):
    __tablename__ = "stored_files"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("storage_key"),
        tenant_fk("branch_id", "branches"),
        tenant_fk("patient_id", "patients"),
        tenant_fk("visit_id", "visits"),
        tenant_fk("scan_id", "echo_scans"),
        CheckConstraint(f"kind IN {FILE_KINDS}", name="kind"),
        CheckConstraint("size_bytes >= 0", name="size"),
        CheckConstraint("malware_status IN ('pending', 'clean', 'infected', 'skipped', 'error')", name="malware_status"),
        Index("ix_stored_files_tenant_patient", "tenant_id", "patient_id"),
        Index("ix_stored_files_tenant_scan", "tenant_id", "scan_id"),
    )

    branch_id: Mapped[uuid.UUID | None]
    patient_id: Mapped[uuid.UUID | None]
    visit_id: Mapped[uuid.UUID | None]
    scan_id: Mapped[uuid.UUID | None]
    kind: Mapped[str]
    storage_backend: Mapped[str]
    storage_key: Mapped[str]
    original_name: Mapped[str]
    content_type: Mapped[str]
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    sha256: Mapped[str]
    caption: Mapped[str | None]
    source_type: Mapped[str] = mapped_column(server_default="local", default="local")
    malware_status: Mapped[str] = mapped_column(server_default="pending", default="pending")
    status: Mapped[str] = mapped_column(server_default="ready", default="ready")
    uploaded_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
