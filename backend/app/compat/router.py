"""Legacy ``/api/*`` endpoints served from PostgreSQL with tenant isolation.

Active only in multi-tenant mode (``DATABASE_URL`` set). The existing screens
keep calling the same paths and receive the same JSON shapes, but:

* every request needs a valid access token for a hospital workspace;
* the tenant comes from that token, never from the request;
* role checks use the caller's permissions, not the ``X-User-Role`` header;
* deletes archive instead of erasing clinical records;
* any legacy path not ported here answers 501 instead of reaching SQLite.
"""
from __future__ import annotations

import os
import uuid
from datetime import date, datetime, timedelta
from typing import Any, Optional

from fastapi import APIRouter, Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.compat import legacy as L
from app.core.config import get_settings
from app.core.exceptions import PermissionDenied, error_body, install_exception_handlers
from app.core.permissions import RESTRICTED_SCOPE_ROLES, legacy_role_for
from app.core.security import utcnow
from app.core.tenancy import RequestContext
from app.database.session import DbContext, db_session
from app.dependencies.auth import check, tenant_context
from app.modules.audit import service as audit
from app.modules.audit.models import AuditLog
from app.modules.auth.models import TenantMembership, User
from app.modules.files.models import StoredFile
from app.modules.notifications.models import Notification
from app.modules.patients.models import Patient
from app.modules.platform.models import SavedQuery
from app.modules.referrals.models import ReferralDoctor
from app.modules.reports.models import DisclaimerTemplate, ImpressionTemplate, MedicalReport, ReportTemplate
from app.modules.scans.models import SCAN_TYPES, EchoScan
from app.modules.subscriptions.entitlements import enforce_limit, require_scan_type
from app.modules.tenants.models import CustomOption, HospitalSettings, LookupOption, NumberingSequence, Tenant, ZScoreReference
from app.modules.tenants.numbering import ensure_default_sequences, next_code, render_code, unique_code
from app.modules.tenants.provisioning import DEFAULT_ZSCORE_PARAMETERS
from app.modules.visits.models import Visit
from app.services import storage

router = APIRouter(prefix="/api")


# =========================================================================== deps
def compat_ctx(ctx: RequestContext = Depends(tenant_context)) -> RequestContext:
    # Referral doctors and patients only see records linked to them; the legacy
    # endpoints list whole tables, so those accounts are kept out of them.
    if ctx.role_codes and ctx.role_codes <= RESTRICTED_SCOPE_ROLES:
        raise PermissionDenied("This account can only use the referral / patient portal.", code="restricted_scope")
    return ctx


def perm(*codes: str, any_of: bool = False):
    def dependency(ctx: RequestContext = Depends(compat_ctx)) -> RequestContext:
        check(ctx, *codes, any_of=any_of)
        return ctx
    return dependency


def tdb(ctx: RequestContext):
    return db_session(DbContext(tenant_id=ctx.tenant_id, user_id=ctx.user_id))


def fail(status: int, detail: str):
    raise HTTPException(status_code=status, detail=detail)


def _tz(db: Session, ctx: RequestContext):
    tenant = db.get(Tenant, ctx.tenant_id)
    return L.tenant_tz(tenant.time_zone if tenant else None)


def _live(model, ctx: RequestContext):
    conds = [model.tenant_id == ctx.tenant_id]
    if hasattr(model, "archived_at"):
        conds.append(model.archived_at.is_(None))
    if hasattr(model, "branch_id") and model in (Visit, EchoScan, MedicalReport, StoredFile):
        cond = L.branch_visible(model, ctx)
        if cond is not None:
            conds.append(cond)
    return and_(*conds)


def _get_patient(db: Session, ctx: RequestContext, ref: Any, detail: str = "Patient not found") -> Patient:
    p = L.resolve_patient(db, ref, ctx.tenant_id)
    if p is None:
        fail(404, detail)
    return p


def _visible(ctx: RequestContext, row) -> bool:
    return row is not None and ctx.can_access_branch(getattr(row, "branch_id", None))


# =========================================================================== health / auth
@router.get("/health")
def health():
    return {"message": "Echo AI Cardiology API Server", "status": "online", "version": "1.0.0", "multi_tenant": True}


@router.api_route("/auth/login", methods=["POST"])
@router.api_route("/auth/role-accounts", methods=["GET"])
def legacy_auth_disabled():
    # Reached only by an old copy of the frontend (the current one signs in via /api/v1).
    return JSONResponse(error_body(410, "legacy_auth_disabled",
                                   "This page is out of date for this server. Reload the page (Ctrl+F5), then sign in again."),
                        status_code=410)


# =========================================================================== dashboard
@router.get("/dashboard/stats")
def dashboard_stats(ctx: RequestContext = Depends(perm("patients.view"))):
    with tdb(ctx) as db:
        tz = _tz(db, ctx)
        count = lambda model, *extra: db.scalar(select(func.count()).select_from(model).where(_live(model, ctx), *extra)) or 0
        today = datetime.now(tz).replace(hour=0, minute=0, second=0, microsecond=0)
        tomorrow = today + timedelta(days=1)
        return {"success": True, "data": {
            "total_patients": count(Patient),
            "total_scans": count(EchoScan),
            "total_visits": count(Visit),
            "adult_echo": count(EchoScan, EchoScan.scan_type == "Adult Echo"),
            "fetal_echo": count(EchoScan, EchoScan.scan_type == "Fetal Echo"),
            "pediatric_echo": count(EchoScan, EchoScan.scan_type == "Pediatric Echo"),
            "todays_visits": count(Visit, Visit.visit_date >= today, Visit.visit_date < tomorrow),
            "upcoming_visits": count(Visit, Visit.visit_date >= tomorrow),
        }}


# =========================================================================== patients
def _visit_counts(db: Session, ctx: RequestContext) -> dict[uuid.UUID, int]:
    rows = db.execute(select(Visit.patient_id, func.count()).where(_live(Visit, ctx)).group_by(Visit.patient_id)).all()
    return {pid: c for pid, c in rows}


@router.get("/patients")
def list_patients(ctx: RequestContext = Depends(perm("patients.view"))):
    with tdb(ctx) as db:
        counts = _visit_counts(db, ctx)
        rows = db.scalars(select(Patient).where(_live(Patient, ctx))
                          .order_by(Patient.created_at.desc(), Patient.legacy_id.desc().nulls_last())).all()
        return {"success": True, "data": [L.patient_to_legacy(p, ctx, counts.get(p.id, 0)) for p in rows]}


@router.get("/patients/{patient_ref}")
def get_patient(patient_ref: str, ctx: RequestContext = Depends(perm("patients.view"))):
    with tdb(ctx) as db:
        p = _get_patient(db, ctx, patient_ref)
        return {"success": True, "data": L.patient_to_legacy(p, ctx, _visit_counts(db, ctx).get(p.id, 0))}


def _patient_sequence(db: Session, tenant_id: uuid.UUID, lock: bool) -> NumberingSequence:
    stmt = select(NumberingSequence).where(NumberingSequence.tenant_id == tenant_id, NumberingSequence.entity == "patient",
                                           NumberingSequence.scope_key == "tenant")
    seq = db.scalars(stmt.with_for_update() if lock else stmt).first()
    if seq is None:
        ensure_default_sequences(db, tenant_id)
        seq = db.scalars(stmt.with_for_update() if lock else stmt).first()
    return seq


def _settings_row(db: Session, tenant_id: uuid.UUID) -> HospitalSettings:
    row = db.scalars(select(HospitalSettings).where(HospitalSettings.tenant_id == tenant_id)).first()
    if row is None:
        row = HospitalSettings(tenant_id=tenant_id)
        db.add(row)
        db.flush()
    return row


def _code_taken(db: Session, tenant_id: uuid.UUID, code: str) -> bool:
    return bool(db.scalar(select(func.count()).select_from(Patient).where(
        Patient.tenant_id == tenant_id, func.upper(Patient.patient_code) == code.upper())))


def _advance_sequence_past(db: Session, seq: NumberingSequence, code: str) -> None:
    pattern = L.sequence_pattern(seq.format, seq.prefix)
    if pattern is None or seq.reset_policy != "never":
        return
    m = pattern.match(code.strip())
    if m and int(m.group(1)) > seq.current_value:
        seq.current_value = int(m.group(1))
        db.flush()


def _preview_patient_code(db: Session, tenant_id: uuid.UUID) -> tuple[str, int, NumberingSequence]:
    seq = _patient_sequence(db, tenant_id, lock=False)
    value = seq.current_value + 1
    while True:
        code = render_code(seq, value, date.today())
        if not _code_taken(db, tenant_id, code):
            return code, value, seq
        value += 1


@router.post("/patients")
def create_patient(data: dict, ctx: RequestContext = Depends(perm("patients.create"))):
    requested = str(data.get("patient_id") or "").strip()
    try:
        with tdb(ctx) as db:
            enforce_limit(db, ctx.tenant_id, "patient")
            settings = _settings_row(db, ctx.tenant_id)
            manual_mode = (settings.id_mode or "") == "Manual ID"
            seq = _patient_sequence(db, ctx.tenant_id, lock=True)
            use_auto = bool(data.get("auto_generate_id")) or not requested
            taken = lambda code: _code_taken(db, ctx.tenant_id, code)
            if use_auto:
                code, source = unique_code(db, ctx.tenant_id, "patient", taken), "auto"
            elif taken(requested):
                if manual_mode:
                    fail(400, "Patient ID already exists")
                code, source = unique_code(db, ctx.tenant_id, "patient", taken), "auto"
            else:
                code, source = requested, "manual"
                _advance_sequence_past(db, seq, code)
            p = Patient(tenant_id=ctx.tenant_id, branch_id=ctx.branch_id, patient_code=code, code_source=source,
                        first_name=str(data.get("first_name") or ""), created_by=ctx.user_id, updated_by=ctx.user_id)
            L.apply_patient_fields(p, data, creating=True)
            db.add(p)
            db.flush()
            audit.record(db, action="patients.created", module="patients", ctx=ctx, entity_type="patient",
                         entity_id=p.id, new_values={"patient_code": code})
            db.refresh(p)
            return {"success": True, "data": L.patient_to_legacy(p, ctx, 0)}
    except IntegrityError:
        fail(400, "Patient ID already exists")


