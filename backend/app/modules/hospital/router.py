"""Hospital administration API (v1): profile, branches, departments, doctors, numbering, plan usage."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select

from app.core.exceptions import Conflict, NotFound, PermissionDenied
from app.core.security import utcnow
from app.core.tenancy import RequestContext
from app.database.session import DbContext, db_session
from app.dependencies.auth import require_permission
from app.modules.audit import service as audit
from app.modules.doctors.models import Doctor
from app.modules.patients.models import Patient
from app.modules.reports.models import MedicalReport
from app.modules.scans.models import SCAN_TYPES, EchoScan
from app.modules.subscriptions.entitlements import enforce_limit, usage
from app.modules.subscriptions.models import SubscriptionPlan, TenantSubscription
from app.modules.tenants.models import Branch, Department, HospitalSettings, NumberingSequence, Tenant
from app.modules.tenants.numbering import next_code, render_code
from app.modules.visits.models import Visit

router = APIRouter(tags=["hospital"])


def tdb(ctx: RequestContext):
    return db_session(DbContext(tenant_id=ctx.tenant_id, user_id=ctx.user_id))


def ok(data: Any, **extra) -> dict[str, Any]:
    return {"success": True, "data": data, **extra}


def _iso(value) -> Optional[str]:
    return value.isoformat() if value is not None else None


# ------------------------------------------------------------------ profile
PROFILE_FIELDS = ("legal_name", "hospital_type", "registration_number", "gst_number", "contact_person", "primary_email",
                  "primary_mobile", "alternate_mobile", "address_line", "city", "district", "state", "postal_code", "website")


class ProfileIn(BaseModel):
    legal_name: Optional[str] = None
    hospital_type: Optional[str] = None
    registration_number: Optional[str] = None
    gst_number: Optional[str] = None
    contact_person: Optional[str] = None
    primary_email: Optional[EmailStr] = None
    primary_mobile: Optional[str] = Field(None, max_length=20)
    alternate_mobile: Optional[str] = Field(None, max_length=20)
    address_line: Optional[str] = None
    city: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None
    postal_code: Optional[str] = Field(None, max_length=12)
    website: Optional[str] = None


def _tenant_dict(t: Tenant) -> dict[str, Any]:
    data = {f: getattr(t, f) for f in PROFILE_FIELDS}
    data.update({"id": str(t.id), "tenant_code": t.tenant_code, "hospital_code": t.hospital_code, "name": t.name,
                 "status": t.status, "time_zone": t.time_zone, "currency": t.currency, "country": t.country})
    return data


@router.get("/hospital/profile")
def get_profile(ctx: RequestContext = Depends(require_permission("settings.view"))):
    with tdb(ctx) as db:
        return ok(_tenant_dict(db.get(Tenant, ctx.tenant_id)))


@router.patch("/hospital/profile")
def update_profile(body: ProfileIn, ctx: RequestContext = Depends(require_permission("settings.manage"))):
    """Hospital name, code, status and plan limits are platform-controlled and are not editable here."""
    with tdb(ctx) as db:
        t = db.get(Tenant, ctx.tenant_id)
        old = {f: getattr(t, f) for f in PROFILE_FIELDS}
        for key, value in body.model_dump(exclude_unset=True).items():
            setattr(t, key, value)
        db.flush()
        changed, _o, _n = audit.diff(old, {f: getattr(t, f) for f in PROFILE_FIELDS})
        if changed:
            audit.record(db, action="hospital.profile_updated", module="settings", ctx=ctx, entity_type="tenant",
                         entity_id=t.id, changed_fields=changed)
        return ok(_tenant_dict(t))


# ------------------------------------------------------------------ dashboard
@router.get("/hospital/dashboard")
def hospital_dashboard(ctx: RequestContext = Depends(require_permission("analytics.view"))):
    with tdb(ctx) as db:
        today = datetime.now().astimezone().replace(hour=0, minute=0, second=0, microsecond=0)
        live = lambda m: [m.tenant_id == ctx.tenant_id, m.archived_at.is_(None)]
        count = lambda m, *extra: db.scalar(select(func.count()).select_from(m).where(*live(m), *extra)) or 0
        by_type = dict(db.execute(select(EchoScan.scan_type, func.count()).where(*live(EchoScan))
                                  .group_by(EchoScan.scan_type)).all())
        trend = db.execute(select(func.date_trunc("day", EchoScan.scan_date).label("d"), func.count())
                           .where(*live(EchoScan), EchoScan.scan_date >= today - timedelta(days=29))
                           .group_by("d").order_by("d")).all()
        return ok({
            "patients": count(Patient),
            "new_patients_today": count(Patient, Patient.created_at >= today),
            "visits_today": count(Visit, Visit.visit_date >= today, Visit.visit_date < today + timedelta(days=1)),
            "scans_total": count(EchoScan),
            "scans_pending": count(EchoScan, EchoScan.status.in_(("draft", "in_progress", "submitted_for_review"))),
            "reports_pending_approval": count(MedicalReport, MedicalReport.status.in_(("in_progress", "pending_approval"))),
            "scans_by_type": {t: by_type.get(t, 0) for t in SCAN_TYPES},
            "scan_trend_30d": [{"date": d.date().isoformat(), "count": c} for d, c in trend],
        })


# ------------------------------------------------------------------ subscription (read-only for hospitals)
@router.get("/hospital/subscription")
def my_subscription(ctx: RequestContext = Depends(require_permission("subscription.view"))):
    with tdb(ctx) as db:
        sub = db.scalars(select(TenantSubscription).where(TenantSubscription.tenant_id == ctx.tenant_id,
                                                          TenantSubscription.is_current.is_(True))).first()
        plan = db.get(SubscriptionPlan, sub.plan_id) if sub else None
        tenant = db.get(Tenant, ctx.tenant_id)
        limit = lambda attr: getattr(tenant, attr) if getattr(tenant, attr) is not None else (getattr(plan, attr) if plan else None)
        month = date.today().strftime("%Y-%m")
        return ok({
            "plan": {"code": plan.code, "name": plan.name} if plan else None,
            "status": sub.status if sub else None,
            "billing_cycle": sub.billing_cycle if sub else None,
            "trial_end": _iso(sub.trial_end) if sub else None,
            "current_period_end": _iso(sub.current_period_end) if sub else None,
            "read_only": ctx.read_only,
            "usage": {
                "branches": {"used": usage(db, ctx.tenant_id, "branches"), "limit": limit("max_branches")},
                "doctors": {"used": usage(db, ctx.tenant_id, "doctors"), "limit": limit("max_doctors")},
                "staff": {"used": usage(db, ctx.tenant_id, "memberships"), "limit": limit("max_staff")},
                "scans_this_month": {"used": usage(db, ctx.tenant_id, "scans", month), "limit": limit("max_monthly_scans")},
                "storage_mb": {"used": round(usage(db, ctx.tenant_id, "storage_bytes") / 1048576, 1), "limit": limit("max_storage_mb")},
            },
        })


# ------------------------------------------------------------------ branches
class BranchIn(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    address_line: Optional[str] = None
    city: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None
    country: Optional[str] = None
    postal_code: Optional[str] = Field(None, max_length=12)
    phone: Optional[str] = Field(None, max_length=20)
    email: Optional[EmailStr] = None
    working_hours: Optional[dict[str, Any]] = None
    slot_minutes: Optional[int] = Field(None, ge=5, le=240)
    scan_types: Optional[list[str]] = None
    report_header: Optional[str] = None
    report_footer: Optional[str] = None
    status: Optional[str] = Field(None, pattern="^(active|inactive)$")


class BranchPatch(BranchIn):
    name: Optional[str] = Field(None, min_length=2, max_length=120)


def _branch_dict(b: Branch) -> dict[str, Any]:
    return {"id": str(b.id), "branch_code": b.branch_code, "name": b.name, "address_line": b.address_line, "city": b.city,
            "district": b.district, "state": b.state, "country": b.country, "postal_code": b.postal_code, "phone": b.phone,
            "email": b.email, "working_hours": b.working_hours, "slot_minutes": b.slot_minutes, "scan_types": b.scan_types,
            "report_header": b.report_header, "report_footer": b.report_footer, "is_default": b.is_default,
            "status": b.status, "archived": b.archived_at is not None}


def _check_scan_types(values: Optional[list[str]]) -> None:
    if values is not None and any(v not in SCAN_TYPES for v in values):
        raise Conflict("Unknown scan type.", details={"allowed": list(SCAN_TYPES)})


@router.get("/branches")
def list_branches(ctx: RequestContext = Depends(require_permission("branches.view"))):
    with tdb(ctx) as db:
        rows = db.scalars(select(Branch).where(Branch.tenant_id == ctx.tenant_id).order_by(Branch.branch_code)).all()
        return ok([_branch_dict(b) for b in rows if ctx.can_access_branch(b.id)])


@router.post("/branches", status_code=201)
def create_branch(body: BranchIn, ctx: RequestContext = Depends(require_permission("branches.create"))):
    if not ctx.all_branches:
        raise PermissionDenied("Only staff with access to all branches can create branches.")
    _check_scan_types(body.scan_types)
    with tdb(ctx) as db:
        enforce_limit(db, ctx.tenant_id, "branch")
        count = db.scalar(select(func.count()).select_from(Branch).where(Branch.tenant_id == ctx.tenant_id)) or 0
        code = f"BR-{count + 1:03d}"
        while db.scalar(select(func.count()).select_from(Branch).where(Branch.tenant_id == ctx.tenant_id, Branch.branch_code == code)):
            count += 1
            code = f"BR-{count + 1:03d}"
        values = body.model_dump(exclude_unset=True)
        b = Branch(tenant_id=ctx.tenant_id, branch_code=code, created_by=ctx.user_id, updated_by=ctx.user_id, **values)
        db.add(b)
        db.flush()
        audit.record(db, action="branches.created", module="branches", ctx=ctx, entity_type="branch", entity_id=b.id,
                     new_values={"name": b.name, "branch_code": code})
        db.refresh(b)
        return ok(_branch_dict(b))


def _branch(db, ctx: RequestContext, branch_id: uuid.UUID) -> Branch:
    b = db.get(Branch, branch_id)
    if b is None or b.tenant_id != ctx.tenant_id or not ctx.can_access_branch(b.id):
        raise NotFound("Branch not found.")
    return b


@router.patch("/branches/{branch_id}")
def update_branch(branch_id: uuid.UUID, body: BranchPatch, ctx: RequestContext = Depends(require_permission("branches.update"))):
    _check_scan_types(body.scan_types)
    with tdb(ctx) as db:
        b = _branch(db, ctx, branch_id)
        values = body.model_dump(exclude_unset=True)
        if b.is_default and values.get("status") == "inactive":
            raise Conflict("The default branch cannot be deactivated.")
        old = _branch_dict(b)
        for key, value in values.items():
            setattr(b, key, value)
        b.updated_by = ctx.user_id
        db.flush()
        changed, _o, _n = audit.diff(old, _branch_dict(b))
        audit.record(db, action="branches.updated", module="branches", ctx=ctx, entity_type="branch", entity_id=b.id,
                     changed_fields=changed)
        return ok(_branch_dict(b))


@router.post("/branches/{branch_id}/archive")
def archive_branch(branch_id: uuid.UUID, ctx: RequestContext = Depends(require_permission("branches.archive"))):
    with tdb(ctx) as db:
        b = _branch(db, ctx, branch_id)
        if b.is_default:
            raise Conflict("The default branch cannot be archived.")
        b.archived_at, b.archived_by, b.status = utcnow(), ctx.user_id, "inactive"
        audit.record(db, action="branches.archived", module="branches", ctx=ctx, entity_type="branch", entity_id=b.id)
        return ok(_branch_dict(b))


# ------------------------------------------------------------------ departments
class DepartmentIn(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    code: Optional[str] = Field(None, max_length=20)
    branch_id: Optional[uuid.UUID] = None


@router.get("/departments")
def list_departments(ctx: RequestContext = Depends(require_permission("departments.view"))):
    with tdb(ctx) as db:
        rows = db.scalars(select(Department).where(Department.tenant_id == ctx.tenant_id, Department.archived_at.is_(None))
                          .order_by(Department.name)).all()
        return ok([{"id": str(d.id), "code": d.code, "name": d.name, "branch_id": str(d.branch_id) if d.branch_id else None,
                    "status": d.status} for d in rows])


@router.post("/departments", status_code=201)
def create_department(body: DepartmentIn, ctx: RequestContext = Depends(require_permission("departments.create"))):
    with tdb(ctx) as db:
        if body.branch_id is not None:
            _branch(db, ctx, body.branch_id)
        code = (body.code or body.name[:3]).upper().replace(" ", "")
        if db.scalar(select(func.count()).select_from(Department).where(Department.tenant_id == ctx.tenant_id, Department.code == code)):
            raise Conflict("A department with this code already exists.")
        d = Department(tenant_id=ctx.tenant_id, name=body.name, code=code, branch_id=body.branch_id, created_by=ctx.user_id)
        db.add(d)
        db.flush()
        audit.record(db, action="departments.created", module="departments", ctx=ctx, entity_type="department", entity_id=d.id)
        return ok({"id": str(d.id), "code": d.code, "name": d.name})


# ------------------------------------------------------------------ doctors
class DoctorIn(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    membership_id: Optional[uuid.UUID] = None
    department_id: Optional[uuid.UUID] = None
    qualification: Optional[str] = None
    specialization: Optional[str] = None
    registration_number: Optional[str] = None
    experience_years: Optional[int] = Field(None, ge=0, le=80)
    designation: Optional[str] = None
    email: Optional[EmailStr] = None
    mobile: Optional[str] = Field(None, max_length=20)
    consultation_fee: Optional[Decimal] = Field(None, ge=0)
    authorized_scan_types: Optional[list[str]] = None
    can_approve_reports: Optional[bool] = None
    signature_text: Optional[str] = None
    status: Optional[str] = Field(None, pattern="^(active|inactive)$")


class DoctorPatch(DoctorIn):
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)


def _doctor_dict(d: Doctor) -> dict[str, Any]:
    return {"id": str(d.id), "doctor_code": d.doctor_code, "full_name": d.full_name,
            "membership_id": str(d.membership_id) if d.membership_id else None,
            "department_id": str(d.department_id) if d.department_id else None, "qualification": d.qualification,
            "specialization": d.specialization, "registration_number": d.registration_number,
            "experience_years": d.experience_years, "designation": d.designation, "email": d.email, "mobile": d.mobile,
            "consultation_fee": str(d.consultation_fee) if d.consultation_fee is not None else None,
            "authorized_scan_types": d.authorized_scan_types, "can_approve_reports": d.can_approve_reports,
            "signature_text": d.signature_text, "status": d.status}


@router.get("/doctors")
def list_doctors(ctx: RequestContext = Depends(require_permission("doctors.view"))):
    with tdb(ctx) as db:
        rows = db.scalars(select(Doctor).where(Doctor.tenant_id == ctx.tenant_id, Doctor.archived_at.is_(None))
                          .order_by(Doctor.full_name)).all()
        return ok([_doctor_dict(d) for d in rows])


@router.post("/doctors", status_code=201)
def create_doctor(body: DoctorIn, ctx: RequestContext = Depends(require_permission("doctors.create"))):
    _check_scan_types(body.authorized_scan_types)
    with tdb(ctx) as db:
        enforce_limit(db, ctx.tenant_id, "doctor")
        values = body.model_dump(exclude_unset=True)
        if values.get("can_approve_reports") and not ctx.can("roles.manage"):
            raise PermissionDenied("Only administrators can authorise a doctor to approve reports.")
        d = Doctor(tenant_id=ctx.tenant_id, doctor_code=next_code(db, ctx.tenant_id, "doctor"),
                   created_by=ctx.user_id, updated_by=ctx.user_id, **values)
        db.add(d)
        db.flush()
        audit.record(db, action="doctors.created", module="doctors", ctx=ctx, entity_type="doctor", entity_id=d.id,
                     new_values={"full_name": d.full_name})
        db.refresh(d)
        return ok(_doctor_dict(d))


@router.patch("/doctors/{doctor_id}")
def update_doctor(doctor_id: uuid.UUID, body: DoctorPatch, ctx: RequestContext = Depends(require_permission("doctors.update"))):
    _check_scan_types(body.authorized_scan_types)
    with tdb(ctx) as db:
        d = db.get(Doctor, doctor_id)
        if d is None or d.tenant_id != ctx.tenant_id or d.archived_at is not None:
            raise NotFound("Doctor not found.")
        values = body.model_dump(exclude_unset=True)
        if "can_approve_reports" in values and values["can_approve_reports"] != d.can_approve_reports and not ctx.can("roles.manage"):
            raise PermissionDenied("Only administrators can change report-approval rights.")
        old = _doctor_dict(d)
        for key, value in values.items():
            setattr(d, key, value)
        d.updated_by = ctx.user_id
        db.flush()
        changed, _o, _n = audit.diff(old, _doctor_dict(d))
        audit.record(db, action="doctors.updated", module="doctors", ctx=ctx, entity_type="doctor", entity_id=d.id,
                     changed_fields=changed)
        return ok(_doctor_dict(d))


# ------------------------------------------------------------------ numbering
class NumberingIn(BaseModel):
    prefix: Optional[str] = Field(None, min_length=1, max_length=12, pattern=r"^[A-Za-z0-9/_-]+$")
    padding: Optional[int] = Field(None, ge=1, le=12)
    format: Optional[str] = Field(None, max_length=60)
    reset_policy: Optional[str] = Field(None, pattern="^(never|yearly|financial_year|monthly)$")
    fy_start_month: Optional[int] = Field(None, ge=1, le=12)


ALLOWED_PLACEHOLDERS = {"prefix", "seq", "year", "yy", "month", "fy", "branch"}


def _seq_dict(s: NumberingSequence) -> dict[str, Any]:
    return {"entity": s.entity, "scope_key": s.scope_key, "prefix": s.prefix, "padding": s.padding, "format": s.format,
            "reset_policy": s.reset_policy, "fy_start_month": s.fy_start_month, "current_value": s.current_value,
            "example": render_code(s, s.current_value + 1, date.today(), "BR-001")}


@router.get("/numbering")
def list_numbering(ctx: RequestContext = Depends(require_permission("settings.view"))):
    with tdb(ctx) as db:
        rows = db.scalars(select(NumberingSequence).where(NumberingSequence.tenant_id == ctx.tenant_id)
                          .order_by(NumberingSequence.entity, NumberingSequence.scope_key)).all()
        return ok([_seq_dict(s) for s in rows])


@router.patch("/numbering/{entity}")
def update_numbering(entity: str, body: NumberingIn, ctx: RequestContext = Depends(require_permission("settings.manage"))):
    import string

    if body.format is not None:
        fields = {f for _, f, _, _ in string.Formatter().parse(body.format) if f}
        if "seq" not in fields or not fields <= ALLOWED_PLACEHOLDERS:
            raise Conflict("The format must contain {seq} and may only use: " + ", ".join(sorted(ALLOWED_PLACEHOLDERS)))
    with tdb(ctx) as db:
        s = db.scalars(select(NumberingSequence).where(NumberingSequence.tenant_id == ctx.tenant_id,
                                                       NumberingSequence.entity == entity,
                                                       NumberingSequence.scope_key == "tenant").with_for_update()).first()
        if s is None:
            raise NotFound("Unknown numbering sequence.")
        old = _seq_dict(s)
        for key, value in body.model_dump(exclude_unset=True).items():
            setattr(s, key, value)
        db.flush()
        changed, o, n = audit.diff(old, _seq_dict(s), ["prefix", "padding", "format", "reset_policy", "fy_start_month"])
        audit.record(db, action="settings.numbering_updated", module="settings", ctx=ctx, entity_type="numbering_sequence",
                     entity_id=s.id, changed_fields=changed, old_values=o, new_values=n)
        return ok(_seq_dict(s))


@router.get("/hospital/settings")
def hospital_settings(ctx: RequestContext = Depends(require_permission("settings.view"))):
    with tdb(ctx) as db:
        s = db.scalars(select(HospitalSettings).where(HospitalSettings.tenant_id == ctx.tenant_id)).first()
        if s is None:
            return ok({})
        return ok({"patient_visibility": s.patient_visibility, "id_mode": s.id_mode, "centre_name": s.centre_name,
                   "company_name": s.company_name, "date_format": s.date_format, "report_type": s.report_type})
