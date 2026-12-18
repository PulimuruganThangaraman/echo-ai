"""The production database-role layout recommended in MULTI_TENANT_IMPLEMENTATION.md.

The app may connect with a dedicated LOGIN role that is only a member of
``echoai_app`` (not the table owner, no BYPASSRLS). These checks run against the
real migrated schema with two synthetic hospitals.
"""
from __future__ import annotations

import uuid

import pytest

from conftest import SYNTHETIC_PATIENT

# psycopg is imported inside the tests: on Windows the driver needs the
# environment conftest prepares before the first import.


@pytest.fixture()
def login_role(database_url, hospitals, client):
    import psycopg

    # One synthetic patient in each hospital, created through the API.
    for h in hospitals.values():
        r = client.post("/api/patients", json=SYNTHETIC_PATIENT, headers=h.h())
        assert r.status_code in (200, 201), r.text

    role = f"echoai_login_{uuid.uuid4().hex[:6]}"
    password = uuid.uuid4().hex
    with psycopg.connect(database_url, autocommit=True) as admin:
        admin.execute(f'CREATE ROLE "{role}" LOGIN PASSWORD \'{password}\' NOSUPERUSER NOBYPASSRLS IN ROLE echoai_app')
    info = psycopg.conninfo.conninfo_to_dict(database_url)
    info.update(user=role, password=password)
    yield psycopg.conninfo.make_conninfo(**info)
    with psycopg.connect(database_url, autocommit=True) as admin:
        admin.execute(f'DROP OWNED BY "{role}"')
        admin.execute(f'DROP ROLE IF EXISTS "{role}"')


def _count(conn, table: str) -> int:
    return conn.execute(f"SELECT count(*) FROM {table}").fetchone()[0]


def test_login_role_is_confined_by_rls(login_role, hospitals):
    import psycopg

    a, b = hospitals["A"].tenant_id, hospitals["B"].tenant_id
    with psycopg.connect(login_role) as conn:
        super_, bypass = conn.execute(
            "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user").fetchone()
        assert (super_, bypass) == (False, False)

        conn.execute('SET ROLE "echoai_app"')  # what the app's connect hook does
        # No tenant context: deny by default.
        assert _count(conn, "patients") == 0

        conn.execute("SELECT set_config('app.tenant_id', %s, true)", (a,))
        rows = conn.execute("SELECT DISTINCT tenant_id::text FROM patients").fetchall()
        assert rows == [(a,)]
        conn.rollback()

        conn.execute("SELECT set_config('app.tenant_id', %s, true)", (b,))
        assert conn.execute("SELECT DISTINCT tenant_id::text FROM patients").fetchall() == [(b,)]
        conn.rollback()

        # Even after RESET ROLE the session is still a non-owner without BYPASSRLS.
        conn.execute("RESET ROLE")
        assert _count(conn, "patients") == 0
        conn.rollback()

        # Not the owner: cannot switch RLS off or rewrite policies.
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("ALTER TABLE patients DISABLE ROW LEVEL SECURITY")
        conn.rollback()
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("DROP POLICY IF EXISTS tenant_isolation ON patients")
        conn.rollback()


def test_login_role_cannot_rewrite_audit_history(login_role, hospitals):
    import psycopg

    with psycopg.connect(login_role) as conn:
        conn.execute('SET ROLE "echoai_app"')
        conn.execute("SELECT set_config('app.tenant_id', %s, true)", (hospitals["A"].tenant_id,))
        assert _count(conn, "audit_logs") > 0
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("DELETE FROM audit_logs")
        conn.rollback()
