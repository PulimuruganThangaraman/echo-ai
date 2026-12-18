"""Write audit and security events with sensitive values redacted.

Audit rows record *that* something changed and which fields; they never store
passwords, tokens, secrets or clinical narrative. Restricted identifiers are
masked.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Iterable

from sqlalchemy import Table, bindparam, text
from sqlalchemy.orm import Session

from app.core.tenancy import RequestContext, request_id_var
from app.modules.audit.models import AuditLog, SecurityEvent

SECRET_KEYS = {"password", "password_hash", "token", "token_hash", "refresh_token", "access_token", "secret",
               "mfa_secret", "mfa_secret_encrypted", "signature_value", "csrf"}
CLINICAL_KEYS = {"findings", "conclusion", "data", "clinical_data", "content", "notes", "diagnosis", "indication",
                 "impression", "observation", "snapshot", "message", "body"}
RESTRICTED_KEYS = {"aadhaar", "aadhar_number", "aadhaar_no", "aadhaar_encrypted", "aadhaar_blind_index", "abha_number"}


def _plain(value: Any) -> Any:
    if isinstance(value, (uuid.UUID, Decimal)):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return str(value)


def redact(values: dict[str, Any] | None) -> dict[str, Any] | None:
    if values is None:
        return None
    out = {}
    for key, value in values.items():
        k = key.lower()
        if k in SECRET_KEYS or any(s in k for s in ("password", "token", "secret")):
            out[key] = "[secret]"
        elif k in RESTRICTED_KEYS:
            out[key] = "[restricted]"
        elif k in CLINICAL_KEYS:
            out[key] = "[clinical content]"
        elif isinstance(value, (dict, list)):
            out[key] = "[structured]"
        else:
            out[key] = _plain(value)
    return out


def diff(old: dict[str, Any], new: dict[str, Any], fields: Iterable[str] | None = None) -> tuple[list[str], dict, dict]:
    keys = list(fields) if fields is not None else sorted(set(old) | set(new))
    changed = [k for k in keys if _plain(old.get(k)) != _plain(new.get(k))]
    return changed, {k: old.get(k) for k in changed}, {k: new.get(k) for k in changed}


def append_row(db: Session, table: Table, values: dict[str, Any]) -> None:
    """INSERT without RETURNING into an append-only table.

    Under row-level security a session may write an event it is not allowed to
    read back (a sign-in before a workspace is chosen, a platform event...).
    SQLAlchemy would add ``RETURNING id``, which PostgreSQL checks against the
    SELECT policy, so these rows are written with a plain statement.
    """
    cols = [c for c in values if values[c] is not None]
    stmt = text(f"INSERT INTO {table.name} ({', '.join(cols)}) VALUES ({', '.join(':' + c for c in cols)})")
    stmt = stmt.bindparams(*[bindparam(c, type_=table.c[c].type) for c in cols])
    db.execute(stmt, {c: values[c] for c in cols})


def record(
    db: Session,
    *,
    action: str,
    module: str,
    ctx: RequestContext | None = None,
    tenant_id: uuid.UUID | None = None,
    user_id: uuid.UUID | None = None,
    entity_type: str | None = None,
    entity_id: Any = None,
    changed_fields: list[str] | None = None,
    old_values: dict | None = None,
    new_values: dict | None = None,
    status: str = "success",
    failure_reason: str | None = None,
    ip: str | None = None,
    user_agent: str | None = None,
) -> None:
    append_row(db, AuditLog.__table__, dict(
        tenant_id=tenant_id if tenant_id is not None else (ctx.tenant_id if ctx else None),
        branch_id=ctx.branch_id if ctx else None,
        user_id=user_id if user_id is not None else (ctx.user_id if ctx else None),
        user_role=(",".join(sorted(ctx.role_codes)) or ctx.platform_role) if ctx else None,
        action=action,
        module=module,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        changed_fields=changed_fields,
        old_values=redact(old_values),
        new_values=redact(new_values),
        ip_address=ip or (ctx.ip if ctx else None),
        user_agent=(user_agent or (ctx.user_agent if ctx else None) or "")[:400] or None,
        request_id=request_id_var.get(),
        status=status,
        failure_reason=failure_reason,
    ))


def security_event(db: Session, event_type: str, *, severity: str = "medium", tenant_id=None, user_id=None,
                   details: dict | None = None, ip: str | None = None) -> None:
    append_row(db, SecurityEvent.__table__, dict(
        tenant_id=tenant_id, user_id=user_id, event_type=event_type, severity=severity,
        details=redact(details) or {}, ip_address=ip, request_id=request_id_var.get(),
    ))
