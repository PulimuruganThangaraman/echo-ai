import json
import os
import shutil
import sqlite3
import sys
import tempfile

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import main as backend_main
from import_icd10 import ensure_icd_schema

REAL_DB_PATH = os.path.join(BACKEND_DIR, "echo.db")


@pytest.fixture()
def isolated_client():
    """Clone echo.db structure + ICD master data (or lightweight copy) into a temp DB for safe tests."""
    tmpdir = tempfile.mkdtemp(prefix="echoai_icd_test_")
    temp_db = os.path.join(tmpdir, "test_echo.db")
    shutil.copy2(REAL_DB_PATH, temp_db)

    old_db = backend_main.DB_PATH
    backend_main.DB_PATH = temp_db
    try:
        backend_main.init_db()
        client = TestClient(backend_main.app)
        yield client, temp_db
    finally:
        backend_main.DB_PATH = old_db
        shutil.rmtree(tmpdir, ignore_errors=True)


def _create_patient_visit_scan(client):
    p_res = client.post(
        "/api/patients",
        json={
            "patient_id": "TM999001",
            "first_name": "ICD",
            "last_name": "Tester",
            "gender": "Female",
            "age": 30,
            "mobile": "+91 9876543210",
        },
    )
    assert p_res.status_code in (200, 201), p_res.text
    patient_id = p_res.json()["data"]["id"]

    v_res = client.post(
        f"/api/patients/{patient_id}/visits",
        json={"scan_type": "Adult Echo", "visit_type": "Adult Echo", "visit_date": "2026-12-30"},
    )
    assert v_res.status_code in (200, 201), v_res.text
    visit_id = v_res.json()["data"]["id"]

    s_res = client.post(
        "/api/scans",
        json={
            "patient_id": patient_id,
            "visit_id": visit_id,
            "scan_type": "Adult Echo",
            "findings": json.dumps({"impression": {"final_impression": "Test"}}),
        },
    )
    assert s_res.status_code in (200, 201), s_res.text
    scan_id = s_res.json()["data"]["id"]
    return patient_id, visit_id, scan_id


def test_real_imported_counts_and_active_fy():
    conn = sqlite3.connect(f"file:{REAL_DB_PATH}?mode=ro", uri=True)
    total = conn.execute("SELECT COUNT(*) FROM icd10_codes").fetchone()[0]
    fy26 = conn.execute("SELECT COUNT(*) FROM icd10_codes WHERE fiscal_year = 'FY2026'").fetchone()[0]
    fy27 = conn.execute("SELECT COUNT(*) FROM icd10_codes WHERE fiscal_year = 'FY2027'").fetchone()[0]
    dups = conn.execute(
        "SELECT COUNT(*) FROM (SELECT fiscal_year, code, COUNT(*) c FROM icd10_codes GROUP BY fiscal_year, code HAVING c > 1)"
    ).fetchone()[0]
    active = conn.execute("SELECT fiscal_year, is_active FROM icd10_datasets WHERE is_active = 1").fetchall()
    conn.execute("PRAGMA foreign_keys = ON")
    fk_violations = conn.execute("PRAGMA foreign_key_check").fetchall()
    conn.close()

    assert total == 196589
    assert fy26 == 98186
    assert fy27 == 98403
    assert dups == 0
    assert active == [("FY2027", 1)]
    assert fk_violations == []


def test_search_ranking_exact_prefix_description(isolated_client):
    client, _ = isolated_client

    ds = client.get("/api/icd10/datasets").json()
    assert ds["success"] is True
    assert ds["active_fiscal_year"] == "FY2027"

    exact = client.get("/api/icd10/search", params={"q": "Q21.0"}).json()
    assert exact["success"] is True
    assert exact["data"][0]["code"] == "Q21.0"
    assert exact["data"][0]["match_type"] == "exact"
    assert exact["data"][0]["fiscal_year"] == "FY2027"
    assert "short_description" in exact["data"][0]
    assert "long_description" in exact["data"][0]
    assert exact["data"][0]["is_billable"] is True

    prefix = client.get("/api/icd10/search", params={"q": "Q21", "limit": 10}).json()
    assert prefix["success"] is True
    assert prefix["data"][0]["code"] == "Q21"
    assert all(r["code"].startswith("Q21") for r in prefix["data"][:5])

    for term in ("Ventricular septal defect", "Arrhythmia", "Cardiomyopathy"):
        res = client.get("/api/icd10/search", params={"q": term, "limit": 10}).json()
        assert res["success"] is True
        assert res["count"] > 0

    detail = client.get("/api/icd10/codes/Q21.0").json()
    assert detail["success"] is True
    assert detail["data"]["parent"]["code"] == "Q21"