def _first_name_audit(db: Session, ctx: RequestContext, p: Patient, old: str, new: str) -> None:
    audit.record(db, action="patients.first_name_updated", module="patients", ctx=ctx, entity_type="patient",
                 entity_id=p.id, changed_fields=["first_name"], old_values={"first_name": old}, new_values={"first_name": new})


@router.api_route("/patients/{patient_ref}/first-name", methods=["PATCH", "PUT"])
def update_first_name(patient_ref: str, data: dict, ctx: RequestContext = Depends(perm("patients.update"))):
    if not L.is_clinical(ctx):
        fail(403, "Unauthorized: Only users with Doctor or Clinician role can edit patient first name.")
    new_first = (data.get("first_name") or "").strip()
    if not new_first:
        fail(400, "First name cannot be empty.")
    with tdb(ctx) as db:
        p = _get_patient(db, ctx, patient_ref, "Patient not found.")
        old = p.first_name or ""
        p.first_name = new_first
        p.updated_by = ctx.user_id
        _first_name_audit(db, ctx, p, old, new_first)
        db.flush()
        db.refresh(p)
        return {"success": True, "message": f"Patient first name successfully updated to '{new_first}'",
                "data": L.patient_to_legacy(p, ctx, _visit_counts(db, ctx).get(p.id, 0))}


@router.get("/patients/{patient_ref}/audit-logs")
def patient_audit_logs(patient_ref: str, ctx: RequestContext = Depends(perm("patients.view"))):
    with tdb(ctx) as db:
        p = _get_patient(db, ctx, patient_ref, "Patient not found.")
        rows = db.execute(select(AuditLog, User.full_name).outerjoin(User, User.id == AuditLog.user_id).where(
            AuditLog.tenant_id == ctx.tenant_id, AuditLog.entity_type == "patient", AuditLog.entity_id == str(p.id),
            AuditLog.action == "patients.first_name_updated").order_by(AuditLog.id.desc())).all()
        return {"success": True, "data": [{
            "id": a.id, "entity_type": "patient", "entity_id": str(p.id), "action": "update_first_name",
            "field_name": "first_name", "old_value": (a.old_values or {}).get("first_name", ""),
            "new_value": (a.new_values or {}).get("first_name", ""),
            "performed_by": name or (a.new_values or {}).get("performed_by") or "Unknown user",
            "role": a.user_role or "", "created_at": L.format_timestamp(a.created_at),
        } for a, name in rows]}


@router.put("/patients/{patient_ref}")
def update_patient(patient_ref: str, data: dict, ctx: RequestContext = Depends(perm("patients.update"))):
    try:
        with tdb(ctx) as db:
            p = _get_patient(db, ctx, patient_ref)
            requested_first = data.get("first_name")
            old_first = p.first_name or ""
            if requested_first is not None and requested_first.strip() != old_first.strip():
                if not L.is_clinical(ctx):
                    fail(403, "Unauthorized: Only users with Doctor or Clinician role can edit patient first name.")
                p.first_name = requested_first.strip()
                _first_name_audit(db, ctx, p, old_first, p.first_name)
            new_code = str(data.get("patient_id") or "").strip()
            if new_code and new_code.upper() != (p.patient_code or "").upper():
                if _code_taken(db, ctx.tenant_id, new_code):
                    fail(400, "Patient ID already exists")
                p.patient_code, p.code_source = new_code, "manual"
            tracked = [f for f in L.PATIENT_TEXT_FIELDS] + ["street", "city", "zip_code", "dob", "age", "aadhaar_last4"]
            before = {f: getattr(p, f) for f in tracked}
            L.apply_patient_fields(p, data, creating=False)
            changed = [f for f in tracked if getattr(p, f) != before[f]]
            p.updated_by = ctx.user_id
            db.flush()
            if changed:
                # Field names only: demographic values are not copied into the audit trail.
                audit.record(db, action="patients.updated", module="patients", ctx=ctx, entity_type="patient",
                             entity_id=p.id, changed_fields=changed)
            db.refresh(p)
            return {"success": True, "data": L.patient_to_legacy(p, ctx, _visit_counts(db, ctx).get(p.id, 0))}
    except IntegrityError:
        fail(400, "Patient ID already exists")


@router.delete("/patients/{patient_ref}")
def delete_patient(patient_ref: str, ctx: RequestContext = Depends(perm("patients.archive"))):
    with tdb(ctx) as db:
        p = L.resolve_patient(db, patient_ref, ctx.tenant_id)
        if p is not None:
            now = utcnow()
            for model in (Visit, EchoScan, MedicalReport):
                db.execute(update(model).where(model.tenant_id == ctx.tenant_id, model.patient_id == p.id,
                                               model.archived_at.is_(None)).values(archived_at=now, archived_by=ctx.user_id))
            p.archived_at, p.archived_by, p.status = now, ctx.user_id, "archived"
            audit.record(db, action="patients.archived", module="patients", ctx=ctx, entity_type="patient", entity_id=p.id)
    return {"success": True, "message": "Patient deleted successfully"}


# =========================================================================== visits
@router.get("/visits")
def list_all_visits(ctx: RequestContext = Depends(perm("visits.view"))):
    with tdb(ctx) as db:
        tz = _tz(db, ctx)
        rows = db.scalars(select(Visit).where(_live(Visit, ctx)).order_by(Visit.created_at.desc())).all()
        return {"success": True, "data": [L.visit_to_legacy(v, tz) for v in rows]}


@router.get("/patients/{patient_ref}/visits")
def list_patient_visits(patient_ref: str, ctx: RequestContext = Depends(perm("visits.view"))):
    with tdb(ctx) as db:
        tz = _tz(db, ctx)
        p = L.resolve_patient(db, patient_ref, ctx.tenant_id)
        if p is None:
            return {"success": True, "data": []}
        rows = db.scalars(select(Visit).where(_live(Visit, ctx), Visit.patient_id == p.id)
                          .order_by(Visit.created_at.desc())).all()
        return {"success": True, "data": [L.visit_to_legacy(v, tz) for v in rows]}


def _int_field(data: dict, key: str) -> int:
    value = data.get(key, 0)
    return int(value) if str(value).isdigit() else 0


@router.post("/patients/{patient_ref}/visits")
def add_visit(patient_ref: str, data: dict, ctx: RequestContext = Depends(perm("visits.create"))):
    with tdb(ctx) as db:
        tz = _tz(db, ctx)
        p = _get_patient(db, ctx, patient_ref)
        raw_date = data.get("visit_date") or datetime.now(tz).replace(tzinfo=None).isoformat()
        visit_date = L.parse_local_datetime(raw_date, tz)
        if visit_date is None:
            fail(400, "Invalid visit date")
        scan_type = data.get("scan_type") or data.get("visit_type", "Adult Echo")
        v = Visit(tenant_id=ctx.tenant_id, branch_id=ctx.branch_id, patient_id=p.id,
                  visit_code=next_code(db, ctx.tenant_id, "visit", branch_id=ctx.branch_id),
                  visit_date=visit_date, visit_type=scan_type, scan_type=scan_type,
                  report_template=data.get("report_template", "Standard Echo Report"),
                  legacy_doctor_id=L.to_int(data.get("doctor_id")), diagnosis=data.get("diagnosis", ""),
                  notes=data.get("notes", ""), referral_doctor=data.get("referral_doctor", ""),
                  image_count=_int_field(data, "image_count"), avi=_int_field(data, "avi"),
                  pregnancy=_int_field(data, "pregnancy"), ob=data.get("ob", ""),
                  created_by=ctx.user_id, updated_by=ctx.user_id)
        db.add(v)
        db.flush()
        p.last_visit_date = visit_date.astimezone(tz).date()
        L.create_notification(db, ctx.tenant_id, target_role="front_desk", category="Appointment",
                              title="New Appointment Booked",
                              message=f"{L.patient_display_name(p)} scheduled for {scan_type} on {str(raw_date).replace('T', ' ')[:16]}.",
                              patient_id=p.id, visit_id=v.id, link=f"/visits?patient={p.id}",
                              event_key=f"visit_created:{v.id}", branch_id=v.branch_id)
        audit.record(db, action="visits.created", module="visits", ctx=ctx, entity_type="visit", entity_id=v.id)
        db.refresh(v)
        return {"success": True, "data": L.visit_to_legacy(v, tz)}


def _get_visit(db: Session, ctx: RequestContext, patient: Patient, visit_ref: str) -> Visit | None:
    v = L.resolve_visit(db, visit_ref, ctx.tenant_id)
    if v is None or v.patient_id != patient.id or not _visible(ctx, v):
        return None
    return v


