"""Private object storage for medical files.

Files are never served from a public path. Each read goes through the API,
either with a bearer token or with a short-lived signed URL that binds the
tenant, the file and an expiry time with the server secret.

Only the local backend is implemented. S3/R2 needs credentials and a client
library; selecting it without them fails loudly instead of silently writing to
local disk.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import time
import uuid
from pathlib import Path

from app.core.config import get_settings
from app.core.exceptions import AppError

SIGNED_URL_SECONDS = 4 * 3600


def _root() -> Path:
    settings = get_settings()
    root = settings.storage_local_root or os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "storage")
    path = Path(root).resolve()
    path.mkdir(parents=True, exist_ok=True)
    return path


def _check_backend() -> None:
    backend = get_settings().storage_backend
    if backend != "local":
        raise AppError("Object storage backend '%s' is not configured on this server." % backend,
                       code="storage_not_configured", status_code=503)


def build_key(tenant_id: uuid.UUID, kind: str, ext: str) -> str:
    """Tenant-prefixed, unguessable key. Never derived from the original file name."""
    return f"tenants/{tenant_id}/{kind}/{uuid.uuid4().hex}{ext}"


def _path_for(key: str) -> Path:
    root = _root()
    path = (root / key).resolve()
    if root not in path.parents:
        raise AppError("Invalid storage key.", code="invalid_storage_key", status_code=400)
    return path


def put(key: str, content: bytes) -> str:
    _check_backend()
    path = _path_for(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "wb") as fh:
        fh.write(content)
    return hashlib.sha256(content).hexdigest()


def get_path(key: str) -> Path | None:
    _check_backend()
    path = _path_for(key)
    return path if path.is_file() else None


def _signature(tenant_id: str, file_id: str, expires: int) -> str:
    secret = get_settings().jwt_secret_key.encode()
    msg = f"file:{tenant_id}:{file_id}:{expires}".encode()
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()


def signed_query(tenant_id: uuid.UUID, file_id: uuid.UUID, seconds: int = SIGNED_URL_SECONDS) -> str:
    expires = int(time.time()) + seconds
    return f"t={tenant_id}&e={expires}&s={_signature(str(tenant_id), str(file_id), expires)}"


def verify_signature(tenant_id: str, file_id: str, expires: str, signature: str) -> bool:
    try:
        exp = int(expires)
    except (TypeError, ValueError):
        return False
    if exp < int(time.time()):
        return False
    return hmac.compare_digest(_signature(tenant_id, file_id, exp), signature or "")
