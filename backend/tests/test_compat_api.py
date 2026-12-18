"""Legacy /api/* endpoints keep their JSON shape while reading PostgreSQL."""
from __future__ import annotations

import base64
import uuid

from conftest import SYNTHETIC_PATIENT, bearer, invite_staff

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")

LEGACY_PATIENT_KEYS = {
    "id", "patient_id", "salutation", "first_name", "last_name", "middle_name", "gender", "age", "age_unit", "dob",
    "mobile", "phone1", "phone2", "email", "address", "street", "area", "area_po", "taluk", "city", "district_city",
    "state", "pincode", "zip_code", "country", "aadhar_number", "aadhaar_no", "abha_number", "blood_group",
    "marital_status", "occupation", "religion", "nationality", "emergency_contact_name", "emergency_contact_phone",
    "emergency_contact_relation", "fax", "family_doctor", "referred_by", "registration_date", "created_at",
    "updated_at", "visit_count", "ethnic_origin", "referred_by_doctor_id",
}
LEGACY_SCAN_KEYS = {
    "id", "patient_id", "scan_type", "scan_date", "findings", "conclusion", "status", "created_at", "updated_at",
    "patient_display_id", "visit_id", "abnormal", "ambiguity", "growthAbnormality", "normal", "normalVariant",
    "indication", "diagnosis", "referralDoctor", "primaryConsultant", "signedByLeft", "signedByRight", "typedBy",
    "reviewedBy", "icdCode",
}