@router.put("/patients/{patient_ref}/visits/{visit_ref}")
def update_visit(patient_ref: str, visit_ref: str, data: dict, ctx: RequestContext = Depends(perm("visits.update"))):
    with tdb(ctx) as db:
        tz = _tz(db, ctx)
        p = _get_patient(db, ctx, patient_ref)
        v = _get_visit(db, ctx, p, visit_ref)
        if v is None:
            fail(404, "Visit not found")
        old_date = L.format_local_datetime(v.visit_date, tz)
        scan_type = data.get("scan_type") or data.get("visit_type", "Adult Echo")
        new_raw = str(data.get("visit_date") or "")
        if new_raw:
            parsed = L.parse_local_datetime(new_raw, tz)
            if parsed is None:
                fail(400, "Invalid visit date")
            v.visit_date = parsed
        v.visit_type = v.scan_type = scan_type
        v.report_template = data.get("report_template", "Standard Echo Report")
        for key in ("diagnosis", "notes", "referral_doctor"):
            if key in data:
                setattr(v, key, data.get(key))
        if "doctor_id" in data:
            v.legacy_doctor_id = L.to_int(data.get("doctor_id"))
        for key in ("image_count", "avi", "pregnancy"):
            if key in data:
                setattr(v, key, _int_field(data, key))
        if "ob" in data:
            v.ob = data.get("ob", "")
        status_str = str(data.get("status") or "").strip().lower()
        if status_str in L.VISIT_STATUS_FROM_LEGACY:
            v.status = L.VISIT_STATUS_FROM_LEGACY[status_str]
        v.updated_by = ctx.user_id
        db.flush()
        new_date = L.format_local_datetime(v.visit_date, tz)
        pname = L.patient_display_name(p)
        common = dict(target_role="front_desk", category="Appointment", patient_id=p.id, visit_id=v.id,
                      link=f"/visits?patient={p.id}", branch_id=v.branch_id)
        if status_str in ("cancelled", "canceled"):
            L.create_notification(db, ctx.tenant_id, title="Patient Appointment Cancelled", priority="urgent",
                                  message=f"{pname}'s {scan_type} appointment was cancelled.",
                                  event_key=f"visit_cancelled:{v.id}:{new_raw}", **common)
        elif status_str in ("no-show", "no_show", "noshow", "did not arrive"):
            L.create_notification(db, ctx.tenant_id, title="Patient Did Not Arrive (No-Show)", priority="urgent",
                                  message=f"{pname} did not arrive for {scan_type} appointment.",
                                  event_key=f"visit_noshow:{v.id}", **common)
        elif status_str in ("modification_requested", "cancellation_requested"):
            L.create_notification(db, ctx.tenant_id, title="Appointment Modification Request",
                                  message=f"Modification or cancellation requested for {pname}'s {scan_type} visit.",
                                  event_key=f"visit_modreq:{v.id}:{status_str}", **common)
        elif (new_raw and old_date != new_date) or status_str == "rescheduled":
            L.create_notification(db, ctx.tenant_id, title="Patient Appointment Rescheduled",
                                  message=f"{pname}'s {scan_type} appointment rescheduled to {new_raw.replace('T', ' ')[:16]}.",
                                  event_key=f"visit_rescheduled:{v.id}:{new_raw}", **common)
        audit.record(db, action="visits.updated", module="visits", ctx=ctx, entity_type="visit", entity_id=v.id)
        db.refresh(v)
        return {"success": True, "data": L.visit_to_legacy(v, tz)}


@router.delete("/patients/{patient_ref}/visits/{visit_ref}")
def delete_visit(patient_ref: str, visit_ref: str,
                 ctx: RequestContext = Depends(perm("visits.archive", "visits.update", any_of=True))):
    with tdb(ctx) as db:
        p = L.resolve_patient(db, patient_ref, ctx.tenant_id)
        v = _get_visit(db, ctx, p, visit_ref) if p else None
        if v is not None:
            v.archived_at, v.archived_by = utcnow(), ctx.user_id
            L.create_notification(db, ctx.tenant_id, target_role="front_desk", category="Appointment",
                                  title="Patient Appointment Cancelled",
                                  message=f"{L.patient_display_name(p)}'s {v.scan_type or 'Echo'} appointment was cancelled/removed.",
                                  patient_id=p.id, visit_id=v.id, link=f"/visits?patient={p.id}",
                                  event_key=f"visit_deleted:{v.id}", branch_id=v.branch_id)
            audit.record(db, action="visits.archived", module="visits", ctx=ctx, entity_type="visit", entity_id=v.id)
    return {"success": True, "message": "Visit deleted successfully"}


# =========================================================================== scans
@router.get("/scans")
def list_scans(ctx: RequestContext = Depends(perm("scans.view"))):
    with tdb(ctx) as db:
        tz = _tz(db, ctx)
        rows = db.scalars(select(EchoScan).where(_live(EchoScan, ctx)).order_by(EchoScan.created_at.desc())).all()
        return {"success": True, "data": [L.scan_to_legacy(s, tz) for s in rows]}


@router.get("/scans/patient/{patient_ref}")
def list_patient_scans(patient_ref: str, ctx: RequestContext = Depends(perm("scans.view"))):
    with tdb(ctx) as db:
        tz = _tz(db, ctx)
        p = L.resolve_patient(db, patient_ref, ctx.tenant_id)
        if p is None:
            return {"success": True, "data": []}
        rows = db.scalars(select(EchoScan).where(_live(EchoScan, ctx), EchoScan.patient_id == p.id)
                          .order_by(EchoScan.created_at.desc())).all()
        return {"success": True, "data": [L.scan_to_legacy(s, tz) for s in rows]}


def _get_scan(db: Session, ctx: RequestContext, scan_ref: str) -> EchoScan:
    s = L.resolve_scan(db, scan_ref, ctx.tenant_id)
    if not _visible(ctx, s):
        fail(404, "Scan not found")
    return s


@router.get("/scans/{scan_ref}")
def get_scan(scan_ref: str, ctx: RequestContext = Depends(perm("scans.view"))):
    with tdb(ctx) as db:
        return {"success": True, "data": L.scan_to_legacy(_get_scan(db, ctx, scan_ref), _tz(db, ctx))}


def _apply_scan_fields(s: EchoScan, data: dict, *, creating: bool) -> None:
    for legacy_key, attr in L.SCAN_TEXT_FIELDS.items():
        if creating or legacy_key in data:
            setattr(s, attr, data.get(legacy_key, "") if creating else data.get(legacy_key))
    for legacy_key, attr in L.SCAN_FLAG_FIELDS.items():
        if creating:
            setattr(s, attr, L.flag(data.get(legacy_key, legacy_key == "normal")))
        elif legacy_key in data:
            setattr(s, attr, L.flag(data.get(legacy_key)))
    findings = L.findings_from_payload(data)
    if creating or findings is not None:
        s.findings = findings if findings is not None else ""
        s.clinical_data = L.parse_findings(s.findings)
    if creating or data.get("status") is not None:
        s.legacy_status = data.get("status") or "draft"
        s.status = L.scan_status_from_legacy(s.legacy_status)


@router.post("/scans")
def create_scan(data: dict, ctx: RequestContext = Depends(perm("scans.create"))):
    scan_type = data.get("scan_type") or "Adult Echo"
    if scan_type not in SCAN_TYPES:
        fail(400, f"Unsupported scan type '{scan_type}'")
    with tdb(ctx) as db:
        tz = _tz(db, ctx)
        p = _get_patient(db, ctx, data.get("patient_id"))
        require_scan_type(db, ctx.tenant_id, scan_type)
        enforce_limit(db, ctx.tenant_id, "scan")
        v = L.resolve_visit(db, data.get("visit_id"), ctx.tenant_id)
        if v is not None and v.patient_id != p.id:
            v = None
        branch_id = v.branch_id if v is not None and v.branch_id else ctx.branch_id
        scan_date = L.parse_local_datetime(data.get("scan_date"), tz) or utcnow()
        s = EchoScan(tenant_id=ctx.tenant_id, branch_id=branch_id, patient_id=p.id, visit_id=v.id if v else None,
                     scan_type=scan_type, scan_date=scan_date,
                     scan_code=next_code(db, ctx.tenant_id, "scan", branch_id=branch_id),
                     created_by=ctx.user_id, updated_by=ctx.user_id)
        _apply_scan_fields(s, data, creating=True)
        db.add(s)
        db.flush()
        L.emit_clinical_study_notifications(db, ctx.tenant_id, patient=p, patient_ref=p.id, visit_id=s.visit_id or "",
                                            scan_id=s.id, scan_type=scan_type, status=s.legacy_status,
                                            abnormal=s.abnormal, is_new=True)
        audit.record(db, action="scans.created", module="scans", ctx=ctx, entity_type="scan", entity_id=s.id,
                     new_values={"scan_type": scan_type, "status": s.legacy_status})
        db.refresh(s)
        return {"success": True, "data": L.scan_to_legacy(s, tz)}


@router.put("/scans/{scan_ref}")
def update_scan(scan_ref: str, data: dict, ctx: RequestContext = Depends(perm("scans.update"))):
    with tdb(ctx) as db:
        tz = _tz(db, ctx)
        s = _get_scan(db, ctx, scan_ref)
        if s.status in ("signed", "released"):
            fail(409, "This study has been signed and can no longer be edited. Create an amendment instead.")
        if data.get("patient_id"):
            p = L.resolve_patient(db, data.get("patient_id"), ctx.tenant_id)
            if p is None:
                fail(404, "Patient not found")
            s.patient_id = p.id
        else:
            p = db.get(Patient, s.patient_id)
        if "visit_id" in data:
            v = L.resolve_visit(db, data.get("visit_id"), ctx.tenant_id)
            s.visit_id = v.id if v is not None and v.patient_id == s.patient_id else None
        if data.get("scan_type"):
            if data["scan_type"] not in SCAN_TYPES:
                fail(400, f"Unsupported scan type '{data['scan_type']}'")
            s.scan_type = data["scan_type"]
        if data.get("scan_date"):
            s.scan_date = L.parse_local_datetime(data.get("scan_date"), tz) or s.scan_date
        old_status = s.legacy_status
        _apply_scan_fields(s, data, creating=False)
        s.updated_by = ctx.user_id
        db.flush()
        L.emit_clinical_study_notifications(db, ctx.tenant_id, patient=p, patient_ref=data.get("patient_id"),
                                            visit_id=data.get("visit_id"), scan_id=s.id,
                                            scan_type=data.get("scan_type") or "Echo", status=data.get("status") or "",
                                            abnormal=L.flag(data.get("abnormal")), is_new=False)
        audit.record(db, action="scans.updated", module="scans", ctx=ctx, entity_type="scan", entity_id=s.id,
                     old_values={"status": old_status}, new_values={"status": s.legacy_status})
        db.refresh(s)
        return {"success": True, "data": L.scan_to_legacy(s, tz)}


