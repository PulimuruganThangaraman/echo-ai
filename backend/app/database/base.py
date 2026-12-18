"""Declarative base, shared column mixins and tenant-aware constraint helpers."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger, Boolean, Date, DateTime, ForeignKey, ForeignKeyConstraint, Integer, MetaData,
    Numeric, String, Text, UniqueConstraint, func, text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, declared_attr, mapped_column

NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_N_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

Money = Numeric(12, 2)


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)
    type_annotation_map = {
        uuid.UUID: PG_UUID(as_uuid=True),
        datetime: DateTime(timezone=True),
        date: Date,
        dict[str, Any]: JSONB,
        list[Any]: JSONB,
        Decimal: Money,
        int: Integer,
        str: Text,
        bool: Boolean,
    }

    # Tables listed here get tenant row-level security (see database/rls.py).
    __tenant_scoped__ = False


class UUIDPrimaryKey:
    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )


class Timestamps:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class AuthorTracking:
    @declared_attr
    def created_by(cls) -> Mapped[uuid.UUID | None]:
        return mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)

    @declared_attr
    def updated_by(cls) -> Mapped[uuid.UUID | None]:
        return mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)


class RecordVersion:
    """Optimistic concurrency: stale updates raise StaleDataError instead of overwriting."""
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"), default=1)

    @declared_attr.directive
    def __mapper_args__(cls) -> dict:
        return {"version_id_col": cls.__table__.c.version}


class Archivable:
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    @declared_attr
    def archived_by(cls) -> Mapped[uuid.UUID | None]:
        return mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)


class TenantOwned:
    """Every tenant-owned row carries tenant_id; RLS uses it for isolation."""
    __tenant_scoped__ = True

    @declared_attr
    def tenant_id(cls) -> Mapped[uuid.UUID]:
        return mapped_column(PG_UUID(as_uuid=True), ForeignKey("tenants.id"), nullable=False, index=True)


class LegacyId:
    """Source primary key from the single-tenant SQLite database, kept for traceability."""
    legacy_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


def tenant_unique() -> UniqueConstraint:
    """(tenant_id, id) must be unique so children can reference it with a composite FK."""
    return UniqueConstraint("tenant_id", "id")


def tenant_fk(column: str, table: str) -> ForeignKeyConstraint:
    """Composite foreign key that makes a cross-tenant reference impossible at the database level."""
    return ForeignKeyConstraint(["tenant_id", column], [f"{table}.tenant_id", f"{table}.id"])


__all__ = [
    "Archivable", "AuthorTracking", "Base", "BigInteger", "Boolean", "Date", "DateTime", "ForeignKey",
    "Integer", "JSONB", "LegacyId", "Mapped", "Money", "Numeric", "PG_UUID", "RecordVersion", "String",
    "TenantOwned", "Text", "Timestamps", "UUIDPrimaryKey", "UniqueConstraint", "func", "mapped_column",
    "tenant_fk", "tenant_unique", "text",
]
