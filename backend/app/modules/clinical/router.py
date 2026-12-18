"""Clinical read API (v1): paginated, searchable views over patients, visits, scans and reports.

Writes still go through the legacy-compatible endpoints the existing screens
use (``app/compat/router.py``); both paths share the same tenant context,
permission checks and data.
"""
from __future__ import annotations

import uuid
from typing import Any, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select

from app.compat import legacy as L
from app.core.exceptions import NotFound
from app.core.tenancy import RequestContext
from app.database.session import DbContext, db_session
from app.dependencies.auth import require_permission
from app.modules.audit.models import AuditLog
from app.modules.patients.models import Patient
from app.modules.reports.models import MedicalReport
from app.modules.scans.models import EchoScan
from app.modules.tenants.models import Tenant
from app.modules.visits.models import Visit

router = APIRouter(tags=["clinical"])


def tdb(ctx: RequestContext):
    return db_session(DbContext(tenant_id=ctx.tenant_id, user_id=ctx.user_id))


def _page(db, stmt, page: int, page_size: int):
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    rows = db.scalars(stmt.limit(page_size).offset((page - 1) * page_size)).all()
    return rows, {"page": page, "page_size": page_size, "total": total}


def _live(model, ctx: RequestContext):
    conds = [model.tenant_id == ctx.tenant_id, model.archived_at.is_(None)]
    if hasattr(model, "branch_id") and model is not Patient:
        cond = L.branch_visible(model, ctx)
        if cond is not None:
            conds.append(cond)
    return conds


def _tz(db, ctx):
    t = db.get(Tenant, ctx.tenant_id)
    return L.tenant_tz(t.time_zone if t else None)


Page = Query(1, ge=1)
PageSize = Query(25, ge=1, le=200)


@router.get("/patients")
def search_patients(q: Optional[str] = Query(None, max_length=80), page: int = Page, page_size: int = PageSize,
                    ctx: RequestContext = Depends(require_permission("patients.view"))):
    with tdb(ctx) as db:
        stmt = select(Patient).where(*_live(Patient, ctx))
        if q:
            like = f"%{q.strip().lower()}%"
            stmt = stmt.where(or_(func.lower(Patient.first_name).like(like), func.lower(Patient.last_name).like(like),
                                  func.lower(Patient.patient_code).like(like), Patient.mobile.like(f"%{q.strip()}%")))
        rows, meta = _page(db, stmt.order_by(Patient.created_at.desc()), page, page_size)
        return {"success": True, "data": [L.patient_to_legacy(p, ctx) for p in rows], "meta": meta}


@router.get("/patients/{patient_id}")
def patient_detail(patient_id: uuid.UUID, ctx: RequestContext = Depends(require_permission("patients.view"))):
    with tdb(ctx) as db:
        p = db.get(Patient, patient_id)
        if p is None or p.tenant_id != ctx.tenant_id or p.archived_at is not None:
            raise NotFound("Patient not found.")
        tz = _tz(db, ctx)
        visits = db.scalars(select(Visit).where(*_live(Visit, ctx), Visit.patient_id == p.id).order_by(Visit.visit_date.desc())).all()
        scans = db.scalars(select(EchoScan).where(*_live(EchoScan, ctx), EchoScan.patient_id == p.id)
                           .order_by(EchoScan.scan_date.desc())).all() if ctx.can("scans.view") else []
        reports = db.scalars(select(MedicalReport).where(*_live(MedicalReport, ctx), MedicalReport.patient_id == p.id)
                             .order_by(MedicalReport.created_at.desc())).all() if ctx.can("reports.view") else []
        return {"success": True, "data": {
            "patient": L.patient_to_legacy(p, ctx, len(visits)),
            "visits": [L.visit_to_legacy(v, tz) for v in visits],
            "scans": [{"id": str(s.id), "scan_code": s.scan_code, "scan_type": s.scan_type, "status": s.status,
                       "legacy_status": s.legacy_status, "scan_date": L.format_local_datetime(s.scan_date, tz),
                       "visit_id": str(s.visit_id) if s.visit_id else None} for s in scans],
            "reports": [{"id": str(r.id), "report_code": r.report_code, "status": r.status, "legacy_status": r.legacy_status,
                         "scan_id": str(r.scan_id) if r.scan_id else None, "report_title": r.report_title,
                         "created_at": r.created_at.isoformat()} for r in reports],
        }}


