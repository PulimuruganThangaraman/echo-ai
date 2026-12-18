"""Hospital patient billing. Money is NUMERIC(12,2); never float."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, Index, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Archivable, AuthorTracking, Base, Money, RecordVersion, TenantOwned, Timestamps, UUIDPrimaryKey,
    tenant_fk, tenant_unique,
)


class ServiceCatalog(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, Archivable, Base):
    __tablename__ = "service_catalog"
    __table_args__ = (tenant_unique(), UniqueConstraint("tenant_id", "code"))

    code: Mapped[str]
    name: Mapped[str]
    category: Mapped[str]  # scan | consultation | other
    scan_type: Mapped[str | None]
    is_active: Mapped[bool] = mapped_column(server_default=text("true"), default=True)


class ServicePrice(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    __tablename__ = "service_prices"
    __table_args__ = (
        tenant_unique(),
        tenant_fk("service_id", "service_catalog"),
        tenant_fk("branch_id", "branches"),
        CheckConstraint("price >= 0", name="price"),
        CheckConstraint("tax_percent >= 0 AND tax_percent <= 100", name="tax"),
    )

    service_id: Mapped[uuid.UUID]
    branch_id: Mapped[uuid.UUID | None]
    price: Mapped[Decimal] = mapped_column(Money)
    tax_percent: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    effective_from: Mapped[date]
    effective_to: Mapped[date | None]


class PatientInvoice(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, RecordVersion, Base):
    __tablename__ = "patient_invoices"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("tenant_id", "invoice_number"),
        tenant_fk("branch_id", "branches"),
        tenant_fk("patient_id", "patients"),
        tenant_fk("visit_id", "visits"),
        CheckConstraint("status IN ('draft', 'issued', 'partially_paid', 'paid', 'void', 'refunded')", name="status"),
        CheckConstraint("total >= 0 AND paid_amount >= 0 AND balance >= 0", name="amounts"),
        Index("ix_patient_invoices_tenant_date", "tenant_id", "invoice_date"),
    )

    invoice_number: Mapped[str]
    branch_id: Mapped[uuid.UUID | None]
    patient_id: Mapped[uuid.UUID]
    visit_id: Mapped[uuid.UUID | None]
    invoice_date: Mapped[date]
    subtotal: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    discount: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    tax: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    total: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    paid_amount: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    balance: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    status: Mapped[str] = mapped_column(server_default="issued", default="issued")
    notes: Mapped[str | None]


class InvoiceItem(UUIDPrimaryKey, TenantOwned, Base):
    __tablename__ = "invoice_items"
    __table_args__ = (
        tenant_unique(),
        tenant_fk("invoice_id", "patient_invoices"),
        tenant_fk("service_id", "service_catalog"),
        CheckConstraint("quantity > 0", name="quantity"),
    )

    invoice_id: Mapped[uuid.UUID]
    service_id: Mapped[uuid.UUID | None]
    description: Mapped[str]
    quantity: Mapped[int] = mapped_column(server_default=text("1"), default=1)
    unit_price: Mapped[Decimal] = mapped_column(Money)
    discount: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    tax_percent: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    line_total: Mapped[Decimal] = mapped_column(Money)


class PatientPayment(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, Base):
    __tablename__ = "patient_payments"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("tenant_id", "receipt_number"),
        tenant_fk("invoice_id", "patient_invoices"),
        CheckConstraint("amount > 0", name="amount"),
        CheckConstraint("method IN ('cash', 'upi', 'card', 'online', 'bank_transfer', 'other')", name="method"),
        CheckConstraint("status IN ('completed', 'pending', 'failed', 'refunded', 'partially_refunded')", name="status"),
    )

    invoice_id: Mapped[uuid.UUID]
    receipt_number: Mapped[str]
    amount: Mapped[Decimal] = mapped_column(Money)
    method: Mapped[str]
    reference: Mapped[str | None]
    status: Mapped[str] = mapped_column(server_default="completed", default="completed")
    paid_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class Refund(UUIDPrimaryKey, TenantOwned, Timestamps, AuthorTracking, Base):
    __tablename__ = "refunds"
    __table_args__ = (tenant_unique(), tenant_fk("payment_id", "patient_payments"), CheckConstraint("amount > 0", name="amount"))

    payment_id: Mapped[uuid.UUID]
    amount: Mapped[Decimal] = mapped_column(Money)
    reason: Mapped[str]
    refunded_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
