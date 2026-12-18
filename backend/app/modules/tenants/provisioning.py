"""Hospital onboarding: create a complete, usable tenant in one transaction.

Idempotent: the caller supplies ``onboarding_key``; repeating a request with
the same key returns the tenant created the first time instead of a duplicate.
Any failure rolls the whole transaction back, so a half-provisioned hospital
can never exist.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.exceptions import AppError, Conflict, NotFound
from app.core.permissions import ROLE_TEMPLATES
from app.core.security import hash_token, new_opaque_token
from app.database.session import DbContext, set_context
from app.modules.audit import service as audit
from app.modules.auth.models import MembershipRole, Role, RolePermission, TenantMembership, User, UserInvitation
from app.modules.reports.models import ReportTemplate
from app.modules.subscriptions.models import SubscriptionPlan, TenantSubscription
from app.modules.tenants.models import Branch, HospitalSettings, Tenant, TenantBranding, ZScoreReference
from app.modules.tenants.numbering import ensure_default_sequences, next_platform_counter

INVITATION_DAYS = 7

# Parameter keys and names only. Reference means/SDs are left empty for clinicians to enter.
DEFAULT_ZSCORE_PARAMETERS = [
    ("mvAnnulus", "Mitral valve annulus"), ("tvAnnulus", "Tricuspid valve annulus"),
    ("avAnnulus", "Aortic valve annulus"), ("pvAnnulus", "Pulmonary valve annulus"),
    ("raWidth", "Right atrial width"), ("raLength", "Right atrial length"),
    ("laWidth", "Left atrial width"), ("laLength", "Left atrial length"),
    ("rvWidth", "Right ventricular width"), ("rvLength", "Right ventricular length"),
    ("lvWidth", "Left ventricular width"), ("lvLength", "Left ventricular length"),
    ("mpa", "Main pulmonary artery"), ("ascendingAorta", "Ascending aorta"),
    ("aorticArch3vt", "Aortic arch-3VT"), ("aorticArchSag", "Aortic arch-sag"),
    ("aorticArchIsthmusSag", "Aortic arch isthmus-sag"), ("ductalArch3vt", "Ductal arch-3VT"),
]


@dataclass
class OnboardingRequest:
    name: str
    admin_email: str
    admin_name: str
    plan_code: str = "free_trial"
    onboarding_key: str | None = None
    hospital_code: str | None = None
    legal_name: str | None = None
    hospital_type: str | None = None
    registration_number: str | None = None
    gst_number: str | None = None
    contact_person: str | None = None
    primary_email: str | None = None
    primary_mobile: str | None = None
    alternate_mobile: str | None = None
    address_line: str | None = None
    city: str | None = None
    district: str | None = None
    state: str | None = None
    country: str = "India"
    postal_code: str | None = None
    website: str | None = None
    subdomain: str | None = None
    time_zone: str = "Asia/Kolkata"
    currency: str = "INR"
    admin_mobile: str | None = None
    billing_cycle: str = "monthly"
    primary_color: str | None = None
    accent_color: str | None = None
    branch_name: str | None = None
    branch_code: str = "BR-001"
    enabled_modules: list[str] = field(default_factory=lambda: ["Adult Echo", "Fetal Echo", "Pediatric Echo"])
    report_header: str | None = None
    report_footer: str | None = None
    max_doctors: int | None = None
    max_staff: int | None = None
    max_branches: int | None = None
    max_monthly_scans: int | None = None
    max_storage_mb: int | None = None


@dataclass
class OnboardingResult:
    tenant_id: uuid.UUID
    tenant_code: str
    hospital_code: str
    branch_id: uuid.UUID
    admin_user_id: uuid.UUID
    admin_membership_id: uuid.UUID
    invitation_token: str | None
    created: bool


def _invitation_token(tenant_id: uuid.UUID) -> str:
    return f"{tenant_id}.{new_opaque_token()}"


def copy_role_templates(db: Session, tenant_id: uuid.UUID) -> dict[str, uuid.UUID]:
    roles: dict[str, uuid.UUID] = {}
    for template in ROLE_TEMPLATES:
        existing = db.scalars(select(Role).where(Role.tenant_id == tenant_id, Role.code == template.code)).first()
        if existing:
            roles[template.code] = existing.id
            continue
        role = Role(tenant_id=tenant_id, code=template.code, name=template.name, description=template.description,
                    is_system=True, legacy_role=template.legacy_role)
        db.add(role)
        db.flush()
        for code in sorted(template.permissions):
            db.add(RolePermission(role_id=role.id, permission_code=code, tenant_id=tenant_id))
        roles[template.code] = role.id
    db.flush()
    return roles


def provision_tenant(db: Session, req: OnboardingRequest, *, actor_user_id: uuid.UUID | None) -> OnboardingResult:
    """Must run inside a platform-context session (``DbContext(platform=True)``)."""
    if req.onboarding_key:
        existing = db.scalars(select(Tenant).where(Tenant.onboarding_key == req.onboarding_key)).first()
        if existing:
            set_context(db, DbContext(tenant_id=existing.id, user_id=actor_user_id, platform=True))
            branch = db.scalars(select(Branch).where(Branch.tenant_id == existing.id, Branch.is_default.is_(True))).first()
            membership = db.scalars(select(TenantMembership).join(MembershipRole, MembershipRole.membership_id == TenantMembership.id)
                                    .join(Role, Role.id == MembershipRole.role_id)
                                    .where(TenantMembership.tenant_id == existing.id, Role.code == "hospital_admin")).first()
            return OnboardingResult(existing.id, existing.tenant_code, existing.hospital_code,
                                    branch.id if branch else None, membership.user_id if membership else None,
                                    membership.id if membership else None, None, created=False)

    plan = db.scalars(select(SubscriptionPlan).where(SubscriptionPlan.code == req.plan_code, SubscriptionPlan.is_active.is_(True))).first()
    if plan is None:
        raise NotFound(f"Subscription plan '{req.plan_code}' does not exist.")
    if req.subdomain and db.scalars(select(Tenant.id).where(Tenant.subdomain == req.subdomain.lower())).first():
        raise Conflict("That subdomain is already taken.")
    if req.hospital_code and db.scalars(select(Tenant.id).where(Tenant.hospital_code == req.hospital_code)).first():
        raise Conflict("That hospital code is already in use.")

    tenant_no = next_platform_counter(db, "tenant_counter")
    tenant = Tenant(
        tenant_code=f"TEN-{tenant_no:05d}",
        hospital_code=req.hospital_code or f"HOS-{tenant_no:05d}",
        name=req.name, legal_name=req.legal_name or req.name, hospital_type=req.hospital_type,
        registration_number=req.registration_number, gst_number=req.gst_number,
        contact_person=req.contact_person or req.admin_name, primary_email=req.primary_email or req.admin_email,
        primary_mobile=req.primary_mobile, alternate_mobile=req.alternate_mobile, address_line=req.address_line,
        city=req.city, district=req.district, state=req.state, country=req.country, postal_code=req.postal_code,
        website=req.website, subdomain=(req.subdomain or None) and req.subdomain.lower(), time_zone=req.time_zone,
        currency=req.currency, status="trial" if plan.trial_days else "active", onboarding_status="awaiting_admin",
        onboarding_step=10, onboarding_key=req.onboarding_key, enabled_modules=req.enabled_modules,
        max_doctors=req.max_doctors if req.max_doctors is not None else plan.max_doctors,
        max_staff=req.max_staff if req.max_staff is not None else plan.max_staff,
        max_branches=req.max_branches if req.max_branches is not None else plan.max_branches,
        max_monthly_scans=req.max_monthly_scans if req.max_monthly_scans is not None else plan.max_monthly_scans,
        max_storage_mb=req.max_storage_mb if req.max_storage_mb is not None else plan.max_storage_mb,
        activated_at=datetime.now(timezone.utc), created_by=actor_user_id,
    )
    db.add(tenant)
    db.flush()

    # Everything below belongs to the new tenant; RLS checks every insert against it.
    set_context(db, DbContext(tenant_id=tenant.id, user_id=actor_user_id, platform=True))

    branch = Branch(tenant_id=tenant.id, branch_code=req.branch_code, name=req.branch_name or f"{req.name} - Main",
                    address_line=req.address_line, city=req.city, district=req.district, state=req.state,
                    country=req.country, postal_code=req.postal_code, phone=req.primary_mobile,
                    email=req.primary_email or req.admin_email, scan_types=req.enabled_modules, is_default=True,
                    report_header=req.report_header, report_footer=req.report_footer, created_by=actor_user_id)
    db.add(branch)
    db.add(HospitalSettings(tenant_id=tenant.id, company_name=req.name, short_name=req.name[:40],
                            registration_no=req.registration_number, tax_id=req.gst_number, street=req.address_line,
                            city=req.city, state=req.state, country=req.country, zip_code=req.postal_code,
                            mobile=req.primary_mobile, email=req.primary_email or req.admin_email, centre_name=req.name))
    db.add(TenantBranding(tenant_id=tenant.id, primary_color=req.primary_color or "#0e7490",
                          accent_color=req.accent_color or "#0284c7", report_header_html=req.report_header,
                          report_footer_html=req.report_footer))
    roles = copy_role_templates(db, tenant.id)
    ensure_default_sequences(db, tenant.id)

    today = date.today()
    trial = plan.trial_days or 0
    db.add(TenantSubscription(
        tenant_id=tenant.id, plan_id=plan.id, status="trial" if trial else "active", billing_cycle=req.billing_cycle,
        trial_start=today if trial else None, trial_end=today + timedelta(days=trial) if trial else None,
        current_period_start=today,
        current_period_end=today + timedelta(days=trial or (365 if req.billing_cycle == "yearly" else 30)),
        price=plan.yearly_price if req.billing_cycle == "yearly" else plan.monthly_price,
    ))
    for scan_type in req.enabled_modules:
        db.add(ReportTemplate(tenant_id=tenant.id, title=f"{scan_type} - Standard", scan_type=scan_type,
                              layout="2-Grid Standard", views=[], is_default=True, created_by=actor_user_id))
    for key, name in DEFAULT_ZSCORE_PARAMETERS:
        db.add(ZScoreReference(tenant_id=tenant.id, parameter_key=key, parameter_name=name, unit="mm", report_type="Fetal Echo"))

    admin_email = req.admin_email.strip().lower()
    admin_id = db.execute(text("SELECT auth_lookup_login(:e)"), {"e": admin_email}).scalar()
    if admin_id is None:
        admin = User(email=admin_email, full_name=req.admin_name, mobile=req.admin_mobile, status="invited")
        db.add(admin)
        db.flush()
        admin_id = admin.id
    membership = TenantMembership(tenant_id=tenant.id, user_id=admin_id, status="invited", designation="Hospital Admin",
                                  all_branches=True, default_branch_id=branch.id)
    db.add(membership)
    db.flush()
    db.add(MembershipRole(tenant_id=tenant.id, membership_id=membership.id, role_id=roles["hospital_admin"],
                          granted_by=actor_user_id))
    token = _invitation_token(tenant.id)
    db.add(UserInvitation(tenant_id=tenant.id, email=admin_email, full_name=req.admin_name,
                          role_codes=["hospital_admin"], all_branches=True, designation="Hospital Admin",
                          token_hash=hash_token(token), invited_by=actor_user_id,
                          expires_at=datetime.now(timezone.utc) + timedelta(days=INVITATION_DAYS)))
    audit.record(db, action="tenant.onboarded", module="platform", tenant_id=tenant.id, user_id=actor_user_id,
                 entity_type="tenant", entity_id=tenant.id,
                 new_values={"tenant_code": tenant.tenant_code, "plan": plan.code, "admin_email": admin_email})
    db.flush()
    return OnboardingResult(tenant.id, tenant.tenant_code, tenant.hospital_code, branch.id, admin_id, membership.id,
                            token, created=True)


def assert_can_create(db: Session, tenant_id: uuid.UUID, metric: str, limit: int | None, label: str) -> None:
    if limit is None:
        return
    used = db.execute(text("SELECT COALESCE(value, 0) FROM usage_counters WHERE tenant_id = :t AND metric = :m AND period = 'total'"),
                      {"t": tenant_id, "m": metric}).scalar() or 0
    if used >= limit:
        from app.core.exceptions import LimitExceeded
        raise LimitExceeded(f"Your plan allows {limit} {label}. Upgrade the plan or ask the platform team to raise the limit.")
