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

REAL_DB_PATH = os.path.join(BACKEND_DIR, "echo.db")


@pytest.fixture()
def isolated_client():
    tmpdir = tempfile.mkdtemp(prefix="echoai_icd11_test_")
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


def test_real_icd11_counts_and_coexistence_with_icd10():
    conn = sqlite3.connect(f"file:{REAL_DB_PATH}?mode=ro", uri=True)
    # ICD-11
    i11_total = conn.execute("SELECT COUNT(*) FROM icd11_entities").fetchone()[0]
    i11_fts = conn.execute("SELECT COUNT(*) FROM icd11_entities_fts").fetchone()[0]
    i11_kinds = dict(conn.execute("SELECT class_kind, COUNT(*) FROM icd11_entities GROUP BY class_kind").fetchall())
    i11_active = conn.execute("SELECT release_id, is_active FROM icd11_datasets WHERE is_active=1").fetchall()
    # Clean URLs & titles check (no =hyperlink formula left)
    formula_left = conn.execute("SELECT COUNT(*) FROM icd11_entities WHERE browser_url LIKE '=hyperlink%'").fetchone()[0]
    dash_left = conn.execute("SELECT COUNT(*) FROM icd11_entities WHERE title LIKE '- %'").fetchone()[0]
    # ICD-10 untouched
    i10_total = conn.execute("SELECT COUNT(*) FROM icd10_codes").fetchone()[0]
    i10_active = conn.execute("SELECT fiscal_year FROM icd10_datasets WHERE is_active=1").fetchall()
    # Integrity
    conn.execute("PRAGMA foreign_keys=ON")
    fk_violations = conn.execute("PRAGMA foreign_key_check").fetchall()
    conn.close()

    assert i11_total == 37052
    assert i11_fts == 37052
    assert i11_kinds == {"Chapter": 28, "Block": 1360, "Category": 35664}
    assert i11_active == [("MMS-2026-01", 1)]
    assert formula_left == 0
    assert dash_left == 0
    assert i10_total == 196589
    assert i10_active == [("FY2027",)]
    assert fk_violations == []


def test_icd11_search_and_detail_endpoints(isolated_client):
    client, _ = isolated_client

    ds = client.get("/api/icd11/datasets").json()
    assert ds["success"] is True
    assert ds["active_release_id"] == "MMS-2026-01"

    exact = client.get("/api/icd11/search", params={"q": "LA88.41"}).json()
    assert exact["success"] is True
    assert exact["data"][0]["code"] == "LA88.41"
    assert exact["data"][0]["match_type"] == "exact"
    assert exact["data"][0]["coding_system"] == "ICD-11-MMS"
    assert exact["data"][0]["browser_url"].startswith("https://")
    assert not exact["data"][0]["title"].startswith("- ")

    prefix = client.get("/api/icd11/search", params={"q": "LA88.4", "limit": 10}).json()
    assert prefix["success"] is True
    assert prefix["data"][0]["code"] == "LA88.4"
    assert prefix["count"] >= 5

    fts = client.get("/api/icd11/search", params={"q": "Ventricular septal defect", "limit": 10}).json()
    assert fts["success"] is True
    assert fts["count"] > 0

    detail = client.get("/api/icd11/codes/LA88.4").json()
    assert detail["success"] is True
    assert detail["data"]["code"] == "LA88.4"
    assert detail["data"]["parent"] is not None
    assert len(detail["data"]["children"]) >= 3


def test_mixed_icd10_and_icd11_save_and_reopen(isolated_client):
    client, _ = isolated_client
    p_res = client.post(
        "/api/patients",
        json={"patient_id": "TM999011", "first_name": "Mix", "last_name": "Tester", "gender": "Female", "age": 28, "mobile": "+91 9876543210"},
    )
    assert p_res.status_code in (200, 201), p_res.text
    pid = p_res.json()["data"]["id"]

    v_res = client.post(
        f"/api/patients/{pid}/visits",
        json={"scan_type": "Adult Echo", "visit_type": "Adult Echo", "visit_date": "2026-12-30"},
    )
    assert v_res.status_code in (200, 201), v_res.text
    vid = v_res.json()["data"]["id"]
    scan_id = client.get("/api/scans").json()["data"][0]["id"]

    headers = {"X-User-Role": "Doctor"}
    save_res = client.put(
        f"/api/scans/{scan_id}/icd-codes",
        json={
            "entries": [
                {"code": "Q21.0", "coding_system": "ICD-10-CM"},
                {"code": "LA88.41", "coding_system": "ICD-11-MMS"},
                {"code": "la88.41", "coding_system": "ICD-11-MMS"},  # duplicate blocked
                {"code": "", "description": "Mixed custom note", "source_type": "custom"},
            ]
        },
        headers=headers,
    )
    assert save_res.status_code == 200, save_res.text
    assert len(save_res.json()["data"]) == 3

    reopen = client.get(f"/api/scans/{scan_id}/icd-codes").json()
    systems = {(r["coding_system"], r["code"]) for r in reopen["data"] if r["source_type"] == "master"}
    assert ("ICD-10-CM", "Q21.0") in systems
    assert ("ICD-11-MMS", "LA88.41") in systems
    assert any(r["source_type"] == "custom" and r["description"] == "Mixed custom note" for r in reopen["data"])
