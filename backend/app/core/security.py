"""Password hashing, tokens, TOTP and field-level encryption."""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
import struct
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import get_settings

# Argon2id with OWASP-recommended parameters (m=19 MiB, t=2, p=1).
_hasher = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)

# A fixed hash used to keep login timing similar when the user does not exist.
_DUMMY_HASH = _hasher.hash("not-a-real-password-" + secrets.token_hex(8))

MIN_PASSWORD_LENGTH = 10


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# --------------------------------------------------------------------------
# Passwords
# --------------------------------------------------------------------------
def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        # Spend the same work as a real check so response time does not reveal unknown accounts.
        try:
            _hasher.verify(_DUMMY_HASH, password)
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            pass
        return False
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    try:
        return _hasher.check_needs_rehash(password_hash)
    except InvalidHashError:
        return True


def validate_password_strength(password: str) -> list[str]:
    problems = []
    if len(password or "") < MIN_PASSWORD_LENGTH:
        problems.append(f"Password must be at least {MIN_PASSWORD_LENGTH} characters long.")
    classes = sum([
        any(c.islower() for c in password or ""),
        any(c.isupper() for c in password or ""),
        any(c.isdigit() for c in password or ""),
        any(not c.isalnum() for c in password or ""),
    ])
    if classes < 3:
        problems.append("Password must mix at least three of: lowercase, uppercase, digits, symbols.")
    return problems


# --------------------------------------------------------------------------
# Opaque tokens (refresh, invitation, reset, verification, share)
# --------------------------------------------------------------------------
def new_opaque_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(token: str) -> str:
    """Tokens are stored as SHA-256 digests so a database leak does not leak usable tokens."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


# --------------------------------------------------------------------------
# Access tokens (JWT)
# --------------------------------------------------------------------------
class TokenError(Exception):
    pass


def create_access_token(
    *,
    user_id: uuid.UUID,
    session_id: uuid.UUID,
    tenant_id: uuid.UUID | None = None,
    membership_id: uuid.UUID | None = None,
    branch_id: uuid.UUID | None = None,
    platform_role: str | None = None,
    expires_minutes: int | None = None,
) -> tuple[str, datetime]:
    settings = get_settings()
    now = utcnow()
    expires = now + timedelta(minutes=expires_minutes or settings.access_token_expire_minutes)
    claims: dict[str, Any] = {
        "iss": settings.jwt_issuer,
        "sub": str(user_id),
        "sid": str(session_id),
        "typ": "access",
        "iat": int(now.timestamp()),
        "nbf": int(now.timestamp()),
        "exp": int(expires.timestamp()),
        "jti": uuid.uuid4().hex,
    }
    if tenant_id:
        claims["tid"] = str(tenant_id)
    if membership_id:
        claims["mid"] = str(membership_id)
    if branch_id:
        claims["bid"] = str(branch_id)
    if platform_role:
        claims["plat"] = platform_role
    token = jwt.encode(claims, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return token, expires


def decode_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    try:
        claims = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            issuer=settings.jwt_issuer,
            options={"require": ["exp", "iat", "sub", "sid", "typ"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise TokenError("token_expired") from exc
    except jwt.PyJWTError as exc:
        raise TokenError("token_invalid") from exc
    if claims.get("typ") != "access":
        raise TokenError("token_invalid")
    return claims


# --------------------------------------------------------------------------
# TOTP (RFC 6238) for multi-factor authentication
# --------------------------------------------------------------------------
def new_totp_secret() -> str:
    return base64.b32encode(os.urandom(20)).decode("ascii").rstrip("=")


def _totp_at(secret: str, counter: int, digits: int = 6) -> str:
    padded = secret + "=" * (-len(secret) % 8)
    key = base64.b32decode(padded.upper())
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code = (struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF) % (10 ** digits)
    return str(code).zfill(digits)


def totp_now(secret: str, at: float | None = None, step: int = 30) -> str:
    return _totp_at(secret, int((at or time.time()) // step))


def verify_totp(secret: str, code: str, window: int = 1, step: int = 30) -> bool:
    if not secret or not code or not code.strip().isdigit():
        return False
    counter = int(time.time() // step)
    return any(
        hmac.compare_digest(_totp_at(secret, counter + delta), code.strip())
        for delta in range(-window, window + 1)
    )


def totp_provisioning_uri(secret: str, account: str, issuer: str = "Echo AI") -> str:
    from urllib.parse import quote
    return f"otpauth://totp/{quote(issuer)}:{quote(account)}?secret={secret}&issuer={quote(issuer)}&digits=6&period=30"


# --------------------------------------------------------------------------
# Field encryption (AES-256-GCM) for restricted identifiers such as Aadhaar
# --------------------------------------------------------------------------
def _encryption_key() -> bytes:
    raw = base64.b64decode(get_settings().data_encryption_key)
    # Derive a 32-byte key so any sufficiently random input works.
    return hashlib.sha256(raw).digest()


def encrypt_field(plaintext: str | None) -> str | None:
    if plaintext is None or plaintext == "":
        return None
    nonce = os.urandom(12)
    ciphertext = AESGCM(_encryption_key()).encrypt(nonce, plaintext.encode("utf-8"), b"echoai-field-v1")
    return "v1:" + base64.b64encode(nonce + ciphertext).decode("ascii")


def decrypt_field(token: str | None) -> str | None:
    if not token:
        return None
    if not token.startswith("v1:"):
        raise ValueError("Unknown ciphertext version")
    blob = base64.b64decode(token[3:])
    return AESGCM(_encryption_key()).decrypt(blob[:12], blob[12:], b"echoai-field-v1").decode("utf-8")


def blind_index(value: str | None) -> str | None:
    """Keyed hash used to find duplicates without storing the identifier in clear."""
    if not value:
        return None
    normalized = "".join(ch for ch in value if ch.isalnum()).upper()
    return hmac.new(_encryption_key(), normalized.encode("utf-8"), hashlib.sha256).hexdigest()


def mask_identifier(value: str | None, visible: int = 4) -> str:
    if not value:
        return ""
    digits = "".join(ch for ch in value if ch.isalnum())
    if len(digits) <= visible:
        return "X" * len(digits)
    return "XXXX-XXXX-" + digits[-visible:] if len(digits) == 12 else "X" * (len(digits) - visible) + digits[-visible:]