@router.delete("/scans/{scan_ref}")
def delete_scan(scan_ref: str, ctx: RequestContext = Depends(perm("scans.archive", "scans.approve", any_of=True))):
    with tdb(ctx) as db:
        s = L.resolve_scan(db, scan_ref, ctx.tenant_id)
        if _visible(ctx, s):
            s.archived_at, s.archived_by = utcnow(), ctx.user_id
            audit.record(db, action="scans.archived", module="scans", ctx=ctx, entity_type="scan", entity_id=s.id)
    return {"success": True, "message": "Scan deleted successfully"}


# =========================================================================== referral doctors
def _referral_to_legacy(d: ReferralDoctor) -> dict[str, Any]:
    return {"id": str(d.id), "name": d.name, "qualification": d.qualification or "", "specialty": d.specialty or "",
            "hospital": d.hospital or "", "clinic_address": d.clinic_address or "", "phone": d.phone or "",
            "email": d.email or "", "registration_number": d.registration_number or "",
            "created_at": L.format_timestamp(d.created_at), "updated_at": L.format_timestamp(d.updated_at)}


def _referral_values(data: dict) -> dict[str, Any]:
    name = (data.get("name") or "").strip()
    if not name:
        if data.get("doctor_type") == "hospital" or data.get("institution_name"):
            name = (data.get("institution_name") or "").strip()
        else:
            parts = [data.get("salutation"), data.get("first_name"), data.get("middle_name"), data.get("last_name")]
            name = " ".join(str(x).strip() for x in parts if x and str(x).strip())
    if not name:
        name = (data.get("hospital") or data.get("parent_institution") or "Unknown Referral").strip()
    return {
        "name": name,
        "entity_type": "Hospital" if data.get("doctor_type") == "hospital" else "Doctor",
        "hospital": (data.get("hospital") or data.get("institution_name") or data.get("parent_institution") or "").strip(),
        "specialty": (data.get("specialty") or data.get("speciality") or "").strip(),
        "registration_number": (data.get("registration_number") or data.get("reg_no") or "").strip(),
        "clinic_address": (data.get("clinic_address") or data.get("district_city") or data.get("street") or "").strip(),
        "phone": (data.get("phone") or data.get("mobile") or data.get("phone1") or "").strip(),
        "email": (data.get("email") or "").strip(),
        "qualification": (data.get("qualification") or "").strip(),
    }


@router.get("/referral-doctors")
def list_referrals(ctx: RequestContext = Depends(perm("referrals.view"))):
    with tdb(ctx) as db:
        rows = db.scalars(select(ReferralDoctor).where(_live(ReferralDoctor, ctx))
                          .order_by(ReferralDoctor.created_at.desc())).all()
        return {"success": True, "data": [_referral_to_legacy(d) for d in rows]}


@router.get("/referral-doctors/{ref}")
def get_referral(ref: str, ctx: RequestContext = Depends(perm("referrals.view"))):
    with tdb(ctx) as db:
        d = L.resolve(db, ReferralDoctor, ref, ctx.tenant_id)
        if d is None:
            fail(404, "Referral doctor not found")
        return {"success": True, "data": _referral_to_legacy(d)}


@router.post("/referral-doctors")
def create_referral(data: dict, ctx: RequestContext = Depends(perm("referrals.create"))):
    with tdb(ctx) as db:
        d = ReferralDoctor(tenant_id=ctx.tenant_id, created_by=ctx.user_id, updated_by=ctx.user_id, **_referral_values(data))
        db.add(d)
        db.flush()
        audit.record(db, action="referrals.created", module="referrals", ctx=ctx, entity_type="referral_doctor", entity_id=d.id)
        db.refresh(d)
        return {"success": True, "data": _referral_to_legacy(d)}


@router.put("/referral-doctors/{ref}")
def update_referral(ref: str, data: dict, ctx: RequestContext = Depends(perm("referrals.update"))):
    with tdb(ctx) as db:
        d = L.resolve(db, ReferralDoctor, ref, ctx.tenant_id)
        if d is None:
            return {"success": True, "data": None}
        for key, value in _referral_values(data).items():
            setattr(d, key, value)
        d.updated_by = ctx.user_id
        db.flush()
        audit.record(db, action="referrals.updated", module="referrals", ctx=ctx, entity_type="referral_doctor", entity_id=d.id)
        db.refresh(d)
        return {"success": True, "data": _referral_to_legacy(d)}


@router.delete("/referral-doctors/{ref}")
def delete_referral(ref: str, ctx: RequestContext = Depends(perm("referrals.archive"))):
    with tdb(ctx) as db:
        d = L.resolve(db, ReferralDoctor, ref, ctx.tenant_id)
        if d is not None:
            d.archived_at, d.archived_by, d.status = utcnow(), ctx.user_id, "inactive"
            audit.record(db, action="referrals.archived", module="referrals", ctx=ctx, entity_type="referral_doctor", entity_id=d.id)
    return {"success": True, "message": "Referral doctor deleted successfully"}


# =========================================================================== options
def _option_routes(path: str, model, key: str):
    def to_legacy(o) -> dict[str, Any]:
        return {"id": str(o.id), key: getattr(o, key), "value": o.value, "created_at": L.format_timestamp(o.created_at)}

    @router.get(path)
    def list_options(request: Request, ctx: RequestContext = Depends(perm("patients.view", "settings.view", any_of=True))):
        selector = request.query_params.get(key)
        with tdb(ctx) as db:
            stmt = select(model).where(model.tenant_id == ctx.tenant_id)
            if selector:
                stmt = stmt.where(getattr(model, key) == selector)
            rows = db.scalars(stmt.order_by(model.created_at, model.value)).all()
            return {"success": True, "data": [to_legacy(o) for o in rows]}

    @router.post(path)
    def create_option(data: dict, ctx: RequestContext = Depends(perm("patients.create", "settings.manage", any_of=True))):
        selector, value = data.get(key), data.get("value")
        if not selector or value is None or str(value).strip() == "":
            fail(400, f"Both {key} and value are required")
        with tdb(ctx) as db:
            existing = db.scalars(select(model).where(model.tenant_id == ctx.tenant_id, getattr(model, key) == selector,
                                                      model.value == str(value))).first()
            if existing is None:
                existing = model(tenant_id=ctx.tenant_id, value=str(value), **{key: selector})
                db.add(existing)
                db.flush()
                db.refresh(existing)
            return {"success": True, "data": to_legacy(existing)}


_option_routes("/custom-options", CustomOption, "field")
_option_routes("/lookup-options", LookupOption, "category")


# =========================================================================== settings
SETTINGS_FIELDS = ("company_name", "short_name", "registration_no", "tax_id", "comments", "inactive", "street", "area",
                   "area_po", "zip_code", "city", "state", "country", "phone", "mobile", "fax", "email", "id_mode",
                   "auto_start", "auto_backup", "centre_name", "date_format", "font", "font_size", "report_type",
                   "normal_comments")
BOOL_SETTINGS = {"inactive", "auto_start", "auto_backup"}


def _settings_to_legacy(row: HospitalSettings, seq: NumberingSequence) -> dict[str, Any]:
    data: dict[str, Any] = {f: getattr(row, f) for f in SETTINGS_FIELDS}
    for f in BOOL_SETTINGS:
        data[f] = 1 if data[f] else 0
    data.update({"id": str(row.id), "prefix": seq.prefix, "next_number": seq.current_value + 1, "pad_length": seq.padding,
                 "imageConfig": row.image_config, "created_at": L.format_timestamp(row.created_at),
                 "updated_at": L.format_timestamp(row.updated_at), "patient_id_format": seq.format})
    return data


@router.get("/settings")
def get_settings_legacy(ctx: RequestContext = Depends(perm("settings.view", "patients.view", any_of=True))):
    with tdb(ctx) as db:
        return {"success": True, "data": _settings_to_legacy(_settings_row(db, ctx.tenant_id),
                                                            _patient_sequence(db, ctx.tenant_id, lock=False))}


@router.get("/settings/next-patient-id")
def next_patient_id(ctx: RequestContext = Depends(perm("patients.create", "patients.view", any_of=True))):
    with tdb(ctx) as db:
        code, value, seq = _preview_patient_code(db, ctx.tenant_id)
        row = _settings_row(db, ctx.tenant_id)
        return {"success": True, "data": {"patient_id": code, "id_mode": row.id_mode, "prefix": seq.prefix,
                                          "next_number": value, "pad_length": seq.padding}}


