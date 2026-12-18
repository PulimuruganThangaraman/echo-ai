"""Super Admin operations. Runs with ``app.platform = 'on'``, which exposes tenant
metadata, subscriptions and aggregate usage counters, but never clinical rows."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.exceptions import AppError, NotFound
from app.core.security import hash_token, new_opaque_token, utcnow
from app.core.tenancy import RequestContext
from app.database.session import DbContext, db_session, set_context
from app.modules.audit import service as audit
from app.modules.audit.models import AuditLog
from app.modules.auth.models import MembershipRole, Role, TenantMembership, User, UserInvitation
from app.modules.subscriptions.models import SubscriptionInvoice, SubscriptionPlan, TenantSubscription, UsageCounter
from app.modules.tenants.models import Branch, Tenant
from app.modules.tenants.provisioning import OnboardingRequest, provision_tenant
from app.services.email import send_email

EDITABLE_TENANT_FIELDS = {
    "name", "legal_name", "hospital_type", "registration_number", "gst_number", "contact_person", "primary_email",
    "primary_mobile", "alternate_mobile", "address_line", "city", "district", "state", "country", "postal_code",
    "website", "time_zone", "currency", "max_doctors", "max_staff", "max_branches", "max_monthly_scans",
    "max_storage_mb", "enabled_modules",
}


def platform_db(ctx: RequestContext, tenant_id: uuid.UUID | None = None):
    return db_session(DbContext(user_id=ctx.user_id, platform=True, tenant_id=tenant_id))


def _usage_map(db: Session, tenant_ids: list[uuid.UUID] | None = None) -> dict[uuid.UUID, dict[str, int]]:
    q = select(UsageCounter.tenant_id, UsageCounter.metric, UsageCounter.period, UsageCounter.value)
    if tenant_ids is not None:
        q = q.where(UsageCounter.tenant_id.in_(tenant_ids))
    out: dict[uuid.UUID, dict[str, int]] = {}
    month = date.today().strftime("%Y-%m")
    for tid, metric, period, value in db.execute(q):
        bucket = out.setdefault(tid, {})
        if period == "total":
            bucket[metric] = int(value)
        elif period == month:
            bucket[f"{metric}_this_month"] = int(value)
    return out


def _monthly_value(sub: TenantSubscription) -> Decimal:
    price = Decimal(sub.price or 0) * (Decimal(1) - Decimal(sub.discount_percent or 0) / Decimal(100))
    return (price / Decimal(12)) if sub.billing_cycle == "yearly" else price


def dashboard(ctx: RequestContext) -> dict[str, Any]:
    with platform_db(ctx) as db:
        status_counts = dict(db.execute(select(Tenant.status, func.count()).group_by(Tenant.status)).all())
        subs = db.scalars(select(TenantSubscription).where(TenantSubscription.is_current.is_(True))).all()
        sub_counts: dict[str, int] = {}
        for s in subs:
            sub_counts[s.status] = sub_counts.get(s.status, 0) + 1
        mrr = sum((_monthly_value(s) for s in subs if s.status in ("active", "past_due", "grace_period")), Decimal(0))
        today = date.today()
        upcoming = [s for s in subs if s.current_period_end and today <= s.current_period_end <= today + timedelta(days=30)]
        outstanding = db.scalar(select(func.coalesce(func.sum(SubscriptionInvoice.total), 0))
                                .where(SubscriptionInvoice.status.in_(("issued", "overdue")))) or Decimal(0)
        usage = _usage_map(db)
        totals: dict[str, int] = {}
        for bucket in usage.values():
            for metric, value in bucket.items():
                totals[metric] = totals.get(metric, 0) + value
        recent = db.scalars(select(Tenant).order_by(Tenant.created_at.desc()).limit(5)).all()
        growth = db.execute(text("""
            SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month, count(*)
            FROM tenants WHERE created_at > now() - interval '12 months' GROUP BY 1 ORDER BY 1
        """)).all()
        scan_trend = db.execute(text("""
            SELECT period, sum(value) FROM usage_counters
            WHERE metric = 'scans' AND period <> 'total' AND period >= to_char(now() - interval '12 months', 'YYYY-MM')
            GROUP BY period ORDER BY period
        """)).all()
        return {
            "hospitals": {
                "total": sum(status_counts.values()),
                "active": status_counts.get("active", 0),
                "trial": status_counts.get("trial", 0),
                "suspended": status_counts.get("suspended", 0),
                "inactive": status_counts.get("inactive", 0) + status_counts.get("archived", 0),
                "by_status": status_counts,
            },
            "subscriptions": {"by_status": sub_counts, "expired": sub_counts.get("expired", 0),
                              "upcoming_renewals": len(upcoming)},
            # Revenue is billing data: only roles with platform.billing.view get it
            # (support_admin has dashboard access but not billing).
            "revenue": ({"mrr": str(mrr.quantize(Decimal("0.01"))), "arr": str((mrr * 12).quantize(Decimal("0.01"))),
                         "outstanding": str(Decimal(outstanding).quantize(Decimal("0.01"))), "currency": "INR"}
                        if "platform.billing.view" in ctx.platform_permissions else None),
            "usage": {
                "branches": totals.get("branches", 0), "doctors": totals.get("doctors", 0),
                "staff": totals.get("memberships", 0), "patients": totals.get("patients", 0),
                "scans": totals.get("scans", 0), "adult_echo": totals.get("scans_adult_echo", 0),
                "fetal_echo": totals.get("scans_fetal_echo", 0), "pediatric_echo": totals.get("scans_pediatric_echo", 0),
                "scans_this_month": totals.get("scans_this_month", 0), "storage_bytes": totals.get("storage_bytes", 0),
                "reports": totals.get("reports", 0),
            },
            "recent_hospitals": [_tenant_summary(t, usage.get(t.id, {})) for t in recent],
            "tenant_growth": [{"month": m, "count": c} for m, c in growth],
            "scan_trend": [{"month": m, "count": int(c)} for m, c in scan_trend],
        }


def _tenant_summary(t: Tenant, usage: dict[str, int] | None = None, sub: TenantSubscription | None = None,
                    plan: SubscriptionPlan | None = None) -> dict[str, Any]:
    usage = usage or {}
    return {
        "id": str(t.id), "tenant_code": t.tenant_code, "hospital_code": t.hospital_code, "name": t.name,
        "city": t.city, "state": t.state, "status": t.status, "onboarding_status": t.onboarding_status,
        "primary_email": t.primary_email, "created_at": t.created_at.isoformat() if t.created_at else None,
        "plan": plan.name if plan else None, "plan_code": plan.code if plan else None,
        "subscription_status": sub.status if sub else None,
        "subscription_end": sub.current_period_end.isoformat() if sub and sub.current_period_end else None,
        "usage": {"patients": usage.get("patients", 0), "scans": usage.get("scans", 0), "branches": usage.get("branches", 0),
                  "doctors": usage.get("doctors", 0), "staff": usage.get("memberships", 0),
                  "storage_bytes": usage.get("storage_bytes", 0), "scans_this_month": usage.get("scans_this_month", 0)},
    }


def list_tenants(ctx: RequestContext, *, status: str | None, search: str | None, page: int, page_size: int) -> dict[str, Any]:
    with platform_db(ctx) as db:
        q = select(Tenant)
        if status:
            q = q.where(Tenant.status == status)
        if search:
            like = f"%{search.lower()}%"
            q = q.where(or_(func.lower(Tenant.name).like(like), func.lower(Tenant.tenant_code).like(like),
                            func.lower(Tenant.hospital_code).like(like), func.lower(Tenant.city).like(like)))
        total = db.scalar(select(func.count()).select_from(q.subquery()))
        rows = db.scalars(q.order_by(Tenant.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
        ids = [t.id for t in rows]
        usage = _usage_map(db, ids)
        subs = {s.tenant_id: s for s in db.scalars(select(TenantSubscription).where(
            TenantSubscription.tenant_id.in_(ids), TenantSubscription.is_current.is_(True)))} if ids else {}
        plans = {p.id: p for p in db.scalars(select(SubscriptionPlan))}
        items = [_tenant_summary(t, usage.get(t.id), subs.get(t.id), plans.get(subs[t.id].plan_id) if t.id in subs else None)
                 for t in rows]
        return {"items": items, "total": total, "page": page, "page_size": page_size}


def get_tenant(ctx: RequestContext, tenant_id: uuid.UUID) -> dict[str, Any]:
    with platform_db(ctx) as db:
        t = db.get(Tenant, tenant_id)
        if t is None:
            raise NotFound("Hospital not found.")
        sub = db.scalars(select(TenantSubscription).where(TenantSubscription.tenant_id == tenant_id,
                                                          TenantSubscription.is_current.is_(True))).first()
        plan = db.get(SubscriptionPlan, sub.plan_id) if sub else None
        data = _tenant_summary(t, _usage_map(db, [tenant_id]).get(tenant_id), sub, plan)
        data.update({k: getattr(t, k) for k in EDITABLE_TENANT_FIELDS})
        data["subdomain"] = t.subdomain
        data["status_reason"] = t.status_reason
        admins = db.execute(
            select(User.id, User.full_name, User.email, TenantMembership.status, User.last_login_at)
            .join(TenantMembership, TenantMembership.user_id == User.id)
            .join(MembershipRole, MembershipRole.membership_id == TenantMembership.id)
            .join(Role, Role.id == MembershipRole.role_id)
            .where(TenantMembership.tenant_id == tenant_id, Role.code == "hospital_admin")).all()
        data["administrators"] = [{"user_id": str(a.id), "name": a.full_name, "email": a.email, "status": a.status,
                                   "last_login_at": a.last_login_at.isoformat() if a.last_login_at else None} for a in admins]
        data["branches"] = [{"id": str(b.id), "code": b.branch_code, "name": b.name, "status": b.status}
                            for b in db.scalars(select(Branch).where(Branch.tenant_id == tenant_id).order_by(Branch.branch_code))]
        data["subscription"] = None if not sub else {
            "id": str(sub.id), "status": sub.status, "plan_code": plan.code if plan else None, "billing_cycle": sub.billing_cycle,
            "trial_end": sub.trial_end.isoformat() if sub.trial_end else None,
            "current_period_end": sub.current_period_end.isoformat() if sub.current_period_end else None,
            "price": str(sub.price)}
        return data


def onboard(ctx: RequestContext, req: OnboardingRequest) -> dict[str, Any]:
    with platform_db(ctx) as db:
        result = provision_tenant(db, req, actor_user_id=ctx.user_id)
        audit.record(db, action="platform.tenant_created", module="platform", ctx=ctx, tenant_id=None,
                     entity_type="tenant", entity_id=result.tenant_id, new_values={"tenant_code": result.tenant_code})
    if result.created and result.invitation_token:
        link = f"{get_settings().frontend_url}/accept-invitation?token={result.invitation_token}"
        send_email(req.admin_email, f"Your Echo AI workspace for {req.name} is ready",
                   f"Hello {req.admin_name},\n\nYour hospital workspace has been created.\n"
                   f"Set your password and sign in: {link}\n\nThis link expires in 7 days.")
    return {"tenant_id": str(result.tenant_id), "tenant_code": result.tenant_code, "hospital_code": result.hospital_code,
            "branch_id": str(result.branch_id) if result.branch_id else None, "created": result.created,
            "admin_user_id": str(result.admin_user_id) if result.admin_user_id else None}


def update_tenant(ctx: RequestContext, tenant_id: uuid.UUID, changes: dict[str, Any]) -> dict[str, Any]:
    unknown = set(changes) - EDITABLE_TENANT_FIELDS
    if unknown:
        raise AppError(f"Cannot change: {', '.join(sorted(unknown))}", code="field_not_editable", status_code=422)
    with platform_db(ctx) as db:
        t = db.get(Tenant, tenant_id)
        if t is None:
            raise NotFound("Hospital not found.")
        old = {k: getattr(t, k) for k in changes}
        for k, v in changes.items():
            setattr(t, k, v)
        changed, o, n = audit.diff(old, changes)
        audit.record(db, action="platform.tenant_updated", module="platform", ctx=ctx, tenant_id=None,
                     entity_type="tenant", entity_id=tenant_id, changed_fields=changed, old_values=o, new_values=n)
    return get_tenant(ctx, tenant_id)


def set_status(ctx: RequestContext, tenant_id: uuid.UUID, status: str, reason: str | None) -> dict[str, Any]:
    allowed = {"suspend": "suspended", "activate": "active", "archive": "archived", "deactivate": "inactive"}
    if status not in allowed:
        raise AppError("Unknown action.", code="invalid_action")
    new_status = allowed[status]
    with platform_db(ctx) as db:
        t = db.get(Tenant, tenant_id)
        if t is None:
            raise NotFound("Hospital not found.")
        old = t.status
        if new_status == "active":
            sub = db.scalars(select(TenantSubscription).where(TenantSubscription.tenant_id == tenant_id,
                                                              TenantSubscription.is_current.is_(True))).first()
            if sub and sub.status == "trial":
                new_status = "trial"
        t.status, t.status_reason = new_status, reason
        now = utcnow()
        if new_status == "suspended":
            t.suspended_at = now
        if new_status == "archived":
            t.archived_at = now
        audit.record(db, action=f"platform.tenant_{status}", module="platform", ctx=ctx, tenant_id=None,
                     entity_type="tenant", entity_id=tenant_id, changed_fields=["status"],
                     old_values={"status": old}, new_values={"status": new_status, "reason": reason})
    return get_tenant(ctx, tenant_id)


def resend_admin_invitation(ctx: RequestContext, tenant_id: uuid.UUID) -> dict[str, Any]:
    with platform_db(ctx, tenant_id=tenant_id) as db:
        inv = db.scalars(select(UserInvitation).where(UserInvitation.tenant_id == tenant_id,
                                                      UserInvitation.role_codes.contains(["hospital_admin"]))
                         .order_by(UserInvitation.created_at.desc())).first()
        if inv is None:
            raise NotFound("No administrator invitation exists for this hospital.")
        if inv.status == "accepted":
            raise AppError("The administrator has already accepted. Use password reset instead.", code="already_accepted")
        raw = f"{tenant_id}.{new_opaque_token()}"
        inv.token_hash, inv.status = hash_token(raw), "pending"
        inv.expires_at = utcnow() + timedelta(days=7)
        tenant = db.get(Tenant, tenant_id)
        audit.record(db, action="platform.admin_invitation_resent", module="platform", ctx=ctx, tenant_id=None,
                     entity_type="tenant", entity_id=tenant_id)
        email = inv.email
    send_email(email, f"Your Echo AI workspace for {tenant.name}",
               f"Set your password and sign in: {get_settings().frontend_url}/accept-invitation?token={raw}")
    return {"email": email}


def change_subscription(ctx: RequestContext, tenant_id: uuid.UUID, *, plan_code: str | None, status: str | None,
                        billing_cycle: str | None, period_end: date | None, extend_trial_days: int | None) -> dict[str, Any]:
    with platform_db(ctx, tenant_id=tenant_id) as db:
        sub = db.scalars(select(TenantSubscription).where(TenantSubscription.tenant_id == tenant_id,
                                                          TenantSubscription.is_current.is_(True))).first()
        if sub is None:
            raise NotFound("This hospital has no subscription.")
        old = {"plan_id": str(sub.plan_id), "status": sub.status, "period_end": sub.current_period_end}
        if plan_code:
            plan = db.scalars(select(SubscriptionPlan).where(SubscriptionPlan.code == plan_code)).first()
            if plan is None:
                raise NotFound("Plan not found.")
            # Plan changes start a new subscription row so history is preserved.
            sub.is_current = False
            db.flush()
            cycle = billing_cycle or sub.billing_cycle
            new = TenantSubscription(tenant_id=tenant_id, plan_id=plan.id, status=status or "active", billing_cycle=cycle,
                                     current_period_start=date.today(),
                                     current_period_end=period_end or date.today() + timedelta(days=365 if cycle == "yearly" else 30),
                                     price=plan.yearly_price if cycle == "yearly" else plan.monthly_price)
            db.add(new)
            sub = new
        else:
            if status:
                sub.status = status
            if billing_cycle:
                sub.billing_cycle = billing_cycle
            if period_end:
                sub.current_period_end = period_end
            if extend_trial_days:
                sub.trial_end = (sub.trial_end or date.today()) + timedelta(days=extend_trial_days)
                sub.current_period_end = max(sub.current_period_end or date.today(), sub.trial_end)
                sub.status = "trial"
        db.flush()
        audit.record(db, action="platform.subscription_changed", module="subscriptions", ctx=ctx, tenant_id=None,
                     entity_type="tenant", entity_id=tenant_id, old_values=old,
                     new_values={"plan_id": str(sub.plan_id), "status": sub.status, "period_end": sub.current_period_end})
    return get_tenant(ctx, tenant_id)


def list_plans(ctx: RequestContext) -> list[dict[str, Any]]:
    with platform_db(ctx) as db:
        plans = db.scalars(select(SubscriptionPlan).order_by(SubscriptionPlan.sort_order)).all()
        return [{"id": str(p.id), "code": p.code, "name": p.name, "monthly_price": str(p.monthly_price),
                 "yearly_price": str(p.yearly_price), "trial_days": p.trial_days, "max_branches": p.max_branches,
                 "max_doctors": p.max_doctors, "max_staff": p.max_staff, "max_patients": p.max_patients,
                 "max_monthly_scans": p.max_monthly_scans, "max_storage_mb": p.max_storage_mb, "is_active": p.is_active,
                 "description": p.description} for p in plans]


def revenue(ctx: RequestContext) -> dict[str, Any]:
    with platform_db(ctx) as db:
        subs = db.scalars(select(TenantSubscription).where(TenantSubscription.is_current.is_(True))).all()
        plans = {p.id: p for p in db.scalars(select(SubscriptionPlan))}
        by_plan: dict[str, dict[str, Any]] = {}
        for s in subs:
            p = plans.get(s.plan_id)
            key = p.code if p else "unknown"
            row = by_plan.setdefault(key, {"plan": p.name if p else key, "tenants": 0, "mrr": Decimal(0)})
            row["tenants"] += 1
            if s.status in ("active", "past_due", "grace_period"):
                row["mrr"] += _monthly_value(s)
        mrr = sum((r["mrr"] for r in by_plan.values()), Decimal(0))
        return {"mrr": str(mrr.quantize(Decimal("0.01"))), "arr": str((mrr * 12).quantize(Decimal("0.01"))),
                "by_plan": [{**r, "mrr": str(r["mrr"].quantize(Decimal("0.01")))} for r in by_plan.values()]}


def platform_audit(ctx: RequestContext, page: int, page_size: int) -> dict[str, Any]:
    with platform_db(ctx) as db:
        q = select(AuditLog).where(AuditLog.tenant_id.is_(None))
        total = db.scalar(select(func.count()).select_from(q.subquery()))
        rows = db.scalars(q.order_by(AuditLog.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
        return {"items": [{"id": r.id, "action": r.action, "module": r.module, "entity_type": r.entity_type,
                           "entity_id": r.entity_id, "user_id": str(r.user_id) if r.user_id else None, "status": r.status,
                           "ip_address": r.ip_address, "created_at": r.created_at.isoformat(), "new_values": r.new_values}
                          for r in rows], "total": total, "page": page, "page_size": page_size}
