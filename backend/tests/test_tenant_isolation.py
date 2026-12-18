"""Tenant isolation: API level and database (row-level security) level."""
from __future__ import annotations

import uuid

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from conftest import SYNTHETIC_PATIENT, accept, bearer, invite_staff, login

pytestmark = pytest.mark.usefixtures("hospitals")


def _create_patient(client, hospital, **overrides):
    r = client.post("/api/patients", json={**SYNTHETIC_PATIENT, **overrides}, headers=hospital.h())
    assert r.status_code == 200, r.text
    return r.json()["data"]


def test_patient_of_one_hospital_is_invisible_to_another(client, hospitals):
    a, b = hospitals["A"], hospitals["B"]
    patient = _create_patient(client, a, first_name="Isolation")
    pid = patient["id"]

    assert pid not in [p["id"] for p in client.get("/api/patients", headers=b.h()).json()["data"]]
    assert client.get(f"/api/patients/{pid}", headers=b.h()).status_code == 404
    assert client.get(f"/api/patients/{patient['patient_id']}", headers=b.h()).status_code == 404
    assert client.put(f"/api/patients/{pid}", json={"first_name": "Hijack"}, headers=b.h()).status_code == 404
    assert client.get(f"/api/v1/patients/{pid}", headers=b.h()).status_code == 404
    # B's delete is a no-op on A's record
    client.delete(f"/api/patients/{pid}", headers=b.h())
    assert client.get(f"/api/patients/{pid}", headers=a.h()).status_code == 200
    # visits/scans against A's patient from B
    assert client.post(f"/api/patients/{pid}/visits", json={"scan_type": "Adult Echo"}, headers=b.h()).status_code == 404
    assert client.post("/api/scans", json={"patient_id": pid, "scan_type": "Adult Echo"}, headers=b.h()).status_code == 404


def test_tenant_id_in_request_is_ignored(client, hospitals):
    a, b = hospitals["A"], hospitals["B"]
    spoof = {"tenant_id": b.tenant_id}
    patient = _create_patient(client, a, first_name="Spoof", **spoof)
    r = client.get(f"/api/patients/{patient['id']}?tenant_id={b.tenant_id}",
                   headers=a.h(**{"X-Tenant-Id": b.tenant_id}))
    assert r.status_code == 200
    assert client.get(f"/api/patients/{patient['id']}", headers=b.h(**{"X-Tenant-Id": a.tenant_id})).status_code == 404


def test_unauthenticated_and_platform_callers_get_no_clinical_data(client, hospitals, platform_admin):
    assert client.get("/api/patients").status_code == 401
    assert client.get("/api/patients", headers=bearer("not-a-token")).status_code == 401
    r = client.get("/api/patients", headers=bearer(platform_admin))
    assert r.status_code in (403, 409), r.text  # platform admins have no hospital workspace
    assert client.get("/api/v1/patients", headers=bearer(platform_admin)).status_code in (403, 409)


def test_rls_denies_rows_without_tenant_context(hospitals):
    from app.database.session import DbContext, db_session
    from app.modules.patients.models import Patient

    a = uuid.UUID(hospitals["A"].tenant_id)
    with db_session(DbContext(tenant_id=a)) as db:
        assert db.scalar(select(func.count()).select_from(Patient)) > 0
        role = db.execute(text("SELECT current_user, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user)")).one()
        assert role[0] == "echoai_app" and role[1] is False
    with db_session(DbContext()) as db:
        assert db.scalar(select(func.count()).select_from(Patient)) == 0
    with db_session(DbContext(platform=True)) as db:
        assert db.scalar(select(func.count()).select_from(Patient)) == 0  # platform context is not clinical access


def test_rls_rejects_writes_into_another_tenant(hospitals):
    from app.database.session import DbContext, db_session
    from app.modules.patients.models import Patient

    a, b = uuid.UUID(hospitals["A"].tenant_id), uuid.UUID(hospitals["B"].tenant_id)
    with pytest.raises(DBAPIError):
        with db_session(DbContext(tenant_id=a)) as db:
            db.add(Patient(tenant_id=b, patient_code=f"X-{uuid.uuid4().hex[:6]}", first_name="Cross"))
            db.flush()


def test_composite_foreign_keys_block_cross_tenant_references(client, hospitals):
    from app.database.session import DbContext, db_session
    from app.modules.visits.models import Visit
    from app.core.security import utcnow

    a_patient = _create_patient(client, hospitals["A"], first_name="FK")
    b = uuid.UUID(hospitals["B"].tenant_id)
    with pytest.raises((IntegrityError, DBAPIError)):
        with db_session(DbContext(tenant_id=b)) as db:
            db.add(Visit(tenant_id=b, patient_id=uuid.UUID(a_patient["id"]), visit_code="VX-1", visit_date=utcnow()))
            db.flush()


def test_pooled_connections_do_not_leak_tenant_context(client, hospitals):
    from app.database.session import DbContext, db_session, get_engine

    a = uuid.UUID(hospitals["A"].tenant_id)
    for _ in range(get_engine().pool.size() + 3):
        with db_session(DbContext(tenant_id=a)) as db:
            assert db.execute(text("SELECT current_setting('app.tenant_id', true)")).scalar() == str(a)
        with db_session(DbContext()) as db:
            assert (db.execute(text("SELECT current_setting('app.tenant_id', true)")).scalar() or "") == ""
            assert db.execute(text("SELECT count(*) FROM patients")).scalar() == 0


def test_user_in_two_hospitals_switches_workspace(client, hospitals, platform_admin):
    a, b = hospitals["A"], hospitals["B"]
    email = f"shared.{uuid.uuid4().hex[:6]}@example.com"
    invite_staff(client, a, email, "doctor")
    # second hospital: existing account must prove its password when accepting
    r = client.post("/api/v1/users/invitations", headers=b.h(),
                    json={"email": email, "role_codes": ["receptionist"], "all_branches": True})
    assert r.status_code == 201, r.text
    accept(client, email)

    body = login(client, email)
    assert len(body["workspaces"]) == 2
    if body["workspace"] is None:
        r = client.post("/api/v1/auth/switch-workspace", json={"tenant_id": a.tenant_id}, headers=bearer(body["access_token"]))
        assert r.status_code == 200, r.text
        body = r.json()["data"]
    token_first = body["access_token"]
    first_tid = body["workspace"]["tenant_id"]
    other = b if first_tid == a.tenant_id else a

    marker = _create_patient(client, other, first_name="OnlyInOther")
    assert client.get(f"/api/patients/{marker['id']}", headers=bearer(token_first)).status_code == 404

    r = client.post("/api/v1/auth/switch-workspace", json={"tenant_id": other.tenant_id}, headers=bearer(token_first))
    assert r.status_code == 200, r.text
    token_second = r.json()["data"]["access_token"]
    assert client.get(f"/api/patients/{marker['id']}", headers=bearer(token_second)).status_code == 200

    stranger = str(uuid.uuid4())
    assert client.post("/api/v1/auth/switch-workspace", json={"tenant_id": stranger},
                       headers=bearer(token_second)).status_code in (403, 404)


def test_usage_counters_follow_inserts(client, hospitals):
    from app.database.session import DbContext, db_session
    from app.modules.subscriptions.entitlements import usage

    a = uuid.UUID(hospitals["A"].tenant_id)
    with db_session(DbContext(tenant_id=a)) as db:
        before = usage(db, a, "patients")
    _create_patient(client, hospitals["A"], first_name="Counter")
    with db_session(DbContext(tenant_id=a)) as db:
        assert usage(db, a, "patients") == before + 1
