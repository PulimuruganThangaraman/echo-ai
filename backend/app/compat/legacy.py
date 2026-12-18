"""Translation between the legacy JSON shapes and the multi-tenant tables.

The existing screens send and expect the field names of the single-tenant
SQLite API (integer ids, ``aadhar_number`` / ``aadhaar_no`` aliases, camelCase
scan flags, legacy status strings...). These helpers keep that contract while
the data lives in PostgreSQL with UUID keys, tenant ids and workflow statuses.
"""
from __future__ import annotations

import json
import re
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.security import blind_index, decrypt_field, encrypt_field, mask_identifier
from app.core.tenancy import RequestContext
from app.modules.notifications.models import Notification
from app.modules.patients.models import Patient
from app.modules.scans.models import EchoScan
from app.modules.visits.models import Visit

DEFAULT_TZ = "Asia/Kolkata"


# ---------------------------------------------------------------- roles
# Same keyword rules as the legacy server, applied to the role label derived
# from the verified membership (never to a client-supplied header).
def is_frontdesk_role(role: str | None) -> bool:
    r = (role or "").strip().lower()
    return any(k in r for k in ["front", "desk", "reception", "intake", "assistant"])


def is_clinician_role(role: str | None) -> bool:
    return bool(role) and not is_frontdesk_role(role) and "clinician" in role.strip().lower()


def notification_bucket(ctx: RequestContext) -> str:
    role = ctx.legacy_role or ""
    if is_frontdesk_role(role):
        return "front_desk"
    if is_clinician_role(role):
        return "clinician"
    if "admin" in role.lower():
        return "admin"
    return "doctor"


def is_clinical(ctx: RequestContext) -> bool:
    """Legacy 'Doctor or Clinician' gate, expressed as permissions."""
    return ctx.can("scans.update") or ctx.can("reports.approve")


# ---------------------------------------------------------------- time
def tenant_tz(name: str | None = None):
    try:
        return ZoneInfo(name or DEFAULT_TZ)
    except Exception:  # pragma: no cover - tzdata missing
        return timezone(timedelta(hours=5, minutes=30))


def parse_local_datetime(value: Any, tz=None) -> datetime | None:
    """Parse the naive local timestamps the UI sends ('2026-01-05T10:30', '2026-01-05 10:30:00', '2026-01-05')."""
    if value is None:
        return None
    if isinstance(value, datetime):
        dt = value
    else:
        text_value = str(value).strip()
        if not text_value:
            return None
        text_value = text_value.replace("Z", "+00:00")
        try:
            dt = datetime.fromisoformat(text_value)
        except ValueError:
            parsed = parse_date(text_value)
            if parsed is None:
                return None
            dt = datetime(parsed.year, parsed.month, parsed.day)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=tz or tenant_tz())
    return dt


def format_local_datetime(value: datetime | None, tz=None) -> str | None:
    if value is None:
        return None
    local = value.astimezone(tz or tenant_tz())
    return local.replace(tzinfo=None).isoformat(timespec="seconds")


def format_timestamp(value: datetime | None) -> str | None:
    """created_at / updated_at in the legacy 'YYYY-MM-DD HH:MM:SS' UTC form."""
    if value is None:
        return None
    return value.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


_DATE_PATTERNS = ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d", "%d.%m.%Y")


def parse_date(value: Any) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text_value = str(value).strip()
    for fmt in _DATE_PATTERNS:
        try:
            return datetime.strptime(text_value[:10], fmt).date()
        except ValueError:
            continue
    try:
        return datetime.fromisoformat(text_value).date()
    except ValueError:
        return None


def to_int(value: Any) -> int | None:
    if value is None or value == "":
        return None
    try:
        return int(str(value).strip())
    except ValueError:
        return None


def flag(value: Any) -> bool:
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "yes", "on")
    return bool(value)


# ---------------------------------------------------------------- statuses
def scan_status_from_legacy(legacy: str | None) -> str:
    s = (legacy or "").strip().lower()
    if s in ("in progress", "in-progress", "in_progress"):
        return "in_progress"
    if s in ("completed", "complete", "final"):
        # Legacy "Completed" stays editable from the existing screens; the formal
        # sign/lock workflow (status "signed") is only reachable through API v1.
        return "approved"
    if s in ("cancelled", "canceled"):
        return "cancelled"
    return "draft"


