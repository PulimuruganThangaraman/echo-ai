"""SQLite -> PostgreSQL import: dry run, reconciliation, quarantine, idempotency, isolation."""
from __future__ import annotations

import base64
import hashlib
import json
import sqlite3
import uuid

import pytest

from conftest import accept, bearer, onboard

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")

SCHEMA = """
CREATE TABLE settings (id INTEGER PRIMARY KEY, company_name TEXT, centre_name TEXT, id_mode TEXT, prefix TEXT,
    next_number INTEGER, pad_length INTEGER, imageConfig TEXT, auto_start INTEGER, created_at TEXT, updated_at TEXT);
CREATE TABLE referral_doctors (id INTEGER PRIMARY KEY, name TEXT, qualification TEXT, specialty TEXT, hospital TEXT,
    clinic_address TEXT, phone TEXT, email TEXT, registration_number TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE custom_options (id INTEGER PRIMARY KEY, field TEXT, value TEXT, created_at TEXT);
CREATE TABLE lookup_options (id INTEGER PRIMARY KEY, category TEXT, value TEXT, created_at TEXT);
CREATE TABLE report_templates (id INTEGER PRIMARY KEY, title TEXT, scan_type TEXT, layout TEXT, views TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE zscore_references (id INTEGER PRIMARY KEY, parameter_key TEXT, parameter_name TEXT, mean REAL,
    standard_deviation REAL, unit TEXT, report_type TEXT, updated_at TEXT);
CREATE TABLE users (id INTEGER PRIMARY KEY, first_name TEXT, last_name TEXT, middle_name TEXT, user_name TEXT,
    password TEXT, designation TEXT, user_type TEXT, email TEXT, inactive INTEGER, created_at TEXT);
CREATE TABLE patients (id INTEGER PRIMARY KEY, patient_id TEXT, salutation TEXT, first_name TEXT, last_name TEXT,
    gender TEXT, age INTEGER, dob TEXT, mobile TEXT, phone1 TEXT, email TEXT, address TEXT, street TEXT, city TEXT,
    district_city TEXT, state TEXT, pincode TEXT, zip_code TEXT, aadhar_number TEXT, nationality TEXT, country TEXT,
    registration_date TEXT, referred_by_doctor_id INTEGER, age_unit TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE visits (id INTEGER PRIMARY KEY, patient_id INTEGER, visit_date TEXT, visit_type TEXT, doctor_id INTEGER,
    diagnosis TEXT, notes TEXT, referral_doctor TEXT, image_count INTEGER, avi INTEGER, pregnancy INTEGER, ob TEXT,
    scan_type TEXT, report_template TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE scans (id INTEGER PRIMARY KEY, patient_id INTEGER, scan_type TEXT, scan_date TEXT, findings TEXT,
    conclusion TEXT, status TEXT, patient_display_id TEXT, visit_id TEXT, abnormal INTEGER, ambiguity INTEGER,
    growthAbnormality INTEGER, normal INTEGER, normalVariant INTEGER, indication TEXT, diagnosis TEXT,
    referralDoctor TEXT, primaryConsultant TEXT, signedByLeft TEXT, signedByRight TEXT, typedBy TEXT, reviewedBy TEXT,
    icdCode TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE clinical_reports (id INTEGER PRIMARY KEY, patient_id TEXT, scan_id INTEGER, scan_type TEXT,
    report_title TEXT, findings TEXT, conclusion TEXT, status TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE media_records (id INTEGER PRIMARY KEY, patient_id TEXT, visit_id TEXT, name TEXT, type TEXT, size INTEGER,
    status TEXT, url TEXT, data_url TEXT, created_at TEXT);
CREATE TABLE saved_queries (id INTEGER PRIMARY KEY, name TEXT, query TEXT, created_at TEXT);
CREATE TABLE audit_logs (id INTEGER PRIMARY KEY, entity_type TEXT, entity_id TEXT, action TEXT, field_name TEXT,
    old_value TEXT, new_value TEXT, performed_by TEXT, role TEXT, created_at TEXT);
"""

TS = "2026-07-23 06:34:25"


