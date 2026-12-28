import os
import sys
from datetime import datetime, timedelta
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import main


def _setup_temp_db(tmp_path, monkeypatch):
    db_file = str(tmp_path / "test_echo.db")
    monkeypatch.setattr(main, "DB_PATH", db_file)
    main.init_db()
    return TestClient(main.app)


def test_appointment_patient_and_visit_conversion_no_duplicate_scans(tmp_path, monkeypatch):
    client = _setup_temp_db(tmp_path, monkeypatch)
    future_dt = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%dT10:30")

    # 1. Create a new pending appointment (unregistered patient + visit + frontend createScan call)
    p_res = client.post(
        "/api/patients",
        json={
            "first_name": "Asha",
            "last_name": "Nair",
            "gender": "Female",
            "age": 29,
            "registration_status": "pending",
            "client_request_id": "req_1_patient",
        },
    )
    assert p_res.status_code == 200
    patient = p_res.json()["data"]
    pid = patient["id"]

    v1_res = client.post(
        f"/api/patients/{pid}/visits",
        json={
            "client_request_id": "req_1_visit",
            "visit_date": future_dt,
            "scan_type": "Adult Echo",
            "appointment_type": "Echo Scan",
            "appointment_status": "Scheduled",
            "referral_doctor": "Self",
        },
    )
    assert v1_res.status_code == 200
    visit1 = v1_res.json()["data"]
    v1_id = visit1["id"]

    # Frontend BookAppointmentModal also calls createScan right after addVisit
    s1_res = client.post(
        "/api/scans",
        json={
            "patient_id": pid,
            "patient_display_id": patient.get("patient_id") or "",
            "visit_id": v1_id,
            "scan_type": "Adult Echo",
            "status": "Scan not started",
            "normal": 1,
        },
    )
    assert s1_res.status_code == 200

    scans_after_appt = client.get("/api/scans").json()["data"]
    assert len(scans_after_appt) == 1
    assert scans_after_appt[0]["visit_id"] == v1_id
    stats_after_appt = client.get("/api/dashboard/stats").json()["data"]
    assert stats_after_appt["total_scans"] == 1
    assert stats_after_appt["adult_echo"] == 1

    # 2. Convert appointment into a registered patient -> no duplicate scan created
    conv_p_res = client.post(
        f"/api/patients/{pid}/convert-to-registered",
        json={"visit_id": v1_id, "first_name": "Asha", "last_name": "Nair"},
    )
    assert conv_p_res.status_code == 200
    reg_patient = conv_p_res.json()["data"]
    assert reg_patient["registration_status"] == "registered"

    scans_after_pat_conv = client.get("/api/scans").json()["data"]
    assert len(scans_after_pat_conv) == 1
    assert scans_after_pat_conv[0]["patient_display_id"] == reg_patient["patient_id"]

    # 3. Convert appointment into a visit -> no duplicate scan created; scan re-linked to visit2
    v2_res = client.post(
        f"/api/patients/{pid}/visits",
        json={
            "client_request_id": "req_2_visit",
            "visit_date": future_dt,
            "scan_type": "Adult Echo",
            "appointment_type": "Echo Scan",
            "appointment_status": "Not Started",
            "source_visit_id": v1_id,
            "referral_doctor": "Self",
        },
    )
    assert v2_res.status_code == 200
    visit2 = v2_res.json()["data"]
    v2_id = visit2["id"]
    assert v2_id != v1_id

    # Frontend BookAppointmentModal calls createScan for the converted visit too
    s2_res = client.post(
        "/api/scans",
        json={
            "patient_id": pid,
            "patient_display_id": reg_patient["patient_id"],
            "visit_id": v2_id,
            "scan_type": "Adult Echo",
            "status": "Scan not started",
            "normal": 1,
        },
    )
    assert s2_res.status_code == 200

    scans_after_visit_conv = client.get("/api/scans").json()["data"]
    assert len(scans_after_visit_conv) == 1
    assert scans_after_visit_conv[0]["visit_id"] == v2_id
    stats_after_visit_conv = client.get("/api/dashboard/stats").json()["data"]
    assert stats_after_visit_conv["total_scans"] == 1
    assert stats_after_visit_conv["adult_echo"] == 1

    # 6. Repeated API submissions -> idempotent, no duplicate created
    v2_dup = client.post(
        f"/api/patients/{pid}/visits",
        json={
            "client_request_id": "req_2_visit_retry",
            "visit_date": future_dt,
            "scan_type": "Adult Echo",
            "appointment_type": "Echo Scan",
            "appointment_status": "Not Started",
            "source_visit_id": v1_id,
        },
    )
    assert v2_dup.status_code == 200
    assert v2_dup.json()["data"]["id"] == v2_id

    s2_dup = client.post(
        "/api/scans",
        json={
            "patient_id": pid,
            "patient_display_id": reg_patient["patient_id"],
            "visit_id": v2_id,
            "scan_type": "Adult Echo",
        },
    )
    assert s2_dup.status_code == 200
    assert s2_dup.json()["data"]["id"] == scans_after_visit_conv[0]["id"]
    assert len(client.get("/api/scans").json()["data"]) == 1