report_status_from_legacy = scan_status_from_legacy


VISIT_STATUS_FROM_LEGACY = {
    "cancelled": "cancelled", "canceled": "cancelled", "no-show": "no_show", "no_show": "no_show",
    "noshow": "no_show", "did not arrive": "no_show", "completed": "completed", "checked in": "checked_in",
    "checked_in": "checked_in", "in progress": "in_progress", "waiting": "waiting",
}


# ---------------------------------------------------------------- lookups
def _as_uuid(value: Any) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return None


def resolve(db: Session, model, ref: Any, tenant_id: uuid.UUID, *, code_attr: str | None = None, include_archived=False):
    """Find a tenant row by UUID, legacy integer id or human code. RLS still applies underneath."""
    if ref is None or str(ref).strip() == "":
        return None
    ref_s = str(ref).strip()
    base = select(model).where(model.tenant_id == tenant_id)
    if not include_archived and hasattr(model, "archived_at"):
        base = base.where(model.archived_at.is_(None))
    as_uuid = _as_uuid(ref_s)
    if as_uuid is not None:
        return db.scalars(base.where(model.id == as_uuid)).first()
    conditions = []
    if ref_s.isdigit() and hasattr(model, "legacy_id"):
        conditions.append(model.legacy_id == int(ref_s))
    if code_attr:
        conditions.append(func.upper(getattr(model, code_attr)) == ref_s.upper())
    if not conditions:
        return None
    rows = db.scalars(base.where(or_(*conditions))).all()
    if len(rows) > 1 and ref_s.isdigit() and hasattr(model, "legacy_id"):
        rows = [r for r in rows if r.legacy_id == int(ref_s)] or rows
    return rows[0] if rows else None


def resolve_patient(db: Session, ref: Any, tenant_id: uuid.UUID) -> Patient | None:
    return resolve(db, Patient, ref, tenant_id, code_attr="patient_code")


def resolve_visit(db: Session, ref: Any, tenant_id: uuid.UUID) -> Visit | None:
    return resolve(db, Visit, ref, tenant_id, code_attr="visit_code")


def resolve_scan(db: Session, ref: Any, tenant_id: uuid.UUID) -> EchoScan | None:
    return resolve(db, EchoScan, ref, tenant_id, code_attr="scan_code")


def branch_visible(model, ctx: RequestContext):
    """SQL condition limiting branch-owned rows to the caller's branches (unassigned rows stay visible)."""
    if ctx.all_branches:
        return None
    allowed = list(ctx.allowed_branch_ids)
    return or_(model.branch_id.is_(None), model.branch_id.in_(allowed)) if allowed else model.branch_id.is_(None)


# ---------------------------------------------------------------- patients
PATIENT_TEXT_FIELDS = (
    "salutation", "middle_name", "last_name", "gender", "mobile", "phone1", "phone2", "email", "area", "area_po",
    "taluk", "state", "ethnic_origin", "abha_number", "blood_group", "marital_status", "occupation", "religion",
    "emergency_contact_name", "emergency_contact_phone", "emergency_contact_relation", "fax", "family_doctor",
    "referred_by",
)


def _clean(value: Any) -> str | None:
    if value is None:
        return None
    return str(value)


def aadhaar_digits(value: Any) -> str:
    return "".join(ch for ch in str(value or "") if ch.isdigit())