@pytest.fixture()
def legacy_db(tmp_path):
    path = tmp_path / "legacy.db"
    c = sqlite3.connect(path)
    c.executescript(SCHEMA)
    c.execute("INSERT INTO settings VALUES (1, 'Synthetic Clinic', 'Synthetic Centre', 'Auto ID', 'PAT', 5, 6, ?, 1, ?, ?)",
              (json.dumps({"rows": 2}), TS, TS))
    c.execute("INSERT INTO referral_doctors (id, name, specialty, created_at) VALUES (1, 'Dr. Synthetic Referrer', 'Cardiology', ?)", (TS,))
    c.executemany("INSERT INTO custom_options VALUES (?, 'occupation', ?, ?)", [(1, "Teacher", TS), (2, "Teacher", TS)])
    c.execute("INSERT INTO lookup_options VALUES (1, 'religion', 'Synthetic', ?)", (TS,))
    c.execute("INSERT INTO report_templates VALUES (1, 'Std', 'Adult Echo', 'grid', '[1, 2]', ?, ?)", (TS, TS))
    c.execute("INSERT INTO zscore_references VALUES (1, 'mvAnnulus', 'Mitral valve annulus', 1.1, 0.2, 'mm', 'Fetal Echo', ?)", (TS,))
    c.executemany("INSERT INTO users (id, first_name, last_name, user_name, password, user_type, email, inactive, created_at) "
                  "VALUES (?, ?, ?, ?, 'plaintext-secret', ?, ?, 0, ?)",
                  [(1, "Synth", "Doctor", "synth.doc", "Cardiologist", "synth.doc@example.com", TS),
                   (2, "Front", "Desk", "frontdesk", "Front desk assistant", "", TS)])
    c.executemany("INSERT INTO patients (id, patient_id, salutation, first_name, last_name, gender, age, dob, mobile, "
                  "street, district_city, aadhar_number, nationality, registration_date, referred_by_doctor_id, created_at, updated_at) "
                  "VALUES (?, ?, 'Mr.', ?, 'Synthetic', ?, 40, ?, '9000000010', '2 Test Road', 'Chennai', ?, ?, ?, ?, ?, ?)",
                  [(1, "TM000001", "Alpha", "M", "1986-01-01", "111122223333", "Indian", "2026-01-02", 1, TS, TS),
                   (2, "TM000002", "Beta", "", "", "", "", "", None, TS, TS),
                   (3, "TM000003", "Gamma", "F", "02/03/1990", "", "Indian", "2026-01-03", None, TS, TS)])
    c.executemany("INSERT INTO visits (id, patient_id, visit_date, visit_type, scan_type, report_template, created_at, updated_at) "
                  "VALUES (?, ?, ?, 'Adult Echo', 'Adult Echo', 'Standard Echo Report', ?, ?)",
                  [(1, 1, "2026-05-09T12:04:16", TS, TS), (2, 1, "2026-06-23T12:04:16", TS, TS), (3, 99, "2026-06-23T12:04:16", TS, TS)])
    findings = json.dumps({"adult_echo_report": {"lvef": "55"}})
    c.executemany("INSERT INTO scans (id, patient_id, scan_type, scan_date, findings, status, visit_id, abnormal, normal, "
                  "referralDoctor, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'Dr. X', ?, ?)",
                  [(1, 1, "Adult Echo", "2026-05-09T12:04:16", findings, "Completed", "1", 0, TS, TS),
                   (2, 2, "Fetal Echo", "2026-06-23T12:04:16", "", "In Progress", "", 1, TS, TS),
                   (3, 3, "Holter", "2026-06-23T12:04:16", "", "draft", "", 0, TS, TS)])
    c.executemany("INSERT INTO clinical_reports (id, patient_id, scan_id, scan_type, report_title, findings, status, created_at) "
                  "VALUES (?, ?, ?, 'Adult Echo', 'Report', 'Synthetic', ?, ?)",
                  [(1, "patient_id", 1, "final", TS), (2, "2", None, "Draft", TS), (3, "patient_id", None, "draft", TS)])
    c.execute("INSERT INTO media_records VALUES (1, '1', '1', 'view.png', 'image/png', ?, 'Uploaded', '', ?, ?)",
              (len(PNG), "data:image/png;base64," + base64.b64encode(PNG).decode(), TS))
    c.execute("INSERT INTO saved_queries VALUES (1, 'Q', '{\"a\": 1}', ?)", (TS,))
    c.execute("INSERT INTO audit_logs VALUES (1, 'patient', '1', 'update_first_name', 'first_name', 'Alfa', 'Alpha', 'Dr. Synth', 'Doctor', ?)", (TS,))
    c.commit()
    c.close()
    return path


