"""SaaS plans, subscriptions, feature entitlements and usage counters.

SaaS billing (hospital pays the platform) is kept apart from patient billing
(patient pays the hospital, see ``modules/billing``).
"""
from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import BigInteger, CheckConstraint, ForeignKey, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Base, JSONB, Money, PG_UUID, RecordVersion, TenantOwned, Timestamps, UUIDPrimaryKey, tenant_fk, tenant_unique,
)

SUBSCRIPTION_STATUSES = ("trial", "active", "pending_payment", "past_due", "grace_period", "suspended", "expired", "cancelled")


class SubscriptionPlan(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "subscription_plans"
    __table_args__ = (UniqueConstraint("code"),)

    code: Mapped[str]
    name: Mapped[str]
    description: Mapped[str | None]
    monthly_price: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    yearly_price: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    currency: Mapped[str] = mapped_column(server_default="INR", default="INR")
    trial_days: Mapped[int] = mapped_column(server_default=text("0"), default=0)
    max_branches: Mapped[int | None]
    max_doctors: Mapped[int | None]
    max_staff: Mapped[int | None]
    max_patients: Mapped[int | None]
    max_monthly_scans: Mapped[int | None]
    max_storage_mb: Mapped[int | None]
    is_active: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    is_public: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    sort_order: Mapped[int] = mapped_column(server_default=text("0"), default=0)


class FeatureFlag(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "feature_flags"
    __table_args__ = (UniqueConstraint("code"),)

    code: Mapped[str]
    name: Mapped[str]
    description: Mapped[str | None]
    default_enabled: Mapped[bool] = mapped_column(server_default=text("false"), default=False)


class PlanFeature(UUIDPrimaryKey, Base):
    __tablename__ = "plan_features"
    __table_args__ = (UniqueConstraint("plan_id", "feature_code"),)

    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("subscription_plans.id", ondelete="CASCADE"))
    feature_code: Mapped[str] = mapped_column(ForeignKey("feature_flags.code"))
    enabled: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    limit_value: Mapped[int | None]


class TenantFeatureOverride(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    __tablename__ = "tenant_feature_overrides"
    __table_args__ = (tenant_unique(), UniqueConstraint("tenant_id", "feature_code"))

    feature_code: Mapped[str] = mapped_column(ForeignKey("feature_flags.code"))
    enabled: Mapped[bool]
    limit_value: Mapped[int | None]
    reason: Mapped[str | None]
    expires_at: Mapped[datetime | None]


class TenantSubscription(UUIDPrimaryKey, TenantOwned, Timestamps, RecordVersion, Base):
    __tablename__ = "tenant_subscriptions"
    __table_args__ = (
        tenant_unique(),
        CheckConstraint(f"status IN {SUBSCRIPTION_STATUSES}", name="status"),
        CheckConstraint("billing_cycle IN ('monthly', 'yearly', 'custom')", name="billing_cycle"),
    )

    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("subscription_plans.id"))
    status: Mapped[str]
    billing_cycle: Mapped[str] = mapped_column(server_default="monthly", default="monthly")
    trial_start: Mapped[date | None]
    trial_end: Mapped[date | None]
    current_period_start: Mapped[date | None]
    current_period_end: Mapped[date | None]
    grace_until: Mapped[date | None]
    cancel_at_period_end: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    cancelled_at: Mapped[datetime | None]
    price: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    discount_percent: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    auto_renew: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    provider: Mapped[str | None]
    provider_subscription_id: Mapped[str | None]
    is_current: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    notes: Mapped[str | None]


class SubscriptionInvoice(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    __tablename__ = "subscription_invoices"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("invoice_number"),
        tenant_fk("subscription_id", "tenant_subscriptions"),
        CheckConstraint("total >= 0", name="total_non_negative"),
        CheckConstraint("status IN ('draft', 'issued', 'paid', 'void', 'overdue')", name="status"),
    )

    subscription_id: Mapped[uuid.UUID]
    invoice_number: Mapped[str]
    period_start: Mapped[date | None]
    period_end: Mapped[date | None]
    amount: Mapped[Decimal] = mapped_column(Money)
    discount: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    tax: Mapped[Decimal] = mapped_column(Money, server_default=text("0"), default=Decimal("0"))
    total: Mapped[Decimal] = mapped_column(Money)
    currency: Mapped[str] = mapped_column(server_default="INR", default="INR")
    status: Mapped[str] = mapped_column(server_default="issued", default="issued")
    issued_at: Mapped[datetime | None]
    due_at: Mapped[datetime | None]
    paid_at: Mapped[datetime | None]


class SubscriptionPayment(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    __tablename__ = "subscription_payments"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("provider", "provider_payment_id"),
        tenant_fk("invoice_id", "subscription_invoices"),
        CheckConstraint("amount >= 0", name="amount_non_negative"),
    )

    invoice_id: Mapped[uuid.UUID | None]
    provider: Mapped[str]
    provider_order_id: Mapped[str | None]
    provider_payment_id: Mapped[str | None]
    amount: Mapped[Decimal] = mapped_column(Money)
    currency: Mapped[str] = mapped_column(server_default="INR", default="INR")
    status: Mapped[str]  # created | captured | failed | refunded
    paid_at: Mapped[datetime | None]
    failure_reason: Mapped[str | None]


class PaymentWebhookEvent(UUIDPrimaryKey, Base):
    """Every provider webhook is stored once (unique event id) so retries are idempotent."""
    __tablename__ = "payment_webhook_events"
    __table_args__ = (UniqueConstraint("provider", "event_id"),)

    provider: Mapped[str]
    event_id: Mapped[str]
    event_type: Mapped[str]
    signature_valid: Mapped[bool]
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB)
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("tenants.id"))
    processed_at: Mapped[datetime | None]
    processing_error: Mapped[str | None]
    received_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class UsageCounter(UUIDPrimaryKey, TenantOwned, Base):
    """Aggregate counts per tenant. Platform dashboards read these instead of patient tables.

    ``period`` is ``'total'`` for running totals or ``YYYY-MM`` for monthly counts.
    Maintained by database triggers on the clinical tables.
    """
    __tablename__ = "usage_counters"
    __table_args__ = (tenant_unique(), UniqueConstraint("tenant_id", "metric", "period"))

    metric: Mapped[str]
    period: Mapped[str]
    value: Mapped[int] = mapped_column(BigInteger, server_default=text("0"), default=0)
    updated_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