def apply_patient_fields(p: Patient, data: dict[str, Any], *, creating: bool) -> None:
    """Copy the legacy form fields onto a Patient. Mirrors the legacy alias rules."""
    # Fields missing from the payload are left alone on update (the legacy server
    # nulled them; every existing form sends the full record, so results match).
    def given(*keys: str) -> bool:
        return creating or any(k in data for k in keys)

    for field_name in PATIENT_TEXT_FIELDS:
        if given(field_name):
            setattr(p, field_name, _clean(data.get(field_name)))
    if creating and not p.gender:
        p.gender = "M"
    if given("street", "address"):
        p.street = data.get("street") or data.get("address") or ""
    if given("district_city", "city"):
        p.city = data.get("district_city") or data.get("city") or ""
    if given("zip_code", "pincode"):
        p.zip_code = data.get("zip_code") or data.get("pincode") or ""
    if given("country"):
        p.country = data.get("country") or "India"
    if given("nationality"):
        p.nationality = data.get("nationality") or "Indian"
    if given("age"):
        p.age = int(data["age"]) if data.get("age") and str(data.get("age")).isdigit() else None
    if given("age_unit"):
        p.age_unit = data.get("age_unit") or "Years"
    extra = dict(p.extra or {})
    if given("dob"):
        raw_dob = data.get("dob")
        p.dob = parse_date(raw_dob)
        if raw_dob and p.dob is None:
            extra["dob_raw"] = str(raw_dob)
        else:
            extra.pop("dob_raw", None)
    raw_reg = data.get("registration_date")
    if creating:
        raw_reg = raw_reg or date.today().isoformat()
    if creating or "registration_date" in data:
        p.registration_date = parse_date(raw_reg)
        if raw_reg and p.registration_date is None:
            extra["registration_date_raw"] = str(raw_reg)
    if "referred_by_doctor_id" in data or creating:
        extra["referred_by_doctor_id"] = data.get("referred_by_doctor_id")
    p.extra = extra

    incoming = data.get("aadhaar_no") or data.get("aadhar_number") or ""
    digits = aadhaar_digits(incoming)
    masked_echo = "X" in str(incoming).upper() or "*" in str(incoming)
    if given("aadhaar_no", "aadhar_number") and not masked_echo:
        if digits:
            p.aadhaar_encrypted = encrypt_field(digits)
            p.aadhaar_blind_index = blind_index(digits)
            p.aadhaar_last4 = digits[-4:]
        else:
            p.aadhaar_encrypted = p.aadhaar_blind_index = p.aadhaar_last4 = None


def patient_to_legacy(p: Patient, ctx: RequestContext, visit_count: int = 0) -> dict[str, Any]:
    extra = p.extra or {}
    if ctx.can("patients.view_sensitive") and p.aadhaar_encrypted:
        aadhaar = decrypt_field(p.aadhaar_encrypted) or ""
    else:
        aadhaar = mask_identifier(("0" * 8 + p.aadhaar_last4) if p.aadhaar_last4 else "")
    dob = p.dob.isoformat() if p.dob else (extra.get("dob_raw") or "")
    reg = p.registration_date.isoformat() if p.registration_date else (extra.get("registration_date_raw") or "")
    street = p.street or ""
    city = p.city or ""
    zip_code = p.zip_code or ""
    return {
        "id": str(p.id), "patient_id": p.patient_code, "salutation": p.salutation or "",
        "first_name": p.first_name or "", "middle_name": p.middle_name or "", "last_name": p.last_name or "",
        "gender": p.gender, "age": p.age, "age_unit": p.age_unit or "Years", "dob": dob,
        "mobile": p.mobile or "", "phone1": p.phone1 or "", "phone2": p.phone2 or "", "email": p.email or "",
        "address": street, "street": street, "area": p.area or "", "area_po": p.area_po or "", "taluk": p.taluk or "",
        "city": city, "district_city": city, "state": p.state or "", "pincode": zip_code, "zip_code": zip_code,
        "country": p.country or "India", "ethnic_origin": p.ethnic_origin or "",
        "aadhar_number": aadhaar, "aadhaar_no": aadhaar, "abha_number": p.abha_number or "",
        "blood_group": p.blood_group or "", "marital_status": p.marital_status or "", "occupation": p.occupation or "",
        "religion": p.religion or "", "nationality": p.nationality or "",
        "emergency_contact_name": p.emergency_contact_name or "", "emergency_contact_phone": p.emergency_contact_phone or "",
        "emergency_contact_relation": p.emergency_contact_relation or "", "fax": p.fax or "",
        "family_doctor": p.family_doctor or "", "referred_by": p.referred_by or "", "registration_date": reg,
        "referred_by_doctor_id": extra.get("referred_by_doctor_id"),
        "created_at": format_timestamp(p.created_at), "updated_at": format_timestamp(p.updated_at),
        "visit_count": visit_count, "status": p.status, "branch_id": str(p.branch_id) if p.branch_id else None,
    }


def patient_display_name(p: Patient | None, ref: Any = None) -> str:
    if p is None:
        return "Patient" if ref in (None, "") else f"Patient #{ref}"
    name = " ".join(x for x in [p.salutation, p.first_name, p.last_name] if x).strip()
    return name or p.patient_code or f"Patient #{ref}"