def test_add_remove_duplicate_custom_and_historical_snapshot(isolated_client):
    client, temp_db = isolated_client
    patient_id, visit_id, scan_id = _create_patient_visit_scan(client)
    headers = {"X-User-Role": "Doctor"}

    # Add FY2026 I42.0 (billable=True in FY2026, False in FY2027) + duplicate Q21.0 + custom note
    payload = {
        "entries": [
            {"code": "I42.0", "fiscal_year": "FY2026"},
            {"code": "Q21.0"},
            {"code": "q21.0"},  # duplicate master code should be ignored
            {"code": "", "description": "Clinical note: monitor shunt size", "source_type": "custom"},
        ]
    }
    save_res = client.put(f"/api/scans/{scan_id}/icd-codes", json=payload, headers=headers)
    assert save_res.status_code == 200, save_res.text
    body = save_res.json()
    assert len(body["data"]) == 3
    assert body["icdCode"] == "I42.0, Q21.0"

    # Reopen and verify snapshot + custom comment preservation
    reopen = client.get(f"/api/scans/{scan_id}/icd-codes").json()
    by_code = {item["code"]: item for item in reopen["data"] if item["source_type"] == "master"}
    customs = [item for item in reopen["data"] if item["source_type"] == "custom"]
    assert by_code["I42.0"]["fiscal_year"] == "FY2026"
    assert by_code["I42.0"]["is_billable"] is True
    assert by_code["Q21.0"]["fiscal_year"] == "FY2027"
    assert len(customs) == 1
    assert customs[0]["description"] == "Clinical note: monitor shunt size"

    # Verify scans.icdCode and findings JSON icdComments stay synchronized
    scan_row = client.get(f"/api/scans/{scan_id}").json()["data"]
    assert scan_row["icdCode"] == "I42.0, Q21.0"
    parsed_findings = json.loads(scan_row["findings"])
    assert len(parsed_findings["icdComments"]) == 3

    # Verify master update does NOT alter historical snapshot
    conn = sqlite3.connect(temp_db)
    conn.execute(
        "UPDATE icd10_codes SET short_description = 'CHANGED DESC' WHERE fiscal_year = 'FY2026' AND code = 'I42.0'"
    )
    conn.commit()
    conn.close()
    after_master_change = client.get(f"/api/scans/{scan_id}/icd-codes").json()
    saved_i42 = [x for x in after_master_change["data"] if x["code"] == "I42.0"][0]
    assert saved_i42["short_description"] == "Dilated cardiomyopathy"

    # Remove Q21.0, keep I42.0 and custom comment
    remove_res = client.put(
        f"/api/scans/{scan_id}/icd-codes",
        json={"entries": [saved_i42, customs[0]]},
        headers=headers,
    )
    assert remove_res.status_code == 200
    assert remove_res.json()["icdCode"] == "I42.0"

    # Delete visit cascades cleanly to report_icd_codes with FK enforcement ON
    del_res = client.delete(f"/api/patients/{patient_id}/visits/{visit_id}")
    assert del_res.status_code == 200, del_res.text
    conn = sqlite3.connect(temp_db)
    conn.execute("PRAGMA foreign_keys = ON")
    leftover = conn.execute("SELECT COUNT(*) FROM report_icd_codes WHERE scan_id = ?", (scan_id,)).fetchone()[0]
    fk_violations = conn.execute("PRAGMA foreign_key_check").fetchall()
    conn.close()
    assert leftover == 0
    assert fk_violations == []


def test_transaction_rollback_and_xor_constraint(isolated_client):
    client, temp_db = isolated_client
    _, _, scan_id = _create_patient_visit_scan(client)
    headers = {"X-User-Role": "Doctor"}

    init_save = client.put(
        f"/api/scans/{scan_id}/icd-codes",
        json={"entries": [{"code": "Q21.0"}]},
        headers=headers,
    )
    assert init_save.status_code == 200

    # Verify XOR CHECK constraint blocks dual ownership
    conn = sqlite3.connect(temp_db)
    conn.execute("PRAGMA foreign_keys = ON")
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            """
            INSERT INTO report_icd_codes (scan_id, report_id, code, fiscal_year, short_description, source_type)
            VALUES (?, ?, 'I49.9', 'FY2027', 'Arrhythmia', 'master')
            """,
            (scan_id, 1),
        )
    conn.close()

    # Simulate failure mid-transaction -> original Q21.0 must remain intact
    conn = sqlite3.connect(temp_db)
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("DELETE FROM report_icd_codes WHERE scan_id = ?", (scan_id,))
        conn.execute("UPDATE scans SET icdCode = 'BROKEN' WHERE id = ?", (scan_id,))
        raise RuntimeError("Simulated mid-transaction failure")
    except RuntimeError:
        conn.rollback()
    finally:
        conn.close()

    after_rb = client.get(f"/api/scans/{scan_id}/icd-codes").json()
    assert after_rb["icdCode"] == "Q21.0"
    assert [x["code"] for x in after_rb["data"]] == ["Q21.0"]


def test_legacy_report_compatibility(isolated_client):
    client, _ = isolated_client
    patient_id, visit_id, _ = _create_patient_visit_scan(client)
    # Create scan with legacy plain icdCode and no icdComments JSON
    legacy = client.post(
        "/api/scans",
        json={
            "patient_id": patient_id,
            "visit_id": visit_id,
            "scan_type": "Pediatric Echo",
            "icdCode": "Q21.0",
            "findings": "Normal valves",
        },
    )
    assert legacy.status_code == 200
    assert legacy.json()["data"]["icdCode"] == "Q21.0"