@router.get("/visits")
def list_visits(status: Optional[str] = None, date_from: Optional[str] = None, date_to: Optional[str] = None,
                page: int = Page, page_size: int = PageSize, ctx: RequestContext = Depends(require_permission("visits.view"))):
    with tdb(ctx) as db:
        tz = _tz(db, ctx)
        stmt = select(Visit).where(*_live(Visit, ctx))
        if status:
            stmt = stmt.where(Visit.status == status)
        if date_from and L.parse_local_datetime(date_from, tz):
            stmt = stmt.where(Visit.visit_date >= L.parse_local_datetime(date_from, tz))
        if date_to and L.parse_local_datetime(date_to, tz):
            stmt = stmt.where(Visit.visit_date <= L.parse_local_datetime(date_to, tz))
        rows, meta = _page(db, stmt.order_by(Visit.visit_date.desc()), page, page_size)
        return {"success": True, "data": [L.visit_to_legacy(v, tz) for v in rows], "meta": meta}


@router.get("/scans")
def list_scans(status: Optional[str] = None, scan_type: Optional[str] = None, page: int = Page, page_size: int = PageSize,
               ctx: RequestContext = Depends(require_permission("scans.view"))):
    with tdb(ctx) as db:
        tz = _tz(db, ctx)
        stmt = select(EchoScan).where(*_live(EchoScan, ctx))
        if status:
            stmt = stmt.where(EchoScan.status == status)
        if scan_type:
            stmt = stmt.where(EchoScan.scan_type == scan_type)
        rows, meta = _page(db, stmt.order_by(EchoScan.scan_date.desc()), page, page_size)
        return {"success": True, "data": [L.scan_to_legacy(s, tz) for s in rows], "meta": meta}


@router.get("/reports")
def list_reports(status: Optional[str] = None, page: int = Page, page_size: int = PageSize,
                 ctx: RequestContext = Depends(require_permission("reports.view"))):
    with tdb(ctx) as db:
        stmt = select(MedicalReport).where(*_live(MedicalReport, ctx))
        if status:
            stmt = stmt.where(MedicalReport.status == status)
        rows, meta = _page(db, stmt.order_by(MedicalReport.created_at.desc()), page, page_size)
        return {"success": True, "data": [{
            "id": str(r.id), "report_code": r.report_code, "patient_id": str(r.patient_id),
            "scan_id": str(r.scan_id) if r.scan_id else None, "scan_type": r.scan_type, "report_title": r.report_title,
            "status": r.status, "legacy_status": r.legacy_status, "created_at": r.created_at.isoformat(),
        } for r in rows], "meta": meta}


@router.get("/audit-logs")
def tenant_audit(module: Optional[str] = None, action: Optional[str] = None, page: int = Page, page_size: int = PageSize,
                 ctx: RequestContext = Depends(require_permission("audit.view"))):
    with tdb(ctx) as db:
        stmt = select(AuditLog).where(AuditLog.tenant_id == ctx.tenant_id)
        if module:
            stmt = stmt.where(AuditLog.module == module)
        if action:
            stmt = stmt.where(AuditLog.action == action)
        rows, meta = _page(db, stmt.order_by(AuditLog.id.desc()), page, page_size)
        data: list[dict[str, Any]] = [{
            "id": a.id, "action": a.action, "module": a.module, "entity_type": a.entity_type, "entity_id": a.entity_id,
            "user_id": str(a.user_id) if a.user_id else None, "user_role": a.user_role, "changed_fields": a.changed_fields,
            "old_values": a.old_values, "new_values": a.new_values, "status": a.status, "ip_address": a.ip_address,
            "request_id": a.request_id, "created_at": a.created_at.isoformat(),
        } for a in rows]
        return {"success": True, "data": data, "meta": meta}
