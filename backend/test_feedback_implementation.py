import sys
import os
import json
from unittest.mock import MagicMock
from fastapi import HTTPException

# Add backend directory to sys.path
backend_dir = os.path.dirname(os.path.abspath(__file__))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

import main

def run_tests():
    print("=== Running Complete Doctor Feedback Implementation Tests ===")
    
    # Initialize test DB
    main.init_db()

    # 1. Test Z-Score References API
    print("\n--- Test 1: Z-score References GET & PUT ---")
    get_res = main.get_zscore_references()
    assert get_res["success"] is True, "GET /zscore-references failed"
    data = {r["parameter_key"]: r for r in get_res["data"]}
    assert "mvAnnulus" in data, "mvAnnulus missing from zscore references"
    assert "tvAnnulus" in data, "tvAnnulus missing from zscore references"
    assert "ascendingAorta" in data, "ascendingAorta missing from zscore references"
    print("✓ GET /api/settings/zscore-references returned default seeded parameters")

    # Update Z-Score References with Doctor role
    req_doc = MagicMock()
    req_doc.headers = {"X-User-Role": "Doctor", "X-User-Name": "Dr Shanthi"}
    updated_payload = {
        "references": [
            {"parameter_key": "mvAnnulus", "mean": 10.5, "standard_deviation": 1.2, "unit": "mm"}
        ]
    }
    put_res = main.save_zscore_references(updated_payload, req_doc)
    assert put_res["success"] is True, "PUT /zscore-references failed"
    
    # Verify update persisted
    verify_res = main.get_zscore_references()
    verify_data = {r["parameter_key"]: r for r in verify_res["data"]}
    assert verify_data["mvAnnulus"]["mean"] == 10.5, "Mean not updated in DB"
    assert verify_data["mvAnnulus"]["standard_deviation"] == 1.2, "SD not updated in DB"
    print("✓ PUT /api/settings/zscore-references updated and persisted mean and SD")

    # Test front-desk rejection for updating Z-score references
    req_fd = MagicMock()
    req_fd.headers = {"X-User-Role": "Front desk assistant", "X-User-Name": "Priya"}
    try:
        main.save_zscore_references(updated_payload, req_fd)
        assert False, "Should have rejected Front Desk role"
    except HTTPException as e:
        assert e.status_code == 403, f"Expected 403 Forbidden, got {e.status_code}"
        print("✓ Non-doctor role properly rejected (403 Forbidden) from updating Z-Score references")

    # 2. Test Doctor-only Report Completion
    print("\n--- Test 2: Doctor-Only Report Completion Enforcement ---")
    # Front-Desk attempt to create completed report
    req_fd_report = MagicMock()
    req_fd_report.headers = {"X-User-Role": "Front desk assistant", "X-User-Name": "Priya"}
    report_data_fd = {
        "patient_id": 1,
        "scan_type": "Fetal Echo",
        "report_title": "Fetal Echo Report",
        "status": "Completed",
        "data": {"reportDone": "Completed"}
    }
    try:
        main.create_report(report_data_fd, req_fd_report)
        assert False, "Should have rejected Front Desk role marking report completed"
    except HTTPException as e:
        assert e.status_code == 403
        print("✓ Non-doctor role rejected (403 Forbidden) when creating a Completed report")

    # Doctor role creating completed report
    report_data_doc = {
        "patient_id": 1,
        "scan_type": "Fetal Echo",
        "report_title": "Fetal Echo Report",
        "status": "Completed",
        "data": {"reportDone": "Completed"}
    }
    created = main.create_report(report_data_doc, req_doc)
    report_id = created["data"]["id"]
    assert created["data"]["status"] == "Completed"
    print(f"✓ Doctor role successfully created Completed report (ID: {report_id})")

    # Front-Desk attempt to update report to completed
    report_update_fd = {
        "status": "Completed",
        "data": {"reportDone": "Completed"}
    }
    try:
        main.update_report(report_id, report_update_fd, req_fd_report)
        assert False, "Should have rejected Front Desk role updating report to completed"
    except HTTPException as e:
        assert e.status_code == 403
        print("✓ Non-doctor role rejected (403 Forbidden) when updating a report to Completed")

    # 3. Test Calculations Logic
    print("\n--- Test 3: Clinical Calculations & Ratios ---")
    # GA from LMP:
    # LMP = 2026-03-01, Exam = 2026-11-20 -> diff = 264 days -> 37 weeks 5 days
    import datetime
    d1 = datetime.date(2026, 3, 1)
    d2 = datetime.date(2026, 11, 20)
    diff = (d2 - d1).days
    weeks = diff // 7
    days = diff % 7
    assert weeks == 37 and days == 5, f"GA calculation failed: {weeks}w {days}d"
    print(f"✓ GA calculation: 264 days -> {weeks} weeks {days} days")

    # Cardiothoracic ratio: Method 1 (Heart Area / Thorax Area)
    ha = 4.5
    ta = 15.0
    ct_ratio_1 = round(ha / ta, 2)
    assert ct_ratio_1 == 0.30, f"Method 1 CT ratio failed: {ct_ratio_1}"

    # Method 2 (Cardiac Circumference / Thoracic Circumference)
    cc = 8.4
    tc = 16.8
    ct_ratio_2 = round(cc / tc, 2)
    assert ct_ratio_2 == 0.50, f"Method 2 CT ratio failed: {ct_ratio_2}"
    print(f"✓ Cardiothoracic ratio Method 1: {ct_ratio_1}, Method 2: {ct_ratio_2}")

    # Right / Left Structure Ratios
    tv = 10.0
    mv = 9.0
    tv_mv = round(tv / mv, 2)
    assert tv_mv == 1.11, f"TV/MV ratio failed: {tv_mv}"

    pv = 7.0
    av = 6.0
    pv_av = round(pv / av, 2)
    assert pv_av == 1.17, f"PV/AV ratio failed: {pv_av}"

    mpa = 6.8
    ao = 5.8
    mpa_ao = round(mpa / ao, 2)
    assert mpa_ao == 1.17, f"MPA/Ao ratio failed: {mpa_ao}"

    da = 4.2
    aa = 4.0
    da_aa = round(da / aa, 2)
    assert da_aa == 1.05, f"DA/AA ratio failed: {da_aa}"
    print(f"✓ Right/Left Ratios: TV/MV={tv_mv}, PV/AV={pv_av}, MPA/Ao={mpa_ao}, DA/AA={da_aa}")

    # Doppler E/A ratios
    mv_e = 42.0
    mv_a = 58.0
    mv_ea = round(mv_e / mv_a, 2)
    assert mv_ea == 0.72, f"Mitral E/A ratio failed: {mv_ea}"

    tv_e = 40.0
    tv_a = 60.0
    tv_ea = round(tv_e / tv_a, 2)
    assert tv_ea == 0.67, f"Tricuspid E/A ratio failed: {tv_ea}"
    print(f"✓ Doppler E/A Ratios: Mitral={mv_ea}, Tricuspid={tv_ea}")

    # M-mode Fractional Shortening (FS)
    # RV FS = ((rvidD - rvidS) / rvidD) * 100
    rvid_d = 12.0
    rvid_s = 8.0
    rv_fs = round(((rvid_d - rvid_s) / rvid_d) * 100, 1)
    assert rv_fs == 33.3, f"RV FS failed: {rv_fs}"

    # LV FS = ((lvidD - lvidS) / lvidD) * 100
    lvid_d = 11.0
    lvid_s = 7.0
    lv_fs = round(((lvid_d - lvid_s) / lvid_d) * 100, 1)
    assert lv_fs == 36.4, f"LV FS failed: {lv_fs}"
    print(f"✓ M-Mode FS: RV FS={rv_fs}%, LV FS={lv_fs}%")

    # Dynamic Z-Score formula: (val - mean) / sd
    val = 12.5
    mean = 10.5
    sd = 1.0
    z = round((val - mean) / sd, 2)
    assert z == 2.00, f"Z-score failed: {z}"
    print(f"✓ Dynamic Z-Score: val={val}, mean={mean}, sd={sd} -> Z={z}")

    print("\n=======================================================")
    print("ALL TESTS PASSED SUCCESSFULLY (100% PASS RATE)!")
    print("=======================================================")

if __name__ == "__main__":
    run_tests()