# ---------------------------------------------------------------- visits
def visit_to_legacy(v: Visit, tz=None) -> dict[str, Any]:
    extra_doctor = v.legacy_doctor_id
    return {
        "id": str(v.id), "patient_id": str(v.patient_id), "visit_date": format_local_datetime(v.visit_date, tz),
        "visit_type": v.visit_type, "doctor_id": extra_doctor, "diagnosis": v.diagnosis, "notes": v.notes,
        "created_at": format_timestamp(v.created_at), "updated_at": format_timestamp(v.updated_at),
        "referral_doctor": v.referral_doctor, "image_count": v.image_count or 0, "avi": v.avi or 0,
        "pregnancy": v.pregnancy or 0, "ob": v.ob or "", "scan_type": v.scan_type, "report_template": v.report_template,
        "visit_code": v.visit_code, "status": v.status, "branch_id": str(v.branch_id) if v.branch_id else None,
    }


# ---------------------------------------------------------------- scans
SCAN_FLAG_FIELDS = {"abnormal": "abnormal", "ambiguity": "ambiguity", "growthAbnormality": "growth_abnormality",
                    "normal": "normal", "normalVariant": "normal_variant"}
SCAN_TEXT_FIELDS = {"conclusion": "conclusion", "indication": "indication", "diagnosis": "diagnosis",
                    "referralDoctor": "referral_doctor", "primaryConsultant": "primary_consultant",
                    "signedByLeft": "signed_by_left", "signedByRight": "signed_by_right", "typedBy": "typed_by",
                    "reviewedBy": "reviewed_by", "icdCode": "icd_code", "patient_display_id": "patient_display_id"}
REPORT_KEYS = ("adult_echo_report", "pediatric_echo_report", "fetal_echo_report")


def findings_from_payload(data: dict[str, Any]) -> str | None:
    for key in REPORT_KEYS:
        if key in data:
            return json.dumps(data[key])
    return data.get("findings")


def parse_findings(findings: str | None) -> dict[str, Any]:
    text_value = (findings or "").strip()
    if text_value.startswith("{") and text_value.endswith("}"):
        try:
            parsed = json.loads(text_value)
            return parsed if isinstance(parsed, dict) else {}
        except ValueError:
            return {}
    return {}


def scan_to_legacy(s: EchoScan, tz=None) -> dict[str, Any]:
    d: dict[str, Any] = {
        "id": str(s.id), "patient_id": str(s.patient_id), "scan_type": s.scan_type,
        "scan_date": format_local_datetime(s.scan_date, tz), "findings": s.findings or "",
        "status": s.legacy_status if s.legacy_status is not None else s.status,
        "created_at": format_timestamp(s.created_at), "updated_at": format_timestamp(s.updated_at),
        "visit_id": str(s.visit_id) if s.visit_id else "",
        "scan_code": s.scan_code, "workflow_status": s.status,
    }
    for legacy_key, attr in SCAN_TEXT_FIELDS.items():
        d[legacy_key] = getattr(s, attr) or ""
    for legacy_key, attr in SCAN_FLAG_FIELDS.items():
        d[legacy_key] = 1 if getattr(s, attr) else 0
    parsed = parse_findings(s.findings)
    if parsed:
        if "adult_echo_report" in parsed:
            d["adult_echo_report"] = parsed["adult_echo_report"]
        elif parsed.get("scan_type") == "Adult Echo" or s.scan_type == "Adult Echo":
            d["adult_echo_report"] = parsed
        if "pediatric_echo_report" in parsed:
            d["pediatric_echo_report"] = parsed["pediatric_echo_report"]
        elif parsed.get("scan_type") == "Pediatric Echo" or s.scan_type == "Pediatric Echo":
            d["pediatric_echo_report"] = parsed
        if "fetal_echo_report" in parsed:
            d["fetal_echo_report"] = parsed["fetal_echo_report"]
        elif parsed.get("scan_type") == "Fetal Echo" or s.scan_type == "Fetal Echo":
            d["fetal_echo_report"] = parsed
    return d


