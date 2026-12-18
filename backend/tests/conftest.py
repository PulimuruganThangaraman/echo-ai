"""Test fixtures: a throwaway PostgreSQL database, migrated with Alembic, and two synthetic hospitals.

PostgreSQL comes from ``TEST_DATABASE_ADMIN_URL`` (a superuser URL, e.g. in CI)
or, by default, from the ``pgserver`` package (no local install needed). Every
test session creates a fresh database and drops it afterwards. All patient data
used here is synthetic.
"""
from __future__ import annotations

import os
import re
import shutil
import sys
import tempfile
import uuid
from dataclasses import dataclass
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

PASSWORD = "Synthetic#Pass2026"
ORIGIN = "http://localhost:3000"


def _admin_url() -> str:
    url = os.environ.get("TEST_DATABASE_ADMIN_URL")
    if url:
        return url
    sys.path.insert(0, str(BACKEND / "scripts"))
    from dev_postgres import prepare_driver_env, start_server  # type: ignore

    prepare_driver_env()
    data_dir = Path(os.environ.get("TEST_PG_DATA_DIR", BACKEND / ".pgdata"))
    return start_server(data_dir).get_uri()


@pytest.fixture(scope="session")
def database_url():
    if os.name == "nt":
        sys.path.insert(0, str(BACKEND / "scripts"))
        from dev_postgres import prepare_driver_env  # type: ignore
        prepare_driver_env()
    import psycopg

    admin = _admin_url()
    name = f"echoai_test_{uuid.uuid4().hex[:8]}"
    with psycopg.connect(admin, autocommit=True) as conn:
        conn.execute(f'CREATE DATABASE "{name}"')
    url = admin.rsplit("/", 1)[0] + f"/{name}"
    storage_root = tempfile.mkdtemp(prefix="echoai-test-storage-")
    os.environ.update({
        "DATABASE_URL": url, "MIGRATION_DATABASE_URL": url, "DB_APP_ROLE": "echoai_app", "ENVIRONMENT": "test",
        "FRONTEND_URL": ORIGIN, "ALLOWED_ORIGINS": f"{ORIGIN},http://testserver", "STORAGE_LOCAL_ROOT": storage_root,
        "RATE_LIMIT_LOGIN_PER_MINUTE": "1000", "RATE_LIMIT_DEFAULT_PER_MINUTE": "100000",
    })
    os.environ.pop("SMTP_HOST", None)
    from app.core.config import reset_settings_cache
    reset_settings_cache()

    from alembic import command
    from alembic.config import Config

    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "alembic"))
    cfg.attributes["database_url"] = url
    command.upgrade(cfg, "head")
    yield url

    from app.database.session import dispose_engine
    dispose_engine()
    with psycopg.connect(admin, autocommit=True) as conn:
        conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
    shutil.rmtree(storage_root, ignore_errors=True)


@pytest.fixture(scope="session")
def app(database_url):
    from app.main import create_app
    return create_app()


@pytest.fixture()
def client(app):
    from fastapi.testclient import TestClient
    from app.middleware.request_context import reset_rate_limits

    reset_rate_limits()
    with TestClient(app, base_url="http://testserver", headers={"Origin": ORIGIN}) as c:
        yield c


def bearer(token: str, **extra) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", **extra}


def login(client, email: str, password: str = PASSWORD) -> dict:
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["data"]


def outbox_token(email: str, path: str = "accept-invitation") -> str:
    from app.services.email import OUTBOX
    for msg in reversed(OUTBOX):
        if msg.to.lower() == email.lower():
            m = re.search(rf"{path}\?token=([A-Za-z0-9._\-]+)", msg.body)
            if m:
                return m.group(1)
    raise AssertionError(f"no {path} email for {email}")


@dataclass
class Hospital:
    name: str
    tenant_id: str
    admin_email: str
    token: str

    def h(self, **extra) -> dict[str, str]:
        return bearer(self.token, **extra)


@pytest.fixture(scope="session")
def platform_admin(app):
    from fastapi.testclient import TestClient
    from app.modules.platform.bootstrap import create_platform_admin

    email = "platform.admin@example.com"
    create_platform_admin(email, PASSWORD, "Platform Admin")
    with TestClient(app, headers={"Origin": ORIGIN}) as c:
        return login(c, email)["access_token"]


def onboard(c, platform_token: str, name: str, admin_email: str, **extra) -> dict:
    body = {"name": name, "admin_name": f"{name} Admin", "admin_email": admin_email, "city": "Chennai",
            "state": "Tamil Nadu", "plan_code": "professional", **extra}
    r = c.post("/api/v1/platform/tenants", json=body, headers=bearer(platform_token))
    assert r.status_code == 201, r.text
    return r.json()["data"]


def accept(c, email: str, full_name: str = "Synthetic Staff") -> dict:
    r = c.post("/api/v1/auth/invitations/accept", json={"token": outbox_token(email), "password": PASSWORD,
                                                        "full_name": full_name})
    assert r.status_code == 200, r.text
    return r.json()["data"]


@pytest.fixture(scope="session")
def hospitals(app, platform_admin) -> dict[str, Hospital]:
    """Tenant A: Shanthi Echo Centre. Tenant B: Chennai Heart Centre (synthetic)."""
    from fastapi.testclient import TestClient

    out = {}
    with TestClient(app, headers={"Origin": ORIGIN}) as c:
        for key, name, email in (("A", "Shanthi Echo Centre", "admin.a@shanthi.example.com"),
                                 ("B", "Chennai Heart Centre", "admin.b@chennaiheart.example.com")):
            data = onboard(c, platform_admin, name, email, onboarding_key=f"test-{key}")
            body = accept(c, email, f"{name} Admin")
            assert body["workspace"]["tenant_id"] == data["tenant_id"]
            out[key] = Hospital(name, data["tenant_id"], email, body["access_token"])
    return out


def invite_staff(c, hospital: Hospital, email: str, role: str) -> str:
    """Invite a staff member into ``hospital`` with one role and return their access token."""
    r = c.post("/api/v1/users/invitations", headers=hospital.h(),
               json={"email": email, "full_name": role.title(), "role_codes": [role], "all_branches": True})
    assert r.status_code == 201, r.text
    return accept(c, email, role.title())["access_token"]


SYNTHETIC_PATIENT = {
    "salutation": "Mrs.", "first_name": "Test", "last_name": "Patient", "gender": "F", "age": "34", "dob": "1992-04-10",
    "mobile": "9000000001", "street": "1 Synthetic Street", "district_city": "Chennai", "state": "Tamil Nadu",
    "zip_code": "600001", "aadhaar_no": "123412341234", "auto_generate_id": True,
}
