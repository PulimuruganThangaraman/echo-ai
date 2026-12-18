"""Feature entitlements and plan limits, enforced on the backend."""
from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.exceptions import FeatureNotAvailable, LimitExceeded
from app.database.session import DbContext, db_session
from app.modules.subscriptions.models import (
    FeatureFlag, PlanFeature, SubscriptionPlan, TenantFeatureOverride, TenantSubscription,
)
from app.modules.tenants.models import Tenant


def _feature_enabled(db: Session, tenant_id: uuid.UUID, feature_code: str) -> bool:
    override = db.scalars(select(TenantFeatureOverride).where(TenantFeatureOverride.tenant_id == tenant_id,
                                                              TenantFeatureOverride.feature_code == feature_code)).first()
    if override is not None and (override.expires_at is None or override.expires_at.date() >= date.today()):
        return override.enabled
    sub = db.scalars(select(TenantSubscription).where(TenantSubscription.tenant_id == tenant_id,
                                                      TenantSubscription.is_current.is_(True))).first()
    if sub is not None:
        pf = db.scalars(select(PlanFeature).where(PlanFeature.plan_id == sub.plan_id, PlanFeature.feature_code == feature_code)).first()
        if pf is not None:
            return pf.enabled
    flag = db.scalars(select(FeatureFlag).where(FeatureFlag.code == feature_code)).first()
    return bool(flag and flag.default_enabled)


def feature_enabled(tenant_id: uuid.UUID, feature_code: str, db: Session | None = None) -> bool:
    if db is not None:
        return _feature_enabled(db, tenant_id, feature_code)
    with db_session(DbContext(tenant_id=tenant_id)) as s:
        return _feature_enabled(s, tenant_id, feature_code)


def require_scan_type(db: Session, tenant_id: uuid.UUID, scan_type: str) -> None:
    code = {"Adult Echo": "adult_echo", "Fetal Echo": "fetal_echo", "Pediatric Echo": "pediatric_echo"}.get(scan_type)
    if code and not _feature_enabled(db, tenant_id, code):
        raise FeatureNotAvailable(f"{scan_type} is not included in your hospital's plan.", details={"feature": code})


def usage(db: Session, tenant_id: uuid.UUID, metric: str, period: str = "total") -> int:
    return int(db.execute(text("SELECT value FROM usage_counters WHERE tenant_id = :t AND metric = :m AND period = :p"),
                          {"t": tenant_id, "m": metric, "p": period}).scalar() or 0)


def _limit(db: Session, tenant_id: uuid.UUID, attr: str) -> int | None:
    tenant = db.get(Tenant, tenant_id)
    value = getattr(tenant, attr, None) if tenant else None
    if value is not None:
        return value
    sub = db.scalars(select(TenantSubscription).where(TenantSubscription.tenant_id == tenant_id,
                                                      TenantSubscription.is_current.is_(True))).first()
    if sub is None:
        return None
    plan = db.get(SubscriptionPlan, sub.plan_id)
    return getattr(plan, attr, None)


def enforce_limit(db: Session, tenant_id: uuid.UUID, kind: str) -> None:
    """Raise LimitExceeded before creating a record that would exceed the plan."""
    if kind == "scan":
        limit = _limit(db, tenant_id, "max_monthly_scans")
        used = usage(db, tenant_id, "scans", date.today().strftime("%Y-%m"))
        label = "scans per month"
    elif kind == "branch":
        limit, used, label = _limit(db, tenant_id, "max_branches"), usage(db, tenant_id, "branches"), "branches"
    elif kind == "doctor":
        limit, used, label = _limit(db, tenant_id, "max_doctors"), usage(db, tenant_id, "doctors"), "doctors"
    elif kind == "staff":
        limit, used, label = _limit(db, tenant_id, "max_staff"), usage(db, tenant_id, "memberships"), "staff accounts"
    elif kind == "patient":
        limit, used, label = _limit(db, tenant_id, "max_patients"), usage(db, tenant_id, "patients"), "patients"
    elif kind == "storage":
        limit_mb = _limit(db, tenant_id, "max_storage_mb")
        limit = limit_mb * 1024 * 1024 if limit_mb is not None else None
        used, label = usage(db, tenant_id, "storage_bytes"), "MB of storage"
    else:
        return
    if limit is not None and used >= limit:
        shown = limit // (1024 * 1024) if kind == "storage" else limit
        raise LimitExceeded(f"Your plan allows {shown} {label}. Upgrade the plan to add more.",
                            details={"limit": shown, "kind": kind})
