"""Login, lockout, refresh-token rotation and reuse detection, logout."""
from __future__ import annotations

import uuid

from conftest import PASSWORD, bearer, invite_staff, login

CSRF = {"X-CSRF-Protection": "1"}


def _staff(client, hospitals, role="receptionist"):
    email = f"{role}.{uuid.uuid4().hex[:6]}@example.com"
    invite_staff(client, hospitals["A"], email, role)
    client.cookies.clear()
    return email


def test_login_returns_workspace_and_httponly_refresh_cookie(client, hospitals):
    email = _staff(client, hospitals)
    r = client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200
    body = r.json()["data"]
    assert body["access_token"] and body["workspace"]["tenant_id"] == hospitals["A"].tenant_id
    assert "refresh_token" not in body
    cookie = r.headers.get("set-cookie", "")
    assert "echoai_refresh=" in cookie and "HttpOnly" in cookie and "Path=/api/v1/auth" in cookie
    me = client.get("/api/v1/auth/me", headers=bearer(body["access_token"]))
    assert me.status_code == 200
    assert "password_hash" not in me.text


def test_wrong_password_and_lockout(client, hospitals):
    email = _staff(client, hospitals)
    for _ in range(5):
        r = client.post("/api/v1/auth/login", json={"email": email, "password": "wrong-password-1"})
        assert r.status_code in (401, 423)
    r = client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code in (401, 423, 429), r.text  # locked even with the right password


def test_unknown_account_gets_the_same_answer(client, hospitals):
    r = client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": "whatever-123"})
    assert r.status_code == 401
    assert "not found" not in r.text.lower()


def test_refresh_rotation_and_reuse_detection(client, hospitals):
    email = _staff(client, hospitals)
    login(client, email)
    first_cookie = client.cookies.get("echoai_refresh")
    assert first_cookie

    assert client.post("/api/v1/auth/refresh").status_code == 403  # CSRF header required
    r = client.post("/api/v1/auth/refresh", headers=CSRF)
    assert r.status_code == 200, r.text
    second_cookie = client.cookies.get("echoai_refresh")
    new_access = r.json()["data"]["access_token"]
    assert second_cookie and second_cookie != first_cookie

    # Replaying the old refresh token revokes the whole session
    client.cookies.clear()
    client.cookies.set("echoai_refresh", first_cookie, path="/api/v1/auth")
    assert client.post("/api/v1/auth/refresh", headers=CSRF).status_code == 401
    client.cookies.clear()
    client.cookies.set("echoai_refresh", second_cookie, path="/api/v1/auth")
    assert client.post("/api/v1/auth/refresh", headers=CSRF).status_code == 401
    assert client.get("/api/v1/auth/me", headers=bearer(new_access)).status_code == 401


def test_refresh_rejects_foreign_origin(client, hospitals):
    email = _staff(client, hospitals)
    login(client, email)
    r = client.post("/api/v1/auth/refresh", headers={**CSRF, "Origin": "https://evil.example"})
    assert r.status_code == 403


def test_logout_revokes_access_token(client, hospitals):
    email = _staff(client, hospitals)
    token = login(client, email)["access_token"]
    assert client.get("/api/patients", headers=bearer(token)).status_code == 200
    assert client.post("/api/v1/auth/logout", headers={**CSRF, **bearer(token)}).status_code == 200
    assert client.get("/api/patients", headers=bearer(token)).status_code == 401


def test_tampered_token_is_rejected(client, hospitals):
    token = hospitals["A"].token
    head, payload, sig = token.split(".")
    forged = f"{head}.{payload}.{sig[:-2]}{'A' if sig[-2] != 'A' else 'B'}{sig[-1]}"
    assert client.get("/api/patients", headers=bearer(forged)).status_code == 401


def test_legacy_login_is_closed_in_multi_tenant_mode(client):
    r = client.post("/api/auth/login", json={"email": "frontdesk", "password": "x"})
    assert r.status_code == 410
    assert client.get("/api/auth/role-accounts").status_code == 410


def test_admin_password_reset_from_shell_lifts_lockout(client, app):
    """Re-running the Super Admin bootstrap (documented as a password reset) also clears a lockout."""
    from app.modules.platform.bootstrap import create_platform_admin

    email = "locked.platform@example.com"
    create_platform_admin(email, PASSWORD, "Locked Platform Admin")
    for _ in range(5):
        client.post("/api/v1/auth/login", json={"email": email, "password": "Wrong#Pass2026x"})
    r = client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 423, r.text

    create_platform_admin(email, "Reset#Pass2026", "Locked Platform Admin")
    r = client.post("/api/v1/auth/login", json={"email": email, "password": "Reset#Pass2026"})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["user"]["platform_role"] == "super_admin"


def test_refresh_accepts_same_origin_page(client, hospitals):
    """A page served by the API itself (e.g. the built frontend on :8002) may refresh; other sites may not."""
    email = _staff(client, hospitals)
    login(client, email)
    host = "echo-api.internal:8002"
    r = client.post("/api/v1/auth/refresh", headers={**CSRF, "Host": host, "Origin": f"http://{host}"})
    assert r.status_code == 200, r.text
    r = client.post("/api/v1/auth/refresh", headers={**CSRF, "Host": host, "Origin": "http://evil.example:8002"})
    assert r.status_code == 403
    r = client.post("/api/v1/auth/refresh", headers={**CSRF, "Host": host, "Origin": "null"})
    assert r.status_code == 403
