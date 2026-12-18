"""/api/v1/platform endpoints (Super Admin portal)."""
from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, EmailStr, Field

from app.core.tenancy import RequestContext
from app.dependencies.auth import require_platform
from app.modules.platform import service
from app.modules.tenants.provisioning import OnboardingRequest

router = APIRouter(prefix="/platform", tags=["platform"])


class OnboardIn(BaseModel):
    # Step 1-2: hospital, address and contact
    name: str = Field(min_length=2, max_length=200)
    legal_name: str | None = Field(default=None, max_length=200)
    hospital_type: str | None = Field(default=None, max_length=80)
    hospital_code: str | None = Field(default=None, max_length=30)
    registration_number: str | None = Field(default=None, max_length=80)
    gst_number: str | None = Field(default=None, max_length=20)
    contact_person: str | None = Field(default=None, max_length=120)
    primary_email: EmailStr | None = None
    primary_mobile: str | None = Field(default=None, max_length=20)
    alternate_mobile: str | None = Field(default=None, max_length=20)
    address_line: str | None = Field(default=None, max_length=300)
    city: str | None = Field(default=None, max_length=80)
    district: str | None = Field(default=None, max_length=80)
    state: str | None = Field(default=None, max_length=80)
    country: str = Field(default="India", max_length=80)
    postal_code: str | None = Field(default=None, max_length=12)
    website: str | None = Field(default=None, max_length=200)
    subdomain: str | None = Field(default=None, max_length=63, pattern=r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?$")
    time_zone: str = Field(default="Asia/Kolkata", max_length=60)
    currency: str = Field(default="INR", max_length=3)
    # Step 3: administrator
    admin_name: str = Field(min_length=2, max_length=120)
    admin_email: EmailStr
    admin_mobile: str | None = Field(default=None, max_length=20)
    # Step 4: plan
    plan_code: str = "free_trial"
    billing_cycle: str = Field(default="monthly", pattern="^(monthly|yearly)$")
    # Step 5: branding
    primary_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    accent_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    # Step 6: default branch
    branch_name: str | None = Field(default=None, max_length=120)
    branch_code: str = Field(default="BR-001", max_length=20)
    # Step 7-8: modules and report template
    enabled_modules: list[str] = ["Adult Echo", "Fetal Echo", "Pediatric Echo"]
    report_header: str | None = Field(default=None, max_length=2000)
    report_footer: str | None = Field(default=None, max_length=2000)
    # Limits (optional overrides of the plan)
    max_doctors: int | None = Field(default=None, ge=0)
    max_staff: int | None = Field(default=None, ge=0)
    max_branches: int | None = Field(default=None, ge=0)
    max_monthly_scans: int | None = Field(default=None, ge=0)
    max_storage_mb: int | None = Field(default=None, ge=0)
    onboarding_key: str | None = Field(default=None, max_length=80)


class TenantUpdateIn(BaseModel):
    changes: dict[str, Any]


class StatusIn(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


class SubscriptionIn(BaseModel):
    plan_code: str | None = None
    status: str | None = Field(default=None, pattern="^(trial|active|pending_payment|past_due|grace_period|suspended|expired|cancelled)$")
    billing_cycle: str | None = Field(default=None, pattern="^(monthly|yearly|custom)$")
    period_end: date | None = None
    extend_trial_days: int | None = Field(default=None, ge=1, le=365)


@router.get("/dashboard")
def dashboard(ctx: RequestContext = Depends(require_platform("platform.dashboard.view"))):
    return {"success": True, "data": service.dashboard(ctx)}


@router.get("/tenants")
def tenants(status: str | None = None, search: str | None = Query(default=None, max_length=100),
            page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
            ctx: RequestContext = Depends(require_platform("platform.tenants.view"))):
    return {"success": True, "data": service.list_tenants(ctx, status=status, search=search, page=page, page_size=page_size)}


@router.post("/tenants", status_code=201)
def create_tenant(body: OnboardIn, ctx: RequestContext = Depends(require_platform("platform.tenants.create"))):
    data = body.model_dump()
    data["admin_email"] = str(data["admin_email"])
    if data.get("primary_email"):
        data["primary_email"] = str(data["primary_email"])
    return {"success": True, "data": service.onboard(ctx, OnboardingRequest(**data))}


@router.get("/tenants/{tenant_id}")
def tenant(tenant_id: uuid.UUID, ctx: RequestContext = Depends(require_platform("platform.tenants.view"))):
    return {"success": True, "data": service.get_tenant(ctx, tenant_id)}


@router.put("/tenants/{tenant_id}")
def update_tenant(tenant_id: uuid.UUID, body: TenantUpdateIn, ctx: RequestContext = Depends(require_platform("platform.tenants.update"))):
    return {"success": True, "data": service.update_tenant(ctx, tenant_id, body.changes)}


@router.post("/tenants/{tenant_id}/suspend")
def suspend(tenant_id: uuid.UUID, body: StatusIn, ctx: RequestContext = Depends(require_platform("platform.tenants.suspend"))):
    return {"success": True, "data": service.set_status(ctx, tenant_id, "suspend", body.reason)}


@router.post("/tenants/{tenant_id}/activate")
def activate(tenant_id: uuid.UUID, body: StatusIn | None = None, ctx: RequestContext = Depends(require_platform("platform.tenants.suspend"))):
    return {"success": True, "data": service.set_status(ctx, tenant_id, "activate", body.reason if body else None)}


@router.post("/tenants/{tenant_id}/archive")
def archive(tenant_id: uuid.UUID, body: StatusIn, ctx: RequestContext = Depends(require_platform("platform.tenants.archive"))):
    return {"success": True, "data": service.set_status(ctx, tenant_id, "archive", body.reason)}


@router.post("/tenants/{tenant_id}/resend-invitation")
def resend(tenant_id: uuid.UUID, ctx: RequestContext = Depends(require_platform("platform.tenants.update"))):
    return {"success": True, "data": service.resend_admin_invitation(ctx, tenant_id)}


@router.post("/tenants/{tenant_id}/subscription")
def change_subscription(tenant_id: uuid.UUID, body: SubscriptionIn,
                        ctx: RequestContext = Depends(require_platform("platform.subscriptions.manage"))):
    return {"success": True, "data": service.change_subscription(ctx, tenant_id, **body.model_dump())}


@router.get("/plans")
def plans(ctx: RequestContext = Depends(require_platform("platform.plans.view"))):
    return {"success": True, "data": service.list_plans(ctx)}


@router.get("/subscriptions")
def subscriptions(status: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=100),
                  ctx: RequestContext = Depends(require_platform("platform.subscriptions.view"))):
    return {"success": True, "data": service.list_tenants(ctx, status=status, search=None, page=page, page_size=page_size)}


@router.get("/revenue")
def revenue(ctx: RequestContext = Depends(require_platform("platform.billing.view"))):
    return {"success": True, "data": service.revenue(ctx)}


@router.get("/audit-logs")
def audit_logs(page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200),
               ctx: RequestContext = Depends(require_platform("platform.audit.view"))):
    return {"success": True, "data": service.platform_audit(ctx, page, page_size)}