@router.put("/settings")
def save_settings(data: dict, ctx: RequestContext = Depends(perm("settings.manage"))):
    with tdb(ctx) as db:
        row = _settings_row(db, ctx.tenant_id)
        seq = _patient_sequence(db, ctx.tenant_id, lock=True)
        changed = []
        for f in SETTINGS_FIELDS:
            if f in data:
                value = L.flag(data[f]) if f in BOOL_SETTINGS else data[f]
                if getattr(row, f) != value:
                    setattr(row, f, value)
                    changed.append(f)
        if "imageConfig" in data:
            row.image_config = data["imageConfig"] if isinstance(data["imageConfig"], (dict, list)) else None
            changed.append("imageConfig")
        if data.get("prefix") is not None and str(data["prefix"]).strip():
            seq.prefix = str(data["prefix"]).strip()
            changed.append("prefix")
        if L.to_int(data.get("pad_length")) and 1 <= L.to_int(data.get("pad_length")) <= 12:
            seq.padding = L.to_int(data.get("pad_length"))
            changed.append("pad_length")
        if L.to_int(data.get("next_number")) and L.to_int(data.get("next_number")) >= 1:
            seq.current_value = L.to_int(data.get("next_number")) - 1
            changed.append("next_number")
        db.flush()
        if changed:
            audit.record(db, action="settings.updated", module="settings", ctx=ctx, entity_type="hospital_settings",
                         entity_id=row.id, changed_fields=sorted(set(changed)))
        db.refresh(row)
        return {"success": True, "message": "Settings saved", "data": _settings_to_legacy(row, seq)}


# =========================================================================== report templates
def _template_to_legacy(t: ReportTemplate) -> dict[str, Any]:
    return {"id": str(t.id), "title": t.title, "scan_type": t.scan_type, "layout": t.layout, "views": t.views,
            "created_at": L.format_timestamp(t.created_at), "updated_at": L.format_timestamp(t.updated_at)}


def _views(value: Any) -> Any:
    if isinstance(value, (list, dict)):
        return value
    if isinstance(value, str):
        try:
            import json
            return json.loads(value)
        except ValueError:
            return []
    return []


@router.get("/report-templates")
def list_templates(ctx: RequestContext = Depends(perm("templates.view", "reports.view", any_of=True))):
    with tdb(ctx) as db:
        rows = db.scalars(select(ReportTemplate).where(_live(ReportTemplate, ctx)).order_by(ReportTemplate.created_at.desc())).all()
        return {"success": True, "data": [_template_to_legacy(t) for t in rows]}


@router.post("/report-templates")
def create_template(data: dict, ctx: RequestContext = Depends(perm("templates.manage"))):
    with tdb(ctx) as db:
        t = ReportTemplate(tenant_id=ctx.tenant_id, title=data.get("title") or "Untitled template",
                           scan_type=data.get("scan_type"), layout=data.get("layout"), views=_views(data.get("views", [])),
                           created_by=ctx.user_id, updated_by=ctx.user_id)
        db.add(t)
        db.flush()
        db.refresh(t)
        return {"success": True, "data": _template_to_legacy(t)}


@router.put("/report-templates/{ref}")
def update_template(ref: str, data: dict, ctx: RequestContext = Depends(perm("templates.manage"))):
    with tdb(ctx) as db:
        t = L.resolve(db, ReportTemplate, ref, ctx.tenant_id)
        if t is None:
            fail(404, "Template not found")
        t.title = data.get("title") or t.title
        t.scan_type, t.layout, t.views = data.get("scan_type"), data.get("layout"), _views(data.get("views", []))
        t.updated_by = ctx.user_id
        db.flush()
        db.refresh(t)
        return {"success": True, "data": _template_to_legacy(t)}


@router.delete("/report-templates/{ref}")
def delete_template(ref: str, ctx: RequestContext = Depends(perm("templates.manage"))):
    with tdb(ctx) as db:
        t = L.resolve(db, ReportTemplate, ref, ctx.tenant_id)
        if t is not None:
            t.archived_at, t.archived_by = utcnow(), ctx.user_id
    return {"success": True, "message": "Template deleted"}


def _narrative_routes(path: str, model, label: str):
    def to_legacy(t) -> dict[str, Any]:
        return {"id": str(t.id), "name": t.name, "content": t.content,
                "created_at": L.format_timestamp(t.created_at), "updated_at": L.format_timestamp(t.updated_at)}

    def validate(data: dict) -> tuple[str, str]:
        name, content = (data.get("name") or "").strip(), (data.get("content") or "").strip()
        if not name:
            fail(400, "Template name is required")
        if not content:
            fail(400, "Template content is required")
        return name, content

    def duplicate(db: Session, ctx: RequestContext, name: str, exclude=None) -> bool:
        stmt = select(func.count()).select_from(model).where(model.tenant_id == ctx.tenant_id,
                                                             func.lower(func.trim(model.name)) == name.lower())
        if exclude is not None:
            stmt = stmt.where(model.id != exclude)
        return bool(db.scalar(stmt))

    @router.get(path)
    def list_items(ctx: RequestContext = Depends(perm("templates.view", "reports.view", any_of=True))):
        with tdb(ctx) as db:
            rows = db.scalars(select(model).where(model.tenant_id == ctx.tenant_id).order_by(model.updated_at.desc())).all()
            return {"success": True, "data": [to_legacy(t) for t in rows]}

    @router.post(path)
    def create_item(data: dict, ctx: RequestContext = Depends(perm("templates.manage"))):
        name, content = validate(data)
        with tdb(ctx) as db:
            if duplicate(db, ctx, name):
                fail(400, f"A {label} template with this name already exists")
            t = model(tenant_id=ctx.tenant_id, name=name, content=content)
            db.add(t)
            db.flush()
            db.refresh(t)
            return {"success": True, "data": to_legacy(t)}

    @router.put(path + "/{ref}")
    def update_item(ref: str, data: dict, ctx: RequestContext = Depends(perm("templates.manage"))):
        name, content = validate(data)
        with tdb(ctx) as db:
            t = L.resolve(db, model, ref, ctx.tenant_id)
            if t is None:
                fail(404, f"{label.capitalize()} template not found")
            if duplicate(db, ctx, name, exclude=t.id):
                fail(400, f"A {label} template with this name already exists")
            t.name, t.content = name, content
            db.flush()
            db.refresh(t)
            return {"success": True, "data": to_legacy(t)}

    @router.delete(path + "/{ref}")
    def delete_item(ref: str, ctx: RequestContext = Depends(perm("templates.manage"))):
        with tdb(ctx) as db:
            t = L.resolve(db, model, ref, ctx.tenant_id)
            if t is not None:
                db.delete(t)
        return {"success": True, "message": f"{label.capitalize()} template deleted"}


_narrative_routes("/disclaimer-templates", DisclaimerTemplate, "disclaimer")
_narrative_routes("/impression-templates", ImpressionTemplate, "final impression")


# =========================================================================== z-score references
_ZSCORE_ORDER = {key: i for i, (key, *_rest) in enumerate(DEFAULT_ZSCORE_PARAMETERS)}


def _zscore_rows(db: Session, ctx: RequestContext) -> list[dict[str, Any]]:
    rows = db.scalars(select(ZScoreReference).where(ZScoreReference.tenant_id == ctx.tenant_id)).all()
    rows = sorted(rows, key=lambda r: (r.legacy_id if r.legacy_id is not None else 10_000 + _ZSCORE_ORDER.get(r.parameter_key, 999),
                                       r.parameter_name))
    return [{"id": str(r.id), "parameter_key": r.parameter_key, "parameter_name": r.parameter_name, "mean": r.mean,
             "standard_deviation": r.standard_deviation, "unit": r.unit, "report_type": r.report_type,
             "updated_at": L.format_timestamp(r.updated_at)} for r in rows]


@router.get("/settings/zscore-references")
def get_zscores(ctx: RequestContext = Depends(perm("settings.view", "scans.view", any_of=True))):
    with tdb(ctx) as db:
        return {"success": True, "data": _zscore_rows(db, ctx)}


@router.put("/settings/zscore-references")
def save_zscores(data: dict, ctx: RequestContext = Depends(compat_ctx)):
    # Legacy rule: Doctor, Clinician or Admin.
    if not (L.is_clinical(ctx) or ctx.can("settings.manage")):
        fail(403, "Unauthorized: Only Doctor, Clinician, or Admin role can configure Z-score references.")
    check(ctx, "scans.update", "reports.approve", "settings.manage", any_of=True)
    items = data.get("references") or data.get("items")
    if not isinstance(items, list):
        fail(400, "Invalid data: expected a list of reference parameters.")
    with tdb(ctx) as db:
        by_key = {r.parameter_key: r for r in db.scalars(select(ZScoreReference).where(ZScoreReference.tenant_id == ctx.tenant_id))}
        for item in items:
            key = item.get("parameter_key")
            if not key or key not in by_key:
                continue
            raw_mean, raw_sd = item.get("mean"), item.get("standard_deviation")
            empty = lambda v: v is None or str(v).strip() == ""
            if empty(raw_mean) and empty(raw_sd):
                mean = sd = None
            else:
                if empty(raw_mean) or empty(raw_sd):
                    fail(400, f"Both Mean and Standard Deviation are required when configuring '{key}'.")
                try:
                    mean, sd = float(raw_mean), float(raw_sd)
                except (TypeError, ValueError):
                    fail(400, f"Mean and Standard Deviation must be valid numbers for '{key}'.")
                if sd <= 0:
                    fail(400, f"Standard Deviation must be greater than zero for '{key}'.")
            row = by_key[key]
            row.mean, row.standard_deviation = mean, sd
            if item.get("unit"):
                row.unit = item["unit"]
            row.updated_at = utcnow()
        db.flush()
        audit.record(db, action="settings.zscore_updated", module="settings", ctx=ctx, entity_type="zscore_references")
        return {"success": True, "message": "Z-score references updated successfully.", "data": _zscore_rows(db, ctx)}