# ---------------------------------------------------------------- notifications
def create_notification(db: Session, tenant_id: uuid.UUID, *, target_role: str, title: str, message: str,
                        category: str = "General", priority: str = "normal", patient_id: Any = "", visit_id: Any = "",
                        scan_id: Any = "", link: str = "", event_key: str | None = None,
                        branch_id: uuid.UUID | None = None) -> None:
    values = dict(tenant_id=tenant_id, branch_id=branch_id, target_role=target_role, event_key=event_key or None,
                  category=category, title=title, message=message, priority=priority,
                  patient_ref=str(patient_id or ""), visit_ref=str(visit_id or ""), scan_ref=str(scan_id or ""),
                  link=link or "", is_read=False)
    stmt = pg_insert(Notification).values(**values)
    if event_key:
        stmt = stmt.on_conflict_do_nothing(index_elements=["tenant_id", "event_key", "target_role"],
                                           index_where=Notification.event_key.isnot(None))
    db.execute(stmt)


def emit_clinical_study_notifications(db: Session, tenant_id: uuid.UUID, *, patient: Patient | None, patient_ref: Any,
                                      visit_id: Any, scan_id: Any, scan_type: str, status: str, abnormal: bool = False,
                                      is_new: bool = False, report_id: Any = None) -> None:
    pname = patient_display_name(patient, patient_ref)
    pid_str = str(patient.id) if patient else str(patient_ref or "")
    vid_str = str(visit_id or "")
    sid_str = str(scan_id or "")
    encoded_type = scan_type.replace(" ", "%20") if scan_type else "Adult%20Echo"
    study_link = f"/echo-studies?patient={pid_str}&visit={vid_str}&type={encoded_type}" if pid_str else "/reports"
    st = str(status or "").strip().lower()
    for role in ("doctor", "clinician"):
        common = dict(target_role=role, patient_id=pid_str, visit_id=vid_str, scan_id=sid_str)
        if is_new:
            create_notification(db, tenant_id, category="Study", title="New Echo Study Assigned",
                                message=f"{pname} ({scan_type}) assigned and pending evaluation.", link=study_link,
                                event_key=f"study_assigned:{sid_str or report_id}", **common)
        if abnormal:
            create_notification(db, tenant_id, category="Urgent", title="Urgent Study Requires Attention",
                                message=f"{pname} ({scan_type}) flagged as abnormal/urgent for immediate review.",
                                priority="urgent", link=study_link, event_key=f"study_urgent:{sid_str or report_id}", **common)
        if st == "draft":
            create_notification(db, tenant_id, category="Report", title="Report Saved as Draft",
                                message=f"{pname} ({scan_type}) report saved as Draft.", link=study_link,
                                event_key=f"report_draft:{sid_str or report_id}:{vid_str}", **common)
        elif st in ("in progress", "in-progress"):
            create_notification(db, tenant_id, category="Signature", title="Report Awaiting Doctor Signature",
                                message=f"{pname} ({scan_type}) is In Progress and awaiting final sign-off.",
                                link="/reports?status=Pending", event_key=f"report_signoff:{sid_str or report_id}:{vid_str}", **common)
        elif st == "completed":
            create_notification(db, tenant_id, category="Report", title="Report Signed Successfully",
                                message=f"{pname} ({scan_type}) report completed and signed.", link="/reports",
                                event_key=f"report_signed:{sid_str or report_id}:{vid_str}", **common)


def notification_to_legacy(n: Notification) -> dict[str, Any]:
    return {
        "id": str(n.id), "event_key": n.event_key or "", "target_role": n.target_role, "category": n.category,
        "title": n.title, "message": n.message, "priority": n.priority, "patient_id": n.patient_ref or "",
        "visit_id": n.visit_ref or "", "scan_id": n.scan_ref or "", "link": n.link or "",
        "is_read": 1 if n.is_read else 0, "created_at": format_timestamp(n.created_at),
    }


CODE_RE_CACHE: dict[str, re.Pattern] = {}


def sequence_pattern(fmt: str, prefix: str) -> re.Pattern | None:
    """Regex that extracts the number from codes built with ``{prefix}`` and ``{seq}`` only."""
    key = f"{fmt}|{prefix}"
    if key in CODE_RE_CACHE:
        return CODE_RE_CACHE[key]
    if re.search(r"\{(?!prefix\}|seq\})[a-z]+\}", fmt):
        return None
    pattern = re.escape(fmt).replace(re.escape("{prefix}"), re.escape(prefix)).replace(re.escape("{seq}"), r"(\d+)")
    compiled = re.compile(f"^{pattern}$", re.IGNORECASE)
    CODE_RE_CACHE[key] = compiled
    return compiled