def test_multiple_genuine_visits_and_different_scan_types_preserved(tmp_path, monkeypatch):
    client = _setup_temp_db(tmp_path, monkeypatch)
    day1 = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%dT09:00")
    day2 = (datetime.now() + timedelta(days=2)).strftime("%Y-%m-%dT11:00")

    p_res = client.post(
        "/api/patients",
        json={
            "first_name": "Rohan",
            "last_name": "Mehta",
            "gender": "Male",
            "age": 35,
            "mobile": "+91 9876543210",
            "registration_status": "pending",
        },
    )
    assert p_res.status_code == 200
    pid = p_res.json()["data"]["id"]

    # Visit 1 with two different scan types
    v1_res = client.post(
        f"/api/patients/{pid}/visits",
        json={
            "visit_date": day1,
            "scan_type": "Adult Echo, Fetal Echo",
            "appointment_type": "Echo Scan",
            "appointment_status": "Scheduled",
        },
    )
    assert v1_res.status_code == 200
    v1_id = v1_res.json()["data"]["id"]

    # Visit 2 for the same patient (separate genuine visit)
    v2_res = client.post(
        f"/api/patients/{pid}/visits",
        json={
            "visit_date": day2,
            "scan_type": "Adult Echo",
            "appointment_type": "Echo Scan",
            "appointment_status": "Scheduled",
        },
    )
    assert v2_res.status_code == 200
    v2_id = v2_res.json()["data"]["id"]
    assert v1_id != v2_id

    scans = client.get("/api/scans").json()["data"]
    assert len(scans) == 3
    v1_types = sorted([s["scan_type"] for s in scans if s["visit_id"] == v1_id])
    v2_types = sorted([s["scan_type"] for s in scans if s["visit_id"] == v2_id])
    assert v1_types == ["Adult Echo", "Fetal Echo"]
    assert v2_types == ["Adult Echo"]

    stats = client.get("/api/dashboard/stats").json()["data"]
    assert stats["total_scans"] == 3
    assert stats["adult_echo"] == 2
    assert stats["fetal_echo"] == 1


def test_all_eight_scan_status_transitions_persist_forwards_and_backwards(tmp_path, monkeypatch):
    client = _setup_temp_db(tmp_path, monkeypatch)
    day1 = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%dT10:00")

    p_res = client.post(
        "/api/patients",
        json={
            "first_name": "Meera",
            "last_name": "Iyer",
            "gender": "Female",
            "age": 40,
            "mobile": "+91 9876543211",
            "registration_status": "pending",
        },
    )
    assert p_res.status_code == 200
    pid = p_res.json()["data"]["id"]

    v_res = client.post(
        f"/api/patients/{pid}/visits",
        json={
            "visit_date": day1,
            "scan_type": "Adult Echo",
            "appointment_type": "Echo Scan",
            "appointment_status": "Scheduled",
        },
    )
    assert v_res.status_code == 200
    scans = client.get("/api/scans").json()["data"]
    assert len(scans) == 1
    scan_id = scans[0]["id"]
    assert scans[0]["status"] == "Scan not started"

    transitions = [
        "Scan In Progress",
        "Scan pending",
        "Scan completed",
        "Report in progress",
        "Report completed",
        "Scan not started",  # backward transition
        "Report finalized",
        "Report dispatch",
    ]
    for target in transitions:
        res = client.patch(
            f"/api/scans/{scan_id}/status",
            json={"status": target, "role": "doctor"},
        )
        assert res.status_code == 200, f"Failed for {target}: {res.text}"
        assert res.json()["data"]["status"] == target
        persisted = client.get(f"/api/scans/{scan_id}").json()["data"]
        assert persisted["status"] == target