# =========================================================================== clinical reports
def _report_to_legacy(r: MedicalReport) -> dict[str, Any]:
    return {"id": str(r.id), "patient_id": str(r.patient_id), "scan_id": str(r.scan_id) if r.scan_id else None,
            "scan_type": r.scan_type, "report_title": r.report_title, "findings": r.findings, "conclusion": r.conclusion,
            "status": r.legacy_status if r.legacy_status is not None else r.status,
            "created_at": L.format_timestamp(r.created_at), "updated_at": L.format_timestamp(r.updated_at),
            "report_code": r.report_code, "workflow_status": r.status}


def _report_status(data: dict, default: str | None) -> tuple[str | None, bool]:
    inner = data.get("data") if isinstance(data.get("data"), dict) else {}
    report_done = inner.get("reportDone") or ""
    status = data.get("status") or inner.get("investigationStatus") or None
    if status is None and default is not None:
        status = "In Progress" if str(report_done).strip().lower() == "in progress" else default
    completed = status == "Completed" or report_done == "Completed" or bool(data.get("reportCompleted")) or bool(inner.get("reportCompleted"))
    return status, completed


@router.get("/clinical-reports")
def list_reports(patient_id: Optional[str] = Query(None), scan_type: Optional[str] = Query(None),
                 ctx: RequestContext = Depends(perm("reports.view"))):
    with tdb(ctx) as db:
        stmt = select(MedicalReport).where(_live(MedicalReport, ctx))
        if patient_id is not None:
            p = L.resolve_patient(db, patient_id, ctx.tenant_id)
            if p is None:
                return {"success": True, "data": []}
            stmt = stmt.where(MedicalReport.patient_id == p.id)
        if scan_type is not None:
            stmt = stmt.where(MedicalReport.scan_type == scan_type)
        rows = db.scalars(stmt.order_by(MedicalReport.created_at, MedicalReport.legacy_id)).all()
        return {"success": True, "data": [_report_to_legacy(r) for r in rows]}


@router.get("/clinical-reports/{ref}")
def get_report(ref: str, ctx: RequestContext = Depends(perm("reports.view"))):
    with tdb(ctx) as db:
        r = L.resolve(db, MedicalReport, ref, ctx.tenant_id, code_attr="report_code")
        if not _visible(ctx, r):
            fail(404, "Report not found")
        return {"success": True, "data": _report_to_legacy(r)}


@router.post("/clinical-reports")
def create_report(data: dict, ctx: RequestContext = Depends(perm("reports.create"))):
    status, completed = _report_status(data, default="draft")
    if completed and not L.is_clinical(ctx):
        fail(403, "Unauthorized: Only users with Doctor or Clinician role can mark report as Completed.")
    with tdb(ctx) as db:
        scan = L.resolve_scan(db, data.get("scan_id"), ctx.tenant_id)
        patient = L.resolve_patient(db, data.get("patient_id"), ctx.tenant_id)
        if patient is None and scan is not None:
            patient = db.get(Patient, scan.patient_id)
        if patient is None:
            fail(400, "Patient not found for this report")
        if scan is not None and scan.patient_id != patient.id:
            scan = None
        branch_id = scan.branch_id if scan is not None and scan.branch_id else ctx.branch_id
        r = MedicalReport(tenant_id=ctx.tenant_id, branch_id=branch_id, patient_id=patient.id,
                          scan_id=scan.id if scan else None, visit_id=scan.visit_id if scan else None,
                          report_code=next_code(db, ctx.tenant_id, "report", branch_id=branch_id),
                          scan_type=data.get("scan_type"), report_title=data.get("report_title"),
                          findings=data.get("findings"), conclusion=data.get("conclusion"),
                          legacy_status=status, status=L.report_status_from_legacy(status),
                          created_by=ctx.user_id, updated_by=ctx.user_id)
        db.add(r)
        db.flush()
        inner = data.get("data") if isinstance(data.get("data"), dict) else {}
        L.emit_clinical_study_notifications(db, ctx.tenant_id, patient=patient, patient_ref=data.get("patient_id"),
                                            visit_id=data.get("visit_id"), scan_id=data.get("scan_id"),
                                            scan_type=data.get("scan_type") or "Echo", status=status,
                                            abnormal=L.flag(inner.get("abnormal")), is_new=False, report_id=r.id)
        audit.record(db, action="reports.created", module="reports", ctx=ctx, entity_type="report", entity_id=r.id,
                     new_values={"status": status})
        db.refresh(r)
        return {"success": True, "data": _report_to_legacy(r)}


@router.put("/clinical-reports/{ref}")
def update_report(ref: str, data: dict, ctx: RequestContext = Depends(perm("reports.update"))):
    status, completed = _report_status(data, default=None)
    if completed and not L.is_clinical(ctx):
        fail(403, "Unauthorized: Only users with Doctor or Clinician role can mark report as Completed.")
    with tdb(ctx) as db:
        r = L.resolve(db, MedicalReport, ref, ctx.tenant_id, code_attr="report_code")
        if not _visible(ctx, r):
            fail(404, "Report not found")
        if r.status in ("signed", "released"):
            fail(409, "This report has been signed and can no longer be edited. Create an amendment instead.")
        old_status = r.legacy_status
        for key in ("scan_type", "report_title", "findings", "conclusion"):
            if key in data:
                setattr(r, key, data.get(key))
        if status:
            r.legacy_status, r.status = status, L.report_status_from_legacy(status)
        r.updated_by = ctx.user_id
        db.flush()
        inner = data.get("data") if isinstance(data.get("data"), dict) else {}
        patient = db.get(Patient, r.patient_id)
        L.emit_clinical_study_notifications(db, ctx.tenant_id, patient=patient, patient_ref=data.get("patient_id"),
                                            visit_id=data.get("visit_id"), scan_id=data.get("scan_id"),
                                            scan_type=data.get("scan_type") or "Echo", status=status or "",
                                            abnormal=L.flag(inner.get("abnormal")), is_new=False, report_id=r.id)
        audit.record(db, action="reports.updated", module="reports", ctx=ctx, entity_type="report", entity_id=r.id,
                     old_values={"status": old_status}, new_values={"status": r.legacy_status})
        db.refresh(r)
        return {"success": True, "data": _report_to_legacy(r)}


@router.delete("/clinical-reports/{ref}")
def delete_report(ref: str, ctx: RequestContext = Depends(perm("reports.archive", "reports.amend", any_of=True))):
    with tdb(ctx) as db:
        r = L.resolve(db, MedicalReport, ref, ctx.tenant_id, code_attr="report_code")
        if _visible(ctx, r):
            r.archived_at, r.archived_by = utcnow(), ctx.user_id
            audit.record(db, action="reports.archived", module="reports", ctx=ctx, entity_type="report", entity_id=r.id)
    return {"success": True, "message": "Report deleted"}


# =========================================================================== media
ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"}
ALLOWED_IMAGE_MIME_TYPES = {"image/jpeg", "image/jpg", "image/png", "image/webp", "image/bmp", "image/gif"}
MAX_IMAGE_FILE_SIZE = 15 * 1024 * 1024


def _valid_image(ext: str, content: bytes) -> bool:
    if ext in (".jpg", ".jpeg"):
        return content.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".gif":
        return content.startswith((b"GIF87a", b"GIF89a"))
    if ext == ".bmp":
        return content.startswith(b"BM")
    if ext == ".webp":
        return len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    return False


def _media_to_legacy(f: StoredFile, patient_code_by_id: dict | None = None) -> dict[str, Any]:
    url = f"/api/media-files/{f.id}?{storage.signed_query(f.tenant_id, f.id)}"
    return {"id": str(f.id), "patient_id": str(f.patient_id) if f.patient_id else "",
            "visit_id": str(f.visit_id) if f.visit_id else "", "name": f.original_name, "type": f.content_type,
            "size": f.size_bytes, "status": f.status if f.status != "ready" else "Uploaded", "url": url, "data_url": "",
            "source_type": f.source_type, "caption": f.caption or "", "stored_filename": str(f.id),
            "created_at": L.format_timestamp(f.created_at)}


@router.post("/media-upload")
@router.post("/report-images")
async def upload_media(file: UploadFile = File(...), patient_id: str = Form(""), visit_id: str = Form(""),
                       source_type: str = Form("local"), caption: str = Form(""),
                       ctx: RequestContext = Depends(perm("files.upload"))):
    original = os.path.basename(file.filename or "image").strip() or "image"
    _, ext = os.path.splitext(original.lower())
    content_type = (file.content_type or "").lower().strip()
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        fail(400, "Unsupported file format. Allowed formats: JPG, JPEG, PNG, WEBP, BMP, GIF.")
    if content_type and content_type not in ALLOWED_IMAGE_MIME_TYPES and not content_type.startswith("image/"):
        fail(400, "Unsupported image MIME type.")
    content = await file.read(MAX_IMAGE_FILE_SIZE + 1)
    if not content:
        fail(400, "Uploaded file is empty.")
    if len(content) > MAX_IMAGE_FILE_SIZE:
        fail(400, "File size exceeds the 15 MB limit.")
    if not _valid_image(ext, content):
        fail(400, "Invalid or corrupted image file.")
    with tdb(ctx) as db:
        enforce_limit(db, ctx.tenant_id, "storage")
        patient = L.resolve_patient(db, patient_id, ctx.tenant_id) if patient_id else None
        visit = L.resolve_visit(db, visit_id, ctx.tenant_id) if visit_id else None
        if visit is not None and (patient is None or visit.patient_id != patient.id):
            visit = None
        key = storage.build_key(ctx.tenant_id, "images", ext)
        sha = storage.put(key, content)
        resolved_mime = content_type if content_type.startswith("image/") else f"image/{ext.lstrip('.')}"
        f = StoredFile(tenant_id=ctx.tenant_id, branch_id=(visit.branch_id if visit else None) or ctx.branch_id,
                       patient_id=patient.id if patient else None, visit_id=visit.id if visit else None, kind="image",
                       storage_backend="local", storage_key=key, original_name=original, content_type=resolved_mime,
                       size_bytes=len(content), sha256=sha, caption=caption.strip() or None,
                       source_type=(source_type or "local").strip() or "local", malware_status="skipped",
                       created_by=ctx.user_id, updated_by=ctx.user_id)
        db.add(f)
        db.flush()
        audit.record(db, action="files.uploaded", module="files", ctx=ctx, entity_type="file", entity_id=f.id,
                     new_values={"kind": "image", "size_bytes": len(content)})
        db.refresh(f)
        return {"success": True, "data": _media_to_legacy(f)}