def test_health_and_fail_closed_routes(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "online" and r.json()["multi_tenant"] is True
    assert client.get("/api/some-old-endpoint").status_code == 501
    assert client.get("/uploads/anything.png").status_code == 404
    assert client.get("/api/resources/patients", headers={}).status_code in (401, 501)


def test_patient_crud_keeps_legacy_shape(client, hospitals):
    a = hospitals["A"]
    r = client.post("/api/patients", json=SYNTHETIC_PATIENT, headers=a.h())
    assert r.status_code == 200, r.text
    p = r.json()["data"]
    assert LEGACY_PATIENT_KEYS <= set(p)
    assert p["street"] == p["address"] == "1 Synthetic Street" and p["city"] == p["district_city"] == "Chennai"
    assert p["aadhaar_no"] == "123412341234"  # admin holds patients.view_sensitive
    assert p["dob"] == "1992-04-10" and p["age"] == 34

    listed = client.get("/api/patients", headers=a.h()).json()["data"]
    assert p["id"] in [x["id"] for x in listed]
    r = client.put(f"/api/patients/{p['id']}", json={**SYNTHETIC_PATIENT, "mobile": "9000000002",
                                                     "aadhaar_no": "XXXX-XXXX-1234"}, headers=a.h())
    assert r.status_code == 200 and r.json()["data"]["mobile"] == "9000000002"
    assert r.json()["data"]["aadhaar_no"] == "123412341234"  # masked echo does not overwrite

    assert client.delete(f"/api/patients/{p['id']}", headers=a.h()).json()["success"] is True
    assert client.get(f"/api/patients/{p['id']}", headers=a.h()).status_code == 404


def test_patient_numbering_auto_and_manual(client, hospitals):
    a = hospitals["A"]
    preview = client.get("/api/settings/next-patient-id", headers=a.h()).json()["data"]
    again = client.get("/api/settings/next-patient-id", headers=a.h()).json()["data"]
    assert preview["patient_id"] == again["patient_id"]  # previewing does not consume a number
    created = client.post("/api/patients", json=SYNTHETIC_PATIENT, headers=a.h()).json()["data"]
    assert created["patient_id"] == preview["patient_id"]

    manual = {**SYNTHETIC_PATIENT, "auto_generate_id": False, "patient_id": f"MAN{uuid.uuid4().hex[:5]}"}
    assert client.post("/api/patients", json=manual, headers=a.h()).json()["data"]["patient_id"] == manual["patient_id"]
    assert client.put("/api/settings", json={"id_mode": "Manual ID"}, headers=a.h()).status_code == 200
    r = client.post("/api/patients", json=manual, headers=a.h())
    assert r.status_code == 400 and r.json()["detail"] == "Patient ID already exists"
    client.put("/api/settings", json={"id_mode": "Auto ID"}, headers=a.h())


def test_same_patient_code_can_exist_in_two_hospitals(client, hospitals):
    code = f"SAME{uuid.uuid4().hex[:4]}"
    body = {**SYNTHETIC_PATIENT, "auto_generate_id": False, "patient_id": code}
    for key in ("A", "B"):
        r = client.post("/api/patients", json=body, headers=hospitals[key].h())
        assert r.status_code == 200 and r.json()["data"]["patient_id"] == code


def test_visit_scan_report_flow_and_notifications(client, hospitals):
    a = hospitals["A"]
    doctor = invite_staff(client, a, f"doc.{uuid.uuid4().hex[:6]}@example.com", "doctor")
    front = invite_staff(client, a, f"fd.{uuid.uuid4().hex[:6]}@example.com", "receptionist")
    pid = client.post("/api/patients", json=SYNTHETIC_PATIENT, headers=bearer(front)).json()["data"]["id"]

    r = client.post(f"/api/patients/{pid}/visits", json={"visit_date": "2030-01-05T10:30", "visit_type": "Fetal Echo"},
                    headers=bearer(front))
    assert r.status_code == 200, r.text
    visit = r.json()["data"]
    assert visit["visit_date"].startswith("2030-01-05T10:30") and visit["scan_type"] == "Fetal Echo"
    assert visit["report_template"] == "Standard Echo Report"
    r = client.put(f"/api/patients/{pid}/visits/{visit['id']}", json={**visit, "visit_date": "2030-01-06T11:00"},
                   headers=bearer(front))
    assert r.status_code == 200 and r.json()["data"]["visit_date"].startswith("2030-01-06T11:00")
    notes = client.get("/api/notifications", headers=bearer(front)).json()
    assert notes["role"] == "front_desk"
    titles = {n["title"] for n in notes["data"]}
    assert {"New Appointment Booked", "Patient Appointment Rescheduled"} <= titles

    report_payload = {"lvef": "60"}
    r = client.post("/api/scans", headers=bearer(doctor), json={
        "patient_id": pid, "visit_id": visit["id"], "scan_type": "Adult Echo", "status": "draft",
        "adult_echo_report": report_payload})
    assert r.status_code == 200, r.text
    scan = r.json()["data"]
    assert LEGACY_SCAN_KEYS <= set(scan)
    assert scan["adult_echo_report"] == report_payload and scan["visit_id"] == visit["id"] and scan["normal"] == 1
    r = client.put(f"/api/scans/{scan['id']}", json={**scan, "status": "Completed"}, headers=bearer(doctor))
    assert r.status_code == 200 and r.json()["data"]["status"] == "Completed"
    assert any(n["title"] == "Report Signed Successfully"
               for n in client.get("/api/notifications", headers=bearer(doctor)).json()["data"])

    # The legacy UI sometimes sends the literal 'patient_id'; the scan identifies the patient.
    r = client.post("/api/clinical-reports", headers=bearer(doctor), json={
        "patient_id": "patient_id", "scan_id": scan["id"], "scan_type": "Adult Echo", "report_title": "Echo",
        "findings": "Synthetic findings", "conclusion": "Synthetic", "status": "Completed"})
    assert r.status_code == 200, r.text
    rep = r.json()["data"]
    assert rep["patient_id"] == pid and rep["status"] == "Completed"
    listed = client.get(f"/api/clinical-reports?patient_id={pid}", headers=bearer(doctor)).json()["data"]
    assert [x["id"] for x in listed] == [rep["id"]]
    # front desk cannot mark a report completed
    r = client.put(f"/api/clinical-reports/{rep['id']}", json={"status": "Completed"}, headers=bearer(front))
    assert r.status_code == 403


def test_media_upload_signed_urls(client, hospitals):
    a, b = hospitals["A"], hospitals["B"]
    pid = client.post("/api/patients", json=SYNTHETIC_PATIENT, headers=a.h()).json()["data"]["id"]
    r = client.post("/api/media-upload", headers=a.h(), data={"patient_id": pid, "caption": "4 chamber"},
                    files={"file": ("view.png", PNG, "image/png")})
    assert r.status_code == 200, r.text
    media = r.json()["data"]
    assert media["url"].startswith(f"/api/media-files/{media['id']}?")
    served = client.get(media["url"])
    assert served.status_code == 200 and served.content == PNG
    tampered = media["url"].replace("s=", "s=0")
    assert client.get(tampered).status_code == 403
    assert client.get(f"/api/media-files/{media['id']}").status_code == 403

    bad = client.post("/api/media-upload", headers=a.h(), data={"patient_id": pid},
                      files={"file": ("fake.png", b"not an image", "image/png")})
    assert bad.status_code == 400
    assert client.get(f"/api/report-images?patient_id={pid}", headers=b.h()).json()["data"] == []
    images = client.get(f"/api/report-images?patient_id={pid}", headers=a.h()).json()["data"]
    assert [m["id"] for m in images] == [media["id"]]
    assert client.delete(f"/api/report-images/{media['id']}", headers=a.h()).status_code == 200
    assert client.get(media["url"]).status_code == 404


def test_settings_templates_and_zscores(client, hospitals):
    a = hospitals["A"]
    s = client.get("/api/settings", headers=a.h()).json()["data"]
    assert {"prefix", "next_number", "pad_length", "id_mode", "imageConfig"} <= set(s)
    r = client.put("/api/settings", json={"centre_name": "Shanthi Echo Centre", "imageConfig": {"rows": 2}}, headers=a.h())
    assert r.status_code == 200 and r.json()["data"]["imageConfig"] == {"rows": 2}

    r = client.post("/api/disclaimer-templates", json={"name": "Std", "content": "Synthetic"}, headers=a.h())
    assert r.status_code == 200
    dup = client.post("/api/disclaimer-templates", json={"name": "std ", "content": "x"}, headers=a.h())
    assert dup.status_code == 400
    assert client.get("/api/disclaimer-templates", headers=hospitals["B"].h()).json()["data"] == []

    refs = client.get("/api/settings/zscore-references", headers=a.h()).json()["data"]
    assert len(refs) == 18 and all(r["mean"] is None for r in refs)  # no invented reference values
    key = refs[0]["parameter_key"]
    bad = client.put("/api/settings/zscore-references", json={"references": [{"parameter_key": key, "mean": 1}]},
                     headers=a.h())
    assert bad.status_code == 400
    bad = client.put("/api/settings/zscore-references",
                     json={"references": [{"parameter_key": key, "mean": 1, "standard_deviation": 0}]}, headers=a.h())
    assert bad.status_code == 400
    ok = client.put("/api/settings/zscore-references",
                    json={"references": [{"parameter_key": key, "mean": 1.5, "standard_deviation": 0.4}]}, headers=a.h())
    assert ok.status_code == 200
    assert next(r for r in ok.json()["data"] if r["parameter_key"] == key)["mean"] == 1.5


def test_staff_management_through_legacy_settings_page(client, hospitals):
    a = hospitals["A"]
    r = client.post("/api/resources/users", headers=a.h(), json={
        "first_name": "Synthetic", "last_name": "Tech", "email": f"tech.{uuid.uuid4().hex[:6]}@example.com",
        "user_type": "Clinician", "password": "ignored-plaintext"})
    assert r.status_code == 200 and r.json()["data"]["status"] == "invited"
    users = client.get("/api/resources/users", headers=a.h()).json()["data"]
    assert users and all(u["password"] == "" for u in users)
    assert client.post("/api/resources/saved-queries", json={"name": "Q", "query": {"a": 1}}, headers=a.h()).status_code == 200
    assert client.get("/api/resources/saved-queries", headers=hospitals["B"].h()).json()["data"] == []


def test_legacy_api_can_be_blocked(database_url):
    """LEGACY_API_MODE=blocked: legacy paths answer 410, /api/v1 and the frontend pass through."""
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.compat.router import LegacyApiRouter

    inner = FastAPI()

    @inner.get("/api/v1/ping")
    def ping():
        return {"ok": True}

    @inner.get("/")
    def index():
        return {"page": "frontend"}

    async def compat_must_not_run(scope, receive, send):  # pragma: no cover - would fail the test
        raise AssertionError("compat app reached while blocked")

    c = TestClient(LegacyApiRouter(inner, compat_must_not_run, blocked=True))
    r = c.get("/api/patients")
    assert r.status_code == 410 and r.json()["error"]["code"] == "legacy_api_disabled"
    assert c.get("/api/v1/ping").json() == {"ok": True}
    assert c.get("/").json() == {"page": "frontend"}
    assert c.get("/uploads/x.png").status_code == 404
