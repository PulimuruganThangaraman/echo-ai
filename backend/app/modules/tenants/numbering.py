"""Concurrency-safe human-readable codes (patient, visit, scan, report, invoice...).

``next_code`` locks the sequence row (``SELECT ... FOR UPDATE``) inside the
caller's transaction, so two concurrent registrations can never receive the
same number. Codes are tenant-scoped: two hospitals can both have SEC-000001.
"""
from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.modules.tenants.models import NumberingSequence

DEFAULT_PREFIXES = {
    "patient": "SEC", "visit": "VIS", "scan": "SCN", "report": "RPT",
    "invoice": "INV", "receipt": "RCP", "appointment": "APT", "ticket": "TKT", "doctor": "DOC",
}


def _period(policy: str, fy_start_month: int, today: date) -> str:
    if policy == "yearly":
        return str(today.year)
    if policy == "monthly":
        return today.strftime("%Y-%m")
    if policy == "financial_year":
        start = today.year if today.month >= fy_start_month else today.year - 1
        return f"{start}-{str(start + 1)[-2:]}"
    return ""


def render_code(seq: NumberingSequence, value: int, today: date, branch_code: str = "") -> str:
    period = _period(seq.reset_policy, seq.fy_start_month, today)
    return seq.format.format(
        prefix=seq.prefix,
        seq=str(value).zfill(seq.padding),
        year=today.year,
        yy=str(today.year)[-2:],
        month=f"{today.month:02d}",
        fy=period,
        branch=branch_code,
    )


def ensure_default_sequences(db: Session, tenant_id: uuid.UUID, overrides: dict[str, dict] | None = None) -> None:
    overrides = overrides or {}
    existing = set(db.scalars(select(NumberingSequence.entity).where(
        NumberingSequence.tenant_id == tenant_id, NumberingSequence.scope_key == "tenant")))
    for entity, prefix in DEFAULT_PREFIXES.items():
        if entity in existing:
            continue
        cfg = {"prefix": prefix, "padding": 6, "format": "{prefix}-{seq}", "reset_policy": "never"}
        cfg.update(overrides.get(entity, {}))
        db.add(NumberingSequence(tenant_id=tenant_id, entity=entity, scope_key="tenant", **cfg))
    db.flush()


def next_code(db: Session, tenant_id: uuid.UUID, entity: str, *, branch_id: uuid.UUID | None = None,
              branch_code: str = "", today: date | None = None) -> str:
    today = today or date.today()
    seq = None
    if branch_id is not None:
        seq = db.scalars(select(NumberingSequence).where(
            NumberingSequence.tenant_id == tenant_id, NumberingSequence.entity == entity,
            NumberingSequence.scope_key == str(branch_id)).with_for_update()).first()
    if seq is None:
        seq = db.scalars(select(NumberingSequence).where(
            NumberingSequence.tenant_id == tenant_id, NumberingSequence.entity == entity,
            NumberingSequence.scope_key == "tenant").with_for_update()).first()
    if seq is None:
        ensure_default_sequences(db, tenant_id)
        return next_code(db, tenant_id, entity, branch_id=branch_id, branch_code=branch_code, today=today)

    period = _period(seq.reset_policy, seq.fy_start_month, today)
    value = 1 if seq.current_period != period else seq.current_value + 1
    db.execute(
        text("UPDATE numbering_sequences SET current_value = :v, current_period = :p, updated_at = now() WHERE id = :id"),
        {"v": value, "p": period, "id": seq.id},
    )
    seq.current_value, seq.current_period = value, period
    return render_code(seq, value, today, branch_code)


def unique_code(db: Session, tenant_id: uuid.UUID, entity: str, exists, **kwargs) -> str:
    """Next code that ``exists(code)`` reports as unused (skips numbers taken by manual or legacy codes)."""
    for _ in range(1000):
        code = next_code(db, tenant_id, entity, **kwargs)
        if not exists(code):
            return code
    raise AppError(f"Could not allocate a free {entity} code; check the numbering settings.", code="numbering_exhausted")


def next_platform_counter(db: Session, key: str) -> int:
    """Global counters for tenant and hospital codes (platform context required)."""
    return db.execute(
        text("""
            INSERT INTO platform_settings (key, value, updated_at) VALUES (:key, '{"value": 1}'::jsonb, now())
            ON CONFLICT (key) DO UPDATE
                SET value = jsonb_build_object('value', (platform_settings.value->>'value')::bigint + 1), updated_at = now()
            RETURNING (value->>'value')::bigint
        """),
        {"key": key},
    ).scalar_one()