@router.get("/report-images")
def list_report_images(patient_id: str = Query(...), visit_id: Optional[str] = Query(None),
                       ctx: RequestContext = Depends(perm("files.view"))):
    with tdb(ctx) as db:
        p = L.resolve_patient(db, patient_id, ctx.tenant_id) if str(patient_id or "").strip() else None
        if p is None:
            return {"success": True, "data": []}
        stmt = select(StoredFile).where(_live(StoredFile, ctx), StoredFile.patient_id == p.id, StoredFile.kind == "image")
        if visit_id is not None and str(visit_id).strip():
            v = L.resolve_visit(db, visit_id, ctx.tenant_id)
            if v is None:
                return {"success": True, "data": []}
            stmt = stmt.where(StoredFile.visit_id == v.id)
        rows = db.scalars(stmt.order_by(StoredFile.created_at)).all()
        return {"success": True, "data": [_media_to_legacy(f) for f in rows]}


def _archive_file(db: Session, ctx: RequestContext, ref: str) -> bool:
    f = L.resolve(db, StoredFile, ref, ctx.tenant_id)
    if not _visible(ctx, f):
        return False
    f.archived_at, f.archived_by = utcnow(), ctx.user_id
    audit.record(db, action="files.archived", module="files", ctx=ctx, entity_type="file", entity_id=f.id)
    return True


@router.delete("/report-images/{ref}")
def delete_report_image(ref: str, ctx: RequestContext = Depends(perm("files.archive", "files.upload", any_of=True))):
    with tdb(ctx) as db:
        if not _archive_file(db, ctx, ref):
            fail(404, "Image not found")
    return {"success": True, "message": "Image deleted"}


@router.get("/media-files/{file_id}")
def serve_media_file(file_id: str, t: str = Query(""), e: str = Query(""), s: str = Query("")):
    """Signed, expiring link (images are shown with <img src>, which cannot send a bearer token)."""
    if not storage.verify_signature(t, file_id, e, s):
        fail(403, "This link has expired. Reload the page.")
    try:
        tenant_id, fid = uuid.UUID(t), uuid.UUID(file_id)
    except ValueError:
        fail(400, "Invalid file reference")
    with db_session(DbContext(tenant_id=tenant_id)) as db:
        f = db.get(StoredFile, fid)
        if f is None or f.tenant_id != tenant_id or f.archived_at is not None:
            fail(404, "File not found")
        path = storage.get_path(f.storage_key)
        if path is None:
            fail(404, "File not found")
        content_type, name = f.content_type, f.original_name
    return FileResponse(path, media_type=content_type, filename=name, content_disposition_type="inline",
                        headers={"Cache-Control": "private, max-age=600", "X-Content-Type-Options": "nosniff"})


# =========================================================================== generic resources
RESOURCE_ALIASES = {"media-records": "media_records", "media_records": "media_records", "saved-queries": "saved_queries",
                    "saved_queries": "saved_queries", "users": "users"}


def _resource(resource: str) -> str:
    table = RESOURCE_ALIASES.get(resource)
    if table is None:
        raise HTTPException(status_code=501, detail=f"Resource {resource} is not available in multi-tenant mode")
    return table


def _legacy_user_type(roles: list[str]) -> str:
    return legacy_role_for(roles)


def _role_for_user_type(user_type: str | None) -> str:
    t = (user_type or "").lower()
    if L.is_frontdesk_role(t):
        return "receptionist"
    if "clinician" in t or "technician" in t or "sonographer" in t:
        return "technician"
    if "founder" in t or "admin" in t:
        return "hospital_admin"
    return "doctor"


def _member_to_legacy_user(m: dict[str, Any]) -> dict[str, Any]:
    names = (m.get("name") or "").split(" ", 1)
    return {"id": m["membership_id"], "first_name": names[0], "last_name": names[1] if len(names) > 1 else "",
            "middle_name": "", "initials": "", "user_name": m.get("email"), "password": "",
            "designation": m.get("designation") or "", "registration_no": "", "user_type": _legacy_user_type(m["roles"]),
            "mobile": m.get("mobile") or "", "email": m.get("email"), "inactive": 0 if m["status"] == "active" else 1,
            "set_default": 0, "signature": "", "roles": ",".join(m["roles"]), "rights": "", "status": m["status"]}


@router.get("/resources/{resource}")
def list_resources(resource: str, ctx: RequestContext = Depends(compat_ctx)):
    table = _resource(resource)
    if table == "users":
        from app.modules.users import service as users_service
        check(ctx, "users.view")
        return {"success": True, "data": [_member_to_legacy_user(m) for m in users_service.list_members(ctx)]}
    if table == "saved_queries":
        check(ctx, "analytics.view")
        with tdb(ctx) as db:
            rows = db.scalars(select(SavedQuery).where(SavedQuery.tenant_id == ctx.tenant_id).order_by(SavedQuery.created_at.desc())).all()
            return {"success": True, "data": [{"id": str(q.id), "name": q.name, "query": q.query,
                                               "created_at": L.format_timestamp(q.created_at)} for q in rows]}
    check(ctx, "files.view")
    with tdb(ctx) as db:
        rows = db.scalars(select(StoredFile).where(_live(StoredFile, ctx), StoredFile.kind == "image")
                          .order_by(StoredFile.created_at.desc())).all()
        return {"success": True, "data": [_media_to_legacy(f) for f in rows]}


@router.post("/resources/{resource}")
def create_resource(resource: str, data: dict, ctx: RequestContext = Depends(compat_ctx)):
    table = _resource(resource)
    if table == "users":
        from app.modules.users import service as users_service
        check(ctx, "users.invite")
        email = (data.get("email") or "").strip()
        if not email:
            fail(400, "An email address is required: new staff receive an invitation to set their own password.")
        full_name = " ".join(x for x in [data.get("first_name"), data.get("middle_name"), data.get("last_name")] if x) or None
        branch_ids = [] if ctx.all_branches else [b for b in [ctx.branch_id] if b]
        inv = users_service.invite(ctx, email=email, full_name=full_name, role_codes=[_role_for_user_type(data.get("user_type"))],
                                   branch_ids=branch_ids, all_branches=ctx.all_branches, designation=data.get("designation"))
        return {"success": True, "message": f"Invitation sent to {email}.",
                "data": {"id": inv["id"], "email": email, "user_name": email, "first_name": data.get("first_name") or "",
                         "last_name": data.get("last_name") or "", "user_type": data.get("user_type") or "",
                         "designation": data.get("designation") or "", "password": "", "inactive": 1,
                         "status": "invited", "invitation_expires_at": inv["expires_at"]}}
    if table == "saved_queries":
        check(ctx, "analytics.view")
        name = (data.get("name") or "").strip()
        if not name:
            fail(400, "No valid fields provided")
        with tdb(ctx) as db:
            q = SavedQuery(tenant_id=ctx.tenant_id, name=name, query=data.get("query"), created_by=ctx.user_id)
            db.add(q)
            db.flush()
            db.refresh(q)
            return {"success": True, "data": {"id": str(q.id), "name": q.name, "query": q.query,
                                              "created_at": L.format_timestamp(q.created_at)}}
    fail(400, "Upload images through /api/media-upload")


@router.put("/resources/{resource}/{item_id}")
def update_resource(resource: str, item_id: str, data: dict, ctx: RequestContext = Depends(compat_ctx)):
    table = _resource(resource)
    if table == "users":
        from app.modules.users import service as users_service
        check(ctx, "users.manage")
        try:
            membership_id = uuid.UUID(item_id)
        except ValueError:
            fail(404, "User not found")
        kwargs: dict[str, Any] = {}
        if "designation" in data:
            kwargs["designation"] = data.get("designation")
        if "inactive" in data:
            kwargs["status"] = "inactive" if L.flag(data.get("inactive")) else "active"
        if data.get("user_type"):
            kwargs["role_codes"] = [_role_for_user_type(data.get("user_type"))]
        member = users_service.update_member(ctx, membership_id, **kwargs)
        return {"success": True, "data": _member_to_legacy_user(member)}
    if table == "saved_queries":
        check(ctx, "analytics.view")
        with tdb(ctx) as db:
            q = L.resolve(db, SavedQuery, item_id, ctx.tenant_id)
            if q is None:
                return {"success": True, "data": {}}
            if data.get("name"):
                q.name = data["name"]
            if "query" in data:
                q.query = data["query"]
            db.flush()
            return {"success": True, "data": {"id": str(q.id), "name": q.name, "query": q.query,
                                              "created_at": L.format_timestamp(q.created_at)}}
    check(ctx, "files.upload")
    with tdb(ctx) as db:
        f = L.resolve(db, StoredFile, item_id, ctx.tenant_id)
        if not _visible(ctx, f):
            return {"success": True, "data": {}}
        if "caption" in data:
            f.caption = data.get("caption") or None
        if data.get("name"):
            f.original_name = os.path.basename(str(data["name"]))[:255]
        if data.get("status"):
            f.status = str(data["status"])[:40]
        if data.get("source_type"):
            f.source_type = str(data["source_type"])[:40]
        f.updated_by = ctx.user_id
        db.flush()
        db.refresh(f)
        return {"success": True, "data": _media_to_legacy(f)}


