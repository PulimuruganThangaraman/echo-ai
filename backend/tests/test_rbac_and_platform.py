"""Role permissions, privilege escalation, platform administration and read-only mode."""
from __future__ import annotations

import uuid

from conftest import SYNTHETIC_PATIENT, accept, bearer, invite_staff, login, onboard


def _email(prefix: str) -> str:
    return f"{prefix}.{uuid.uuid4().hex[:6]}@example.com"


def test_receptionist_cannot_do_clinical_work(client, hospitals):
    a = hospitals["A"]
    token = invite_staff(client, a, _email("reception"), "receptionist")
    r = client.post("/api/patients", json=SYNTHETIC_PATIENT, headers=bearer(token))
    assert r.status_code == 200, r.text
    pid = r.json()["data"]["id"]
    assert r.json()["data"]["aadhaar_no"].startswith("XXXX")  # no patients.view_sensitive
    assert client.post("/api/scans", json={"patient_id": pid}, headers=bearer(token)).status_code == 403
    assert client.patch(f"/api/patients/{pid}/first-name", json={"first_name": "New"},
                        headers=bearer(token)).status_code == 403
    assert client.put("/api/settings", json={"centre_name": "x"}, headers=bearer(token)).status_code == 403
    assert client.delete(f"/api/patients/{pid}", headers=bearer(token)).status_code == 403
    # spoofing the legacy role header changes nothing
    assert client.post("/api/scans", json={"patient_id": pid},
                       headers=bearer(token, **{"X-User-Role": "Doctor"})).status_code == 403


def test_doctor_can_record_scans_and_edit_first_name(client, hospitals):
    a = hospitals["A"]
    token = invite_staff(client, a, _email("doctor"), "doctor")
    pid = client.post("/api/patients", json=SYNTHETIC_PATIENT, headers=a.h()).json()["data"]["id"]
    r = client.post("/api/scans", json={"patient_id": pid, "scan_type": "Adult Echo"}, headers=bearer(token))
    assert r.status_code == 200, r.text
    r = client.patch(f"/api/patients/{pid}/first-name", json={"first_name": "Renamed"}, headers=bearer(token))
    assert r.status_code == 200 and r.json()["data"]["first_name"] == "Renamed"
    logs = client.get(f"/api/patients/{pid}/audit-logs", headers=bearer(token)).json()["data"]
    assert logs and logs[0]["old_value"] == "Test" and logs[0]["new_value"] == "Renamed"


def test_branch_admin_cannot_grant_more_than_they_hold(client, hospitals):
    a = hospitals["A"]
    token = invite_staff(client, a, _email("branchadmin"), "branch_admin")
    r = client.post("/api/v1/users/invitations", headers=bearer(token),
                    json={"email": _email("escalate"), "role_codes": ["hospital_admin"], "all_branches": True})
    assert r.status_code == 403, r.text
    r = client.post("/api/v1/roles", headers=bearer(token),
                    json={"code": "super_role", "name": "Super", "permissions": ["roles.manage"]})
    assert r.status_code == 403


def test_admin_cannot_remove_own_access(client, hospitals):
    a = hospitals["A"]
    me = client.get("/api/v1/auth/me", headers=a.h()).json()["data"]
    membership_id = (me.get("workspace") or {}).get("membership_id")
    assert membership_id, me
    r = client.patch(f"/api/v1/users/{membership_id}", json={"status": "inactive"}, headers=a.h())
    assert r.status_code == 403


def test_hospital_users_cannot_use_platform_api(client, hospitals):
    assert client.get("/api/v1/platform/tenants", headers=hospitals["A"].h()).status_code == 403
    assert client.get("/api/v1/platform/dashboard", headers=hospitals["A"].h()).status_code == 403


def test_onboarding_is_idempotent_and_codes_are_assigned(client, platform_admin):
    key = f"idem-{uuid.uuid4().hex[:6]}"
    email = _email("idem.admin")
    first = onboard(client, platform_admin, "Idempotent Echo Clinic", email, onboarding_key=key)
    second = onboard(client, platform_admin, "Idempotent Echo Clinic", email, onboarding_key=key)
    assert first["tenant_id"] == second["tenant_id"]
    assert first["tenant_code"].startswith("TEN-")
    tenants = client.get("/api/v1/platform/tenants", headers=bearer(platform_admin)).json()["data"]
    items = tenants["items"] if isinstance(tenants, dict) else tenants
    assert sum(1 for t in items if t["id"] == first["tenant_id"]) == 1


def test_platform_view_has_no_patient_records(client, hospitals, platform_admin):
    detail = client.get(f"/api/v1/platform/tenants/{hospitals['A'].tenant_id}", headers=bearer(platform_admin))
    assert detail.status_code == 200
    assert "Synthetic Street" not in detail.text and "9000000001" not in detail.text
    dash = client.get("/api/v1/platform/dashboard", headers=bearer(platform_admin))
    assert dash.status_code == 200 and "Synthetic Street" not in dash.text


def test_support_admin_sees_no_revenue(client, hospitals):
    from app.modules.platform.bootstrap import create_platform_admin

    email = _email("support")
    create_platform_admin(email, "Support#Pass2026x", "Support Admin", role="support_admin")
    token = login(client, email, "Support#Pass2026x")["access_token"]
    dash = client.get("/api/v1/platform/dashboard", headers=bearer(token))
    assert dash.status_code == 200, dash.text
    assert dash.json()["data"]["revenue"] is None
    assert dash.json()["data"]["hospitals"]["total"] >= 2
    assert client.get("/api/v1/platform/revenue", headers=bearer(token)).status_code == 403


def test_suspended_hospital_is_read_only(client, platform_admin):
    email = _email("suspend.admin")
    data = onboard(client, platform_admin, "Suspended Test Clinic", email)
    token = accept(client, email)["access_token"]
    pid = client.post("/api/patients", json=SYNTHETIC_PATIENT, headers=bearer(token)).json()["data"]["id"]

    r = client.post(f"/api/v1/platform/tenants/{data['tenant_id']}/suspend", json={"reason": "Test"},
                    headers=bearer(platform_admin))
    assert r.status_code == 200, r.text
    token = login(client, email)["access_token"]
    assert client.get(f"/api/patients/{pid}", headers=bearer(token)).status_code == 200
    r = client.post("/api/patients", json=SYNTHETIC_PATIENT, headers=bearer(token))
    assert r.status_code == 403 and "read-only" in r.text

    assert client.post(f"/api/v1/platform/tenants/{data['tenant_id']}/activate", json={},
                       headers=bearer(platform_admin)).status_code == 200
    assert client.post("/api/patients", json=SYNTHETIC_PATIENT, headers=bearer(token)).status_code == 200


def test_archived_hospital_cannot_sign_in(client, platform_admin):
    email = _email("archive.admin")
    data = onboard(client, platform_admin, "Archived Test Clinic", email)
    token = accept(client, email)["access_token"]
    assert client.post(f"/api/v1/platform/tenants/{data['tenant_id']}/archive", json={"reason": "Test"},
                       headers=bearer(platform_admin)).status_code == 200
    assert client.get("/api/patients", headers=bearer(token)).status_code in (401, 403)
