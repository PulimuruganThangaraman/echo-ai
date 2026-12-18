"""Copy a legacy single-tenant SQLite database into one hospital workspace.

Safety rules:

* the SQLite file is opened read-only and never changed or deleted;
* a dry run (the default) performs the whole import inside a transaction and
  rolls it back, returning the report only;
* re-running is idempotent: every imported row is recorded in
  ``migration_id_map`` and skipped next time;
* rows that cannot be placed safely (no patient, unknown scan type, duplicate
  patient code...) are copied verbatim into ``migration_quarantine`` instead
  of being guessed;
* nothing is assigned to a hospital other than the one named by the operator;
* legacy plaintext passwords are not imported. Staff with an email address get
  an invitation to set a new password.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import sqlite3
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.compat import legacy as L
from app.core.config import get_settings
from app.core.security import hash_token, new_opaque_token, utcnow
from app.database.session import DbContext, db_session, set_context
from app.modules.audit import service as audit
from app.modules.audit.models import AuditLog
from app.modules.auth.models import UserInvitation
from app.modules.files.models import StoredFile
from app.modules.patients.models import Patient
from app.modules.platform.models import MigrationIdMap, MigrationQuarantine, MigrationRun, SavedQuery
from app.modules.referrals.models import ReferralDoctor
from app.modules.reports.models import DisclaimerTemplate, ImpressionTemplate, MedicalReport, ReportTemplate
from app.modules.scans.models import SCAN_TYPES, EchoScan
from app.modules.tenants.models import (
    Branch, CustomOption, HospitalSettings, LookupOption, NumberingSequence, Tenant, ZScoreReference,
)
from app.modules.tenants.numbering import ensure_default_sequences, next_code
from app.modules.visits.models import Visit
from app.services import storage
from app.services.email import send_email

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
SETTINGS_FIELDS = ("company_name", "short_name", "registration_no", "tax_id", "comments", "street", "area", "area_po",
                   "zip_code", "city", "state", "country", "phone", "mobile", "fax", "email", "id_mode", "centre_name",
                   "date_format", "font", "font_size", "report_type", "normal_comments")


class _DryRun(Exception):
    def __init__(self, report: dict[str, Any]):
        super().__init__("dry run")
        self.report = report


@dataclass
class _Stats:
    source: int = 0
    imported: int = 0
    already_imported: int = 0
    quarantined: int = 0
    notes: list[str] = field(default_factory=list)


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _json_safe(row: dict[str, Any]) -> dict[str, Any]:
    out = {}
    for k, v in row.items():
        if isinstance(v, bytes):
            out[k] = base64.b64encode(v).decode()
        else:
            out[k] = v
    return out


class Migrator:
    def __init__(self, db: Session, src: sqlite3.Connection, tenant: Tenant, run_id: uuid.UUID, *,
                 uploads_dir: Path | None, invite_users: bool):
        self.db, self.src, self.tenant, self.run_id = db, src, tenant, run_id
        self.tid = tenant.id
        self.tz = L.tenant_tz(tenant.time_zone)
        self.uploads_dir = uploads_dir
        self.invite_users = invite_users
        self.stats: dict[str, _Stats] = {}
        self.pending_emails: list[tuple[str, str, str]] = []
        self.maps: dict[tuple[str, str], uuid.UUID] = {
            (m.source_table, m.source_id): m.target_id
            for m in db.scalars(select(MigrationIdMap).where(MigrationIdMap.tenant_id == self.tid))
        }
        self.quarantined = {(q.source_table, q.source_id) for q in db.scalars(
            select(MigrationQuarantine).where(MigrationQuarantine.tenant_id == self.tid))}
        self.default_branch = db.scalars(select(Branch.id).where(Branch.tenant_id == self.tid,
                                                                 Branch.is_default.is_(True))).first()

    # ------------------------------------------------------------ helpers
    def table_exists(self, table: str) -> bool:
        return bool(self.src.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone())

    def rows(self, table: str) -> list[dict[str, Any]]:
        if not self.table_exists(table):
            return []
        return [dict(r) for r in self.src.execute(f"SELECT * FROM {table} ORDER BY id")]

    def stat(self, table: str) -> _Stats:
        return self.stats.setdefault(table, _Stats())

    def mapped(self, table: str, source_id: Any) -> uuid.UUID | None:
        if source_id is None or str(source_id).strip() == "":
            return None
        return self.maps.get((table, str(source_id).strip()))

    def remember(self, table: str, source_id: Any, target_table: str, target_id: uuid.UUID) -> None:
        self.maps[(table, str(source_id))] = target_id
        self.db.add(MigrationIdMap(tenant_id=self.tid, source_table=table, source_id=str(source_id),
                                   target_table=target_table, target_id=target_id, run_id=self.run_id))
        self.stat(table).imported += 1

    def skip_if_done(self, table: str, row: dict[str, Any]) -> bool:
        key = (table, str(row["id"]))
        if key in self.maps or key in self.quarantined:
            self.stat(table).already_imported += 1
            return True
        return False

    def quarantine(self, table: str, row: dict[str, Any], reason: str) -> None:
        self.quarantined.add((table, str(row["id"])))
        self.db.add(MigrationQuarantine(tenant_id=self.tid, source_table=table, source_id=str(row["id"]), reason=reason,
                                        payload=_json_safe(row), run_id=self.run_id))
        self.stat(table).quarantined += 1

    def ts(self, value: Any) -> datetime | None:
        """SQLite CURRENT_TIMESTAMP values are UTC; ISO values with 'T' came from local datetime.now()."""
        if not value:
            return None
        text_value = str(value).strip()
        try:
            dt = datetime.fromisoformat(text_value.replace("Z", "+00:00"))
        except ValueError:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=self.tz if "T" in text_value else timezone.utc)
        return dt

    def stamp(self, obj, row: dict[str, Any]) -> None:
        created = self.ts(row.get("created_at"))
        if created is not None:
            obj.created_at = created
            if hasattr(obj, "updated_at"):
                obj.updated_at = self.ts(row.get("updated_at")) or created

    # ------------------------------------------------------------ entities
    def settings(self) -> None:
        rows = self.rows("settings")
        st = self.stat("settings")
        st.source = len(rows)
        if not rows:
            return
        row = rows[0]
        hs = self.db.scalars(select(HospitalSettings).where(HospitalSettings.tenant_id == self.tid)).first()
        if hs is None:
            hs = HospitalSettings(tenant_id=self.tid)
            self.db.add(hs)
        for f in SETTINGS_FIELDS:
            if row.get(f) not in (None, ""):
                setattr(hs, f, row[f])
        for f in ("inactive", "auto_start", "auto_backup"):
            if row.get(f) is not None:
                setattr(hs, f, bool(row[f]))
        if row.get("imageConfig"):
            try:
                hs.image_config = json.loads(row["imageConfig"]) if isinstance(row["imageConfig"], str) else row["imageConfig"]
            except ValueError:
                st.notes.append("imageConfig was not valid JSON and was not copied")
        ensure_default_sequences(self.db, self.tid)
        seq = self.db.scalars(select(NumberingSequence).where(
            NumberingSequence.tenant_id == self.tid, NumberingSequence.entity == "patient",
            NumberingSequence.scope_key == "tenant").with_for_update()).first()
        prefix = str(row.get("prefix") or "").strip()
        if prefix:
            # Legacy IDs are prefix + zero-padded number with no separator (e.g. PAT000113).
            seq.prefix, seq.format = prefix, "{prefix}{seq}"
            seq.padding = int(row.get("pad_length") or 6)
            seq.current_value = max(seq.current_value, int(row.get("next_number") or 1) - 1)
        st.imported = 1
        st.notes.append(f"patient numbering: prefix={seq.prefix} padding={seq.padding} next={seq.current_value + 1}")

    def referral_doctors(self) -> None:
        rows = self.rows("referral_doctors")
        self.stat("referral_doctors").source = len(rows)
        for row in rows:
            if self.skip_if_done("referral_doctors", row):
                continue
            d = ReferralDoctor(tenant_id=self.tid, legacy_id=row["id"], name=(row.get("name") or "Unknown Referral").strip(),
                               qualification=row.get("qualification"), specialty=row.get("specialty"),
                               hospital=row.get("hospital"), clinic_address=row.get("clinic_address"),
                               phone=row.get("phone"), email=row.get("email"),
                               registration_number=row.get("registration_number"))
            self.stamp(d, row)
            self.db.add(d)
            self.db.flush()
            self.remember("referral_doctors", row["id"], "referral_doctors", d.id)

    def options(self, table: str, model, key: str) -> None:
        rows = self.rows(table)
        self.stat(table).source = len(rows)
        for row in rows:
            if self.skip_if_done(table, row):
                continue
            if not row.get(key) or row.get("value") in (None, ""):
                self.quarantine(table, row, f"missing {key} or value")
                continue
            self.db.execute(pg_insert(model).values(tenant_id=self.tid, legacy_id=row["id"], value=str(row["value"]),
                                                    **{key: row[key]}).on_conflict_do_nothing())
            target = self.db.scalars(select(model.id).where(model.tenant_id == self.tid, getattr(model, key) == row[key],
                                                            model.value == str(row["value"]))).first()
            self.remember(table, row["id"], table, target)

    def report_templates(self) -> None:
        rows = self.rows("report_templates")
        self.stat("report_templates").source = len(rows)
        for row in rows:
            if self.skip_if_done("report_templates", row):
                continue
            views = row.get("views")
            try:
                views = json.loads(views) if isinstance(views, str) and views else (views or [])
            except ValueError:
                views = []
            t = ReportTemplate(tenant_id=self.tid, legacy_id=row["id"], title=row.get("title") or "Untitled template",
                               scan_type=row.get("scan_type"), layout=row.get("layout"), views=views)
            self.stamp(t, row)
            self.db.add(t)
            self.db.flush()
            self.remember("report_templates", row["id"], "report_templates", t.id)

    def narrative(self, table: str, model) -> None:
        rows = self.rows(table)
        self.stat(table).source = len(rows)
        for row in rows:
            if self.skip_if_done(table, row):
                continue
            name = (row.get("name") or "").strip()
            exists = self.db.scalar(select(func.count()).select_from(model).where(
                model.tenant_id == self.tid, func.lower(func.trim(model.name)) == name.lower()))
            if not name or not row.get("content") or exists:
                self.quarantine(table, row, "missing name/content or duplicate name")
                continue
            t = model(tenant_id=self.tid, legacy_id=row["id"], name=name, content=row["content"])
            self.stamp(t, row)
            self.db.add(t)
            self.db.flush()
            self.remember(table, row["id"], table, t.id)

    def zscores(self) -> None:
        rows = self.rows("zscore_references")
        self.stat("zscore_references").source = len(rows)
        existing = {z.parameter_key: z for z in self.db.scalars(select(ZScoreReference).where(ZScoreReference.tenant_id == self.tid))}
        for row in rows:
            if self.skip_if_done("zscore_references", row):
                continue
            key = row.get("parameter_key")
            if not key:
                self.quarantine("zscore_references", row, "missing parameter_key")
                continue
            z = existing.get(key) or ZScoreReference(tenant_id=self.tid, parameter_key=key,
                                                     parameter_name=row.get("parameter_name") or key)
            # The hospital's own configured values are copied as they are; nothing is filled in.
            z.mean, z.standard_deviation = row.get("mean"), row.get("standard_deviation")
            z.unit = row.get("unit") or z.unit or "mm"
            z.report_type = row.get("report_type") or z.report_type or "Fetal Echo"
            z.legacy_id = row["id"]
            if key not in existing:
                self.db.add(z)
            self.db.flush()
            self.remember("zscore_references", row["id"], "zscore_references", z.id)

    def users(self) -> None:
        from app.compat.router import _role_for_user_type

        rows = self.rows("users")
        st = self.stat("users")
        st.source = len(rows)
        for row in rows:
            if self.skip_if_done("users", row):
                continue
            email = (row.get("email") or "").strip().lower()
            if not EMAIL_RE.match(email):
                self.quarantine("users", _redact_user(row), "no valid email address: invite this person manually")
                continue
            role = _role_for_user_type(row.get("user_type"))
            name = " ".join(x for x in [row.get("first_name"), row.get("middle_name"), row.get("last_name")] if x) or email
            if not self.invite_users:
                self.quarantine("users", _redact_user(row), "user import disabled (--no-invite-users)")
                continue
            raw = f"{self.tid}.{new_opaque_token()}"
            inv = UserInvitation(tenant_id=self.tid, email=email, full_name=name, role_codes=[role], branch_ids=[],
                                 all_branches=True, designation=row.get("designation") or row.get("user_type"),
                                 token_hash=hash_token(raw), expires_at=utcnow() + timedelta(days=14))
            self.db.add(inv)
            self.db.flush()
            self.remember("users", row["id"], "user_invitations", inv.id)
            link = f"{get_settings().frontend_url}/accept-invitation?token={raw}"
            self.pending_emails.append((email, f"Your Echo AI account at {self.tenant.name}",
                                        f"Hello {name},\n\n{self.tenant.name} has moved to the new Echo AI platform.\n"
                                        f"Set your password here: {link}\n\nThis link expires in 14 days."))
        if rows:
            st.notes.append("legacy passwords were not imported; invited staff set a new password")

    def patients(self) -> None:
        rows = self.rows("patients")
        self.stat("patients").source = len(rows)
        taken = {c.upper() for c in self.db.scalars(select(Patient.patient_code).where(Patient.tenant_id == self.tid))}
        for row in rows:
            if self.skip_if_done("patients", row):
                continue
            code = str(row.get("patient_id") or "").strip()
            if not code:
                self.quarantine("patients", row, "no patient ID in the source record")
                continue
            if code.upper() in taken:
                self.quarantine("patients", row, f"patient ID {code} already exists in this hospital; review before merging")
                continue
            data = dict(row)
            data["registration_date"] = row.get("registration_date") or str(row.get("created_at") or "")[:10] or None
            p = Patient(tenant_id=self.tid, legacy_id=row["id"], branch_id=self.default_branch, patient_code=code,
                        code_source="legacy", first_name=str(row.get("first_name") or ""))
            L.apply_patient_fields(p, data, creating=True)
            # Do not let form defaults invent values the source did not have.
            p.gender = row.get("gender") or None
            p.nationality = row.get("nationality") or None
            p.country = row.get("country") or None
            ref = self.mapped("referral_doctors", row.get("referred_by_doctor_id"))
            p.referral_doctor_id = ref
            if row.get("referred_by_doctor_id") not in (None, "") and ref is None:
                p.extra = {**(p.extra or {}), "legacy_referred_by_doctor_id": row.get("referred_by_doctor_id")}
            self.stamp(p, row)
            self.db.add(p)
            self.db.flush()
            taken.add(code.upper())
            self.remember("patients", row["id"], "patients", p.id)

    def _patient_for(self, ref: Any) -> uuid.UUID | None:
        target = self.mapped("patients", ref)
        if target is None and ref not in (None, ""):
            target = self.db.scalars(select(Patient.id).where(Patient.tenant_id == self.tid,
                                                              func.upper(Patient.patient_code) == str(ref).strip().upper())).first()
        return target

    def visits(self) -> None:
        rows = self.rows("visits")
        self.stat("visits").source = len(rows)
        for row in rows:
            if self.skip_if_done("visits", row):
                continue
            pid = self._patient_for(row.get("patient_id"))
            if pid is None:
                self.quarantine("visits", row, "patient not found in this hospital's migrated data")
                continue
            visit_date = L.parse_local_datetime(row.get("visit_date"), self.tz) or self.ts(row.get("created_at"))
            if visit_date is None:
                self.quarantine("visits", row, "visit has no usable date")
                continue
            to_int = lambda v: int(v) if str(v or "").strip().isdigit() else 0
            v = Visit(tenant_id=self.tid, legacy_id=row["id"], branch_id=self.default_branch, patient_id=pid,
                      visit_code=next_code(self.db, self.tid, "visit"), visit_date=visit_date,
                      visit_type=row.get("visit_type"), scan_type=row.get("scan_type"),
                      report_template=row.get("report_template"), legacy_doctor_id=L.to_int(row.get("doctor_id")),
                      diagnosis=row.get("diagnosis"), notes=row.get("notes"), referral_doctor=row.get("referral_doctor"),
                      image_count=to_int(row.get("image_count")), avi=to_int(row.get("avi")),
                      pregnancy=to_int(row.get("pregnancy")), ob=row.get("ob"))
            self.stamp(v, row)
            self.db.add(v)
            self.db.flush()
            self.remember("visits", row["id"], "visits", v.id)

    def scans(self) -> None:
        rows = self.rows("scans")
        st = self.stat("scans")
        st.source = len(rows)
        for row in rows:
            if self.skip_if_done("scans", row):
                continue
            pid = self._patient_for(row.get("patient_id"))
            if pid is None:
                self.quarantine("scans", row, "patient not found in this hospital's migrated data")
                continue
            if row.get("scan_type") not in SCAN_TYPES:
                self.quarantine("scans", row, f"unsupported scan type {row.get('scan_type')!r}")
                continue
            visit_ref = row.get("visit_id")
            vid = self.mapped("visits", visit_ref)
            if vid is not None and self.db.get(Visit, vid).patient_id != pid:
                st.notes.append(f"scan {row['id']}: visit {visit_ref} belongs to another patient; link dropped")
                vid = None
            elif vid is None and str(visit_ref or "").strip():
                st.notes.append(f"scan {row['id']}: visit {visit_ref} not found; imported without a visit link")
            s = EchoScan(tenant_id=self.tid, legacy_id=row["id"], branch_id=self.default_branch, patient_id=pid,
                         visit_id=vid, scan_type=row["scan_type"],
                         scan_date=L.parse_local_datetime(row.get("scan_date"), self.tz) or self.ts(row.get("created_at")) or utcnow(),
                         scan_code=next_code(self.db, self.tid, "scan"),
                         legacy_status=row.get("status"), status=L.scan_status_from_legacy(row.get("status")),
                         findings=row.get("findings"), clinical_data=L.parse_findings(row.get("findings")),
                         conclusion=row.get("conclusion"))
            for legacy_key, attr in L.SCAN_TEXT_FIELDS.items():
                if legacy_key != "conclusion":
                    setattr(s, attr, row.get(legacy_key))
            for legacy_key, attr in L.SCAN_FLAG_FIELDS.items():
                setattr(s, attr, bool(row.get(legacy_key)))
            self.stamp(s, row)
            self.db.add(s)
            self.db.flush()
            self.remember("scans", row["id"], "echo_scans", s.id)

    def reports(self) -> None:
        rows = self.rows("clinical_reports")
        self.stat("clinical_reports").source = len(rows)
        for row in rows:
            if self.skip_if_done("clinical_reports", row):
                continue
            sid = self.mapped("scans", row.get("scan_id"))
            scan = self.db.get(EchoScan, sid) if sid else None
            pid = self._patient_for(row.get("patient_id")) if str(row.get("patient_id") or "").strip().isdigit() else None
            if pid is None and scan is not None:
                pid = scan.patient_id  # legacy UI stored the literal text 'patient_id'; the scan identifies the patient
            if pid is None:
                self.quarantine("clinical_reports", row, "no patient and no scan to identify one")
                continue
            if scan is not None and scan.patient_id != pid:
                self.quarantine("clinical_reports", row, "report patient and scan patient disagree")
                continue
            r = MedicalReport(tenant_id=self.tid, legacy_id=row["id"], branch_id=self.default_branch, patient_id=pid,
                              scan_id=sid, visit_id=scan.visit_id if scan else None,
                              report_code=next_code(self.db, self.tid, "report"), scan_type=row.get("scan_type"),
                              report_title=row.get("report_title"), findings=row.get("findings"),
                              conclusion=row.get("conclusion"), legacy_status=row.get("status"),
                              status=L.report_status_from_legacy(row.get("status")))
            self.stamp(r, row)
            self.db.add(r)
            self.db.flush()
            self.remember("clinical_reports", row["id"], "medical_reports", r.id)

    def media(self) -> None:
        rows = self.rows("media_records")
        self.stat("media_records").source = len(rows)
        for row in rows:
            if self.skip_if_done("media_records", row):
                continue
            content, ext = self._media_bytes(row)
            if content is None:
                self.quarantine("media_records", {k: v for k, v in row.items() if k != "data_url"},
                                "image file not found (pass --uploads-dir) or unreadable")
                continue
            pid = self._patient_for(row.get("patient_id"))
            vid = self.mapped("visits", row.get("visit_id"))
            key = storage.build_key(self.tid, "images", ext)
            sha = storage.put(key, content)
            f = StoredFile(tenant_id=self.tid, legacy_id=row["id"], branch_id=self.default_branch, patient_id=pid,
                           visit_id=vid, kind="image", storage_backend="local", storage_key=key,
                           original_name=row.get("name") or f"image{ext}", content_type=row.get("type") or f"image/{ext[1:]}",
                           size_bytes=len(content), sha256=sha, caption=row.get("caption"),
                           source_type=row.get("source_type") or "local", malware_status="skipped",
                           status=row.get("status") or "Uploaded")
            self.stamp(f, row)
            self.db.add(f)
            self.db.flush()
            self.remember("media_records", row["id"], "stored_files", f.id)

    def _media_bytes(self, row: dict[str, Any]) -> tuple[bytes | None, str]:
        data_url = row.get("data_url") or ""
        if data_url.startswith("data:image/") and ";base64," in data_url:
            header, b64 = data_url.split(";base64,", 1)
            ext = "." + header.split("/", 1)[1].replace("jpeg", "jpg")
            try:
                return base64.b64decode(b64), ext
            except ValueError:
                return None, ""
        name = row.get("stored_filename") or os.path.basename(str(row.get("url") or ""))
        if self.uploads_dir and name and re.fullmatch(r"[A-Za-z0-9._-]+", name):
            path = (self.uploads_dir / name).resolve()
            if path.parent == self.uploads_dir.resolve() and path.is_file():
                return path.read_bytes(), path.suffix.lower()
        return None, ""

    def saved_queries(self) -> None:
        rows = self.rows("saved_queries")
        self.stat("saved_queries").source = len(rows)
        for row in rows:
            if self.skip_if_done("saved_queries", row):
                continue
            query = row.get("query")
            try:
                query = json.loads(query) if isinstance(query, str) else query
            except ValueError:
                query = {"text": query}
            q = SavedQuery(tenant_id=self.tid, legacy_id=row["id"], name=row.get("name") or "Saved query",
                           query=query if isinstance(query, dict) else {"value": query})
            self.stamp(q, row)
            self.db.add(q)
            self.db.flush()
            self.remember("saved_queries", row["id"], "saved_queries", q.id)

    def audit_logs(self) -> None:
        rows = self.rows("audit_logs")
        self.stat("audit_logs").source = len(rows)
        for row in rows:
            if self.skip_if_done("audit_logs", row):
                continue
            pid = self.mapped("patients", row.get("entity_id")) if row.get("entity_type") == "patient" else None
            if pid is None or row.get("field_name") != "first_name":
                self.quarantine("audit_logs", row, "audit entry does not refer to a migrated patient first-name change")
                continue
            audit.append_row(self.db, AuditLog.__table__, dict(
                tenant_id=self.tid, user_role=row.get("role"), action="patients.first_name_updated", module="patients",
                entity_type="patient", entity_id=str(pid), changed_fields=["first_name"],
                old_values={"first_name": row.get("old_value") or ""},
                new_values={"first_name": row.get("new_value") or "", "performed_by": row.get("performed_by") or ""},
                status="success", request_id=f"legacy-import:{self.run_id}", created_at=self.ts(row.get("created_at"))))
            self.remember("audit_logs", row["id"], "audit_logs", pid)

    def run(self) -> None:
        self.settings()
        self.referral_doctors()
        self.options("custom_options", CustomOption, "field")
        self.options("lookup_options", LookupOption, "category")
        self.report_templates()
        self.narrative("disclaimer_templates", DisclaimerTemplate)
        self.narrative("impression_templates", ImpressionTemplate)
        self.zscores()
        self.users()
        self.patients()
        self.visits()
        self.scans()
        self.reports()
        self.media()
        self.saved_queries()
        self.audit_logs()

    def report(self) -> dict[str, Any]:
        tables = {}
        ok = True
        for name, st in self.stats.items():
            accounted = st.imported + st.already_imported + st.quarantined
            balanced = name == "settings" or accounted == st.source
            ok = ok and balanced
            tables[name] = {"source": st.source, "imported": st.imported, "already_imported": st.already_imported,
                            "quarantined": st.quarantined, "balanced": balanced, "notes": st.notes[:50]}
        return {"tenant_id": str(self.tid), "tenant": self.tenant.name, "tables": tables, "all_rows_accounted_for": ok}


def _redact_user(row: dict[str, Any]) -> dict[str, Any]:
    return {k: ("[not imported]" if k in ("password", "signature") else v) for k, v in row.items()}


def migrate(sqlite_path: str | Path, tenant_id: uuid.UUID, *, apply: bool = False, uploads_dir: str | Path | None = None,
            invite_users: bool = True) -> dict[str, Any]:
    """Import ``sqlite_path`` into ``tenant_id``. Returns the reconciliation report."""
    path = Path(sqlite_path).resolve()
    if not path.is_file():
        raise FileNotFoundError(path)
    src = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    src.row_factory = sqlite3.Row
    pending_emails: list[tuple[str, str, str]] = []
    try:
        with db_session(DbContext(platform=True)) as db:
            tenant = db.get(Tenant, tenant_id)
            if tenant is None:
                raise ValueError(f"Hospital {tenant_id} does not exist. Onboard it first.")
            run = MigrationRun(source=path.name, source_sha256=_sha256(path), tenant_id=tenant_id, dry_run=not apply,
                               status="running")
            db.add(run)
            db.flush()
            set_context(db, DbContext(tenant_id=tenant_id))
            migrator = Migrator(db, src, tenant, run.id, uploads_dir=Path(uploads_dir) if uploads_dir else None,
                                invite_users=invite_users)
            migrator.run()
            db.flush()
            report = migrator.report()
            report.update({"run_id": str(run.id), "dry_run": not apply, "source": str(path),
                           "source_sha256": run.source_sha256})
            set_context(db, DbContext(platform=True))
            run.status, run.report, run.finished_at = "succeeded", report, utcnow()
            if not apply:
                raise _DryRun(report)
            pending_emails = migrator.pending_emails
    except _DryRun as dry:
        return dry.report
    finally:
        src.close()
    for to, subject, body in pending_emails:
        send_email(to, subject, body)
    return report