@router.delete("/resources/{resource}/{item_id}")
def delete_resource(resource: str, item_id: str, ctx: RequestContext = Depends(compat_ctx)):
    table = _resource(resource)
    if table == "users":
        from app.modules.users import service as users_service
        check(ctx, "users.manage")
        try:
            users_service.update_member(ctx, uuid.UUID(item_id), status="inactive")
        except ValueError:
            fail(404, "User not found")
        return {"success": True, "message": "Resource deleted successfully"}
    if table == "saved_queries":
        check(ctx, "analytics.view")
        with tdb(ctx) as db:
            q = L.resolve(db, SavedQuery, item_id, ctx.tenant_id)
            if q is not None:
                db.delete(q)
        return {"success": True, "message": "Resource deleted successfully"}
    check(ctx, "files.archive", "files.upload", any_of=True)
    with tdb(ctx) as db:
        _archive_file(db, ctx, item_id)
    return {"success": True, "message": "Resource deleted successfully"}


# =========================================================================== notifications
def _sync_notifications(db: Session, ctx: RequestContext, bucket: str) -> None:
    tz = _tz(db, ctx)
    today_local = datetime.now(tz).replace(hour=0, minute=0, second=0, microsecond=0)
    today_str = today_local.date().isoformat()
    if bucket == "front_desk":
        upcoming = db.execute(select(Visit, Patient).join(Patient, Patient.id == Visit.patient_id).where(
            _live(Visit, ctx), Visit.visit_date >= today_local, Visit.visit_date < today_local + timedelta(days=3))
            .order_by(Visit.visit_date).limit(20)).all()
        for v, p in upcoming:
            stype = v.scan_type or v.visit_type or "Echo"
            vdate = (L.format_local_datetime(v.visit_date, tz) or "").replace("T", " ")[:16]
            L.create_notification(db, ctx.tenant_id, target_role="front_desk", category="Reminder",
                                  title="Upcoming Appointment Reminder",
                                  message=f"{L.patient_display_name(p)} has a {stype} appointment on {vdate}.",
                                  patient_id=p.id, visit_id=v.id, link=f"/visits?patient={p.id}",
                                  event_key=f"upcoming_visit:{v.id}:{today_str}", branch_id=v.branch_id)
        blank = lambda col: func.coalesce(func.trim(col), "") == ""
        incomplete = db.scalars(select(Patient).where(_live(Patient, ctx), or_(
            Patient.dob.is_(None), and_(blank(Patient.mobile), blank(Patient.phone1)), blank(Patient.street)))
            .order_by(Patient.created_at.desc()).limit(15)).all()
        for p in incomplete:
            missing = []
            if p.dob is None:
                missing.append("DOB")
            if not (p.mobile or "").strip() and not (p.phone1 or "").strip():
                missing.append("Phone")
            if not (p.street or "").strip():
                missing.append("Street")
            L.create_notification(db, ctx.tenant_id, target_role="front_desk", category="Registration",
                                  title="Incomplete Patient Registration",
                                  message=f"{L.patient_display_name(p)} ({p.patient_code}) is missing: {', '.join(missing)}.",
                                  patient_id=p.id, link=f"/patients/{p.id}/edit", event_key=f"incomplete_patient:{p.id}")
    elif bucket in ("doctor", "clinician"):
        pending = db.execute(select(EchoScan, Patient).join(Patient, Patient.id == EchoScan.patient_id).where(
            _live(EchoScan, ctx), func.lower(func.coalesce(EchoScan.legacy_status, "draft")) != "completed")
            .order_by(EchoScan.created_at.desc()).limit(25)).all()
        for s, p in pending:
            st = (s.legacy_status or "draft").strip().lower()
            pname, stype = L.patient_display_name(p), s.scan_type or "Echo"
            study_link = f"/echo-studies?patient={p.id}&visit={s.visit_id or ''}&type={stype.replace(' ', '%20')}"
            common = dict(target_role=bucket, patient_id=p.id, visit_id=s.visit_id or "", scan_id=s.id, branch_id=s.branch_id)
            if s.abnormal:
                L.create_notification(db, ctx.tenant_id, category="Urgent", title="Urgent Study Requires Attention",
                                      message=f"{pname} ({stype}) marked abnormal and pending review.", priority="urgent",
                                      link=study_link, event_key=f"sync_urgent_scan:{s.id}", **common)
            elif st in ("in progress", "in-progress"):
                L.create_notification(db, ctx.tenant_id, category="Signature", title="Pending Report Awaiting Sign-off",
                                      message=f"{pname} ({stype}) is In Progress and awaiting doctor signature.",
                                      link="/reports?status=Pending", event_key=f"sync_inprogress_scan:{s.id}", **common)
            else:
                L.create_notification(db, ctx.tenant_id, category="Study", title="Assigned Echo Study Pending",
                                      message=f"{pname} ({stype}) is saved as Draft and pending completion.",
                                      link=study_link, event_key=f"sync_draft_scan:{s.id}", **common)


def _notification_scope(ctx: RequestContext, bucket: str):
    conds = [Notification.tenant_id == ctx.tenant_id, Notification.target_role == bucket,
             or_(Notification.target_user_id.is_(None), Notification.target_user_id == ctx.user_id)]
    if not ctx.all_branches:
        conds.append(or_(Notification.branch_id.is_(None), Notification.branch_id.in_(list(ctx.allowed_branch_ids))))
    return and_(*conds)


@router.get("/notifications")
def list_notifications(unread_only: bool = Query(False), limit: int = Query(100),
                       ctx: RequestContext = Depends(perm("notifications.view"))):
    bucket = L.notification_bucket(ctx)  # from the verified membership; ?role= and X-User-Role are ignored
    with tdb(ctx) as db:
        if not ctx.read_only:
            _sync_notifications(db, ctx, bucket)
        scope = _notification_scope(ctx, bucket)
        stmt = select(Notification).where(scope)
        if unread_only:
            stmt = stmt.where(Notification.is_read.is_(False))
        rows = db.scalars(stmt.order_by(Notification.is_read, Notification.created_at.desc())
                          .limit(max(1, min(limit, 500)))).all()
        unread = db.scalar(select(func.count()).select_from(Notification).where(scope, Notification.is_read.is_(False))) or 0
        return {"success": True, "data": [L.notification_to_legacy(n) for n in rows], "unread_count": unread, "role": bucket}


@router.patch("/notifications/{notif_id}/read")
def mark_read(notif_id: str, ctx: RequestContext = Depends(perm("notifications.view"))):
    with tdb(ctx) as db:
        try:
            nid = uuid.UUID(notif_id)
        except ValueError:
            return {"success": True}
        db.execute(update(Notification).where(_notification_scope(ctx, L.notification_bucket(ctx)), Notification.id == nid)
                   .values(is_read=True, read_at=utcnow()))
    return {"success": True}


@router.post("/notifications/mark-all-read")
def mark_all_read(ctx: RequestContext = Depends(perm("notifications.view"))):
    with tdb(ctx) as db:
        db.execute(update(Notification).where(_notification_scope(ctx, L.notification_bucket(ctx)),
                                              Notification.is_read.is_(False)).values(is_read=True, read_at=utcnow()))
    return {"success": True}


@router.delete("/notifications/{notif_id}")
def delete_notification(notif_id: str, ctx: RequestContext = Depends(perm("notifications.view"))):
    with tdb(ctx) as db:
        try:
            nid = uuid.UUID(notif_id)
        except ValueError:
            return {"success": True}
        n = db.scalars(select(Notification).where(_notification_scope(ctx, L.notification_bucket(ctx)),
                                                  Notification.id == nid)).first()
        if n is not None:
            db.delete(n)
    return {"success": True}


# =========================================================================== fallback
@router.api_route("/{rest:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def not_migrated(rest: str):
    return JSONResponse(error_body(501, "legacy_endpoint_not_migrated",
                                   f"/api/{rest} is not available in multi-tenant mode."), status_code=501)


# =========================================================================== assembly
def build_compat_app() -> FastAPI:
    app = FastAPI(title="Echo AI legacy API (multi-tenant)", docs_url=None, redoc_url=None, openapi_url=None)
    install_exception_handlers(app)
    app.include_router(router)
    return app


class LegacyApiRouter:
    """Pure ASGI switch placed in front of the legacy application.

    In multi-tenant mode ``/api/*`` (except ``/api/v1``) goes to the compat
    app, so no request can reach the SQLite handlers, and the public
    ``/uploads`` mount is closed. Everything else (the built frontend) passes
    through unchanged.

    With ``LEGACY_API_MODE=blocked`` the legacy paths answer 410 instead, for
    deployments where every client already uses ``/api/v1``.
    """

    def __init__(self, app, compat, blocked: bool | None = None):
        self.app = app
        self.compat = compat
        self.blocked = get_settings().legacy_api_mode == "blocked" if blocked is None else blocked

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            path = scope.get("path", "")
            if path.startswith("/uploads/") or path == "/uploads":
                response = JSONResponse({"detail": "Not Found"}, status_code=404)
                await response(scope, receive, send)
                return
            if (path == "/api" or path.startswith("/api/")) and not (path == "/api/v1" or path.startswith("/api/v1/")):
                if self.blocked:
                    response = JSONResponse(error_body(410, "legacy_api_disabled",
                                                      "This API version is disabled. Use /api/v1."), status_code=410)
                    await response(scope, receive, send)
                    return
                await self.compat(scope, receive, send)
                return
        await self.app(scope, receive, send)