def _md5(path) -> str:
    return hashlib.md5(path.read_bytes()).hexdigest()


def test_legacy_import_end_to_end(client, platform_admin, hospitals, legacy_db):
    from app.migration.legacy_sqlite import migrate

    email = f"legacy.admin.{uuid.uuid4().hex[:6]}@example.com"
    tenant = onboard(client, platform_admin, "Legacy Import Clinic", email)
    token = accept(client, email)["access_token"]
    tid = uuid.UUID(tenant["tenant_id"])
    before = _md5(legacy_db)

    dry = migrate(legacy_db, tid)
    assert dry["dry_run"] is True and dry["all_rows_accounted_for"] is True
    assert client.get("/api/patients", headers=bearer(token)).json()["data"] == []  # nothing written

    report = migrate(legacy_db, tid, apply=True)
    t = report["tables"]
    assert report["all_rows_accounted_for"] is True
    assert (t["patients"]["imported"], t["visits"]["imported"], t["visits"]["quarantined"]) == (3, 2, 1)
    assert (t["scans"]["imported"], t["scans"]["quarantined"]) == (2, 1)
    assert (t["clinical_reports"]["imported"], t["clinical_reports"]["quarantined"]) == (2, 1)
    assert (t["users"]["imported"], t["users"]["quarantined"]) == (1, 1)
    assert t["media_records"]["imported"] == 1 and t["audit_logs"]["imported"] == 1

    again = migrate(legacy_db, tid, apply=True)
    assert again["tables"]["patients"]["imported"] == 0 and again["tables"]["patients"]["already_imported"] == 3
    assert _md5(legacy_db) == before  # the source file is never modified

    h = bearer(token)
    patients = {p["patient_id"]: p for p in client.get("/api/patients", headers=h).json()["data"]}
    assert set(patients) == {"TM000001", "TM000002", "TM000003"}
    alpha = patients["TM000001"]
    assert alpha["aadhaar_no"] == "111122223333" and alpha["visit_count"] == 2 and alpha["dob"] == "1986-01-01"
    assert patients["TM000002"]["gender"] is None  # no invented defaults
    assert patients["TM000003"]["dob"] == "1990-03-02"

    scans = client.get(f"/api/scans/patient/{alpha['id']}", headers=h).json()["data"]
    assert scans[0]["adult_echo_report"] == {"lvef": "55"} and scans[0]["status"] == "Completed"
    reports = client.get(f"/api/clinical-reports?patient_id={alpha['id']}", headers=h).json()["data"]
    assert len(reports) == 1 and reports[0]["status"] == "final"
    assert client.get("/api/settings/next-patient-id", headers=h).json()["data"]["patient_id"] == "PAT000005"
    assert client.get("/api/settings", headers=h).json()["data"]["imageConfig"] == {"rows": 2}
    logs = client.get(f"/api/patients/{alpha['id']}/audit-logs", headers=h).json()["data"]
    assert logs[0]["performed_by"] == "Dr. Synth" and logs[0]["old_value"] == "Alfa"
    images = client.get(f"/api/report-images?patient_id={alpha['id']}", headers=h).json()["data"]
    assert len(images) == 1 and client.get(images[0]["url"]).content == PNG

    # Nothing leaked into the other hospitals
    for key in ("A", "B"):
        codes = {p["patient_id"] for p in client.get("/api/patients", headers=hospitals[key].h()).json()["data"]}
        assert not codes & {"TM000001", "TM000002", "TM000003"}

    from app.services.email import OUTBOX
    assert any(m.to == "synth.doc@example.com" for m in OUTBOX)
    assert not any("plaintext-secret" in m.body for m in OUTBOX)
