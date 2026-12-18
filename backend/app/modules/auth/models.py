"""Global user identities, tenant memberships, roles, sessions and auth tokens.

A user is global (one login) and can hold memberships in several tenants,
e.g. a visiting consultant working at two hospitals. Roles and branch access
hang off the membership, never off the user.
"""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Base, JSONB, LegacyId, PG_UUID, RecordVersion, TenantOwned, Timestamps, UUIDPrimaryKey, tenant_fk, tenant_unique,
)

USER_STATUSES = ("active", "inactive", "invited", "locked")
MEMBERSHIP_STATUSES = ("active", "inactive", "invited", "suspended")


class User(UUIDPrimaryKey, Timestamps, RecordVersion, LegacyId, Base):
    __tablename__ = "users"
    __table_args__ = (
        Index("uq_users_email_lower", func.lower(text("email")), unique=True),
        CheckConstraint(f"status IN {USER_STATUSES}", name="status"),
        CheckConstraint("platform_role IS NULL OR platform_role IN ('super_admin', 'support_admin')", name="platform_role"),
    )

    email: Mapped[str]
    email_verified_at: Mapped[datetime | None]
    password_hash: Mapped[str | None]
    full_name: Mapped[str]
    first_name: Mapped[str | None]
    last_name: Mapped[str | None]
    initials: Mapped[str | None]
    mobile: Mapped[str | None]
    user_name: Mapped[str | None]  # legacy login name, still accepted at login
    status: Mapped[str] = mapped_column(server_default="active", default="active")
    platform_role: Mapped[str | None]
    failed_login_count: Mapped[int] = mapped_column(server_default=text("0"), default=0)
    locked_until: Mapped[datetime | None]
    last_login_at: Mapped[datetime | None]
    password_changed_at: Mapped[datetime | None]
    must_change_password: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    mfa_enabled: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    mfa_secret_encrypted: Mapped[str | None]
    profile: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"), default=dict)


class TenantMembership(UUIDPrimaryKey, TenantOwned, Timestamps, RecordVersion, Base):
    __tablename__ = "tenant_memberships"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("tenant_id", "user_id"),
        CheckConstraint(f"status IN {MEMBERSHIP_STATUSES}", name="status"),
        tenant_fk("department_id", "departments"),
        Index("ix_tenant_memberships_user", "user_id"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(server_default="active", default="active")
    designation: Mapped[str | None]
    employee_code: Mapped[str | None]
    department_id: Mapped[uuid.UUID | None]
    registration_no: Mapped[str | None]
    signature_text: Mapped[str | None]
    all_branches: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    default_branch_id: Mapped[uuid.UUID | None]
    restricted_to_referral_doctor_id: Mapped[uuid.UUID | None]  # object-level scope for referral doctors
    restricted_to_patient_id: Mapped[uuid.UUID | None]  # object-level scope for patient portal users
    legacy_user_type: Mapped[str | None]
    joined_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class BranchMembership(UUIDPrimaryKey, TenantOwned, Base):
    __tablename__ = "branch_memberships"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("membership_id", "branch_id"),
        tenant_fk("membership_id", "tenant_memberships"),
        tenant_fk("branch_id", "branches"),
    )

    membership_id: Mapped[uuid.UUID]
    branch_id: Mapped[uuid.UUID]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class Permission(UUIDPrimaryKey, Base):
    __tablename__ = "permissions"
    __table_args__ = (UniqueConstraint("code"), CheckConstraint("scope IN ('tenant', 'platform')", name="scope"))

    code: Mapped[str]
    module: Mapped[str]
    action: Mapped[str]
    scope: Mapped[str]
    description: Mapped[str | None]


class Role(UUIDPrimaryKey, Timestamps, Base):
    """``tenant_id`` is NULL for the read-only system templates copied at onboarding."""
    __tablename__ = "roles"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id"),
        Index("uq_roles_tenant_code", text("COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid)"), "code", unique=True),
    )

    tenant_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("tenants.id"), index=True)
    code: Mapped[str]
    name: Mapped[str]
    description: Mapped[str | None]
    is_system: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    legacy_role: Mapped[str | None]


class RolePermission(Base):
    __tablename__ = "role_permissions"

    role_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True)
    permission_code: Mapped[str] = mapped_column(ForeignKey("permissions.code"), primary_key=True)
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("tenants.id"), index=True)


class MembershipRole(UUIDPrimaryKey, TenantOwned, Base):
    __tablename__ = "membership_roles"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("membership_id", "role_id"),
        tenant_fk("membership_id", "tenant_memberships"),
        tenant_fk("role_id", "roles"),
    )

    membership_id: Mapped[uuid.UUID]
    role_id: Mapped[uuid.UUID]
    granted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class UserSession(UUIDPrimaryKey, Base):
    __tablename__ = "user_sessions"
    __table_args__ = (Index("ix_user_sessions_user", "user_id"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("tenants.id"))
    membership_id: Mapped[uuid.UUID | None]
    branch_id: Mapped[uuid.UUID | None]
    ip_address: Mapped[str | None]
    user_agent: Mapped[str | None]
    device_label: Mapped[str | None]
    mfa_verified: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
    last_seen_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
    expires_at: Mapped[datetime]
    revoked_at: Mapped[datetime | None]
    revoke_reason: Mapped[str | None]


class RefreshToken(UUIDPrimaryKey, Base):
    """Rotated on every use. Presenting a token that was already rotated revokes its whole family."""
    __tablename__ = "refresh_tokens"
    __table_args__ = (UniqueConstraint("token_hash"), Index("ix_refresh_tokens_family", "family_id"))

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user_sessions.id", ondelete="CASCADE"))
    family_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True))
    token_hash: Mapped[str]
    issued_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]
    replaced_by_id: Mapped[uuid.UUID | None]


class UserInvitation(UUIDPrimaryKey, TenantOwned, Timestamps, Base):
    __tablename__ = "user_invitations"
    __table_args__ = (
        tenant_unique(),
        UniqueConstraint("token_hash"),
        CheckConstraint("status IN ('pending', 'accepted', 'revoked', 'expired')", name="status"),
    )

    email: Mapped[str]
    full_name: Mapped[str | None]
    role_codes: Mapped[list[Any]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"), default=list)
    branch_ids: Mapped[list[Any]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"), default=list)
    all_branches: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    designation: Mapped[str | None]
    token_hash: Mapped[str]
    invited_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(server_default="pending", default="pending")
    expires_at: Mapped[datetime]
    accepted_at: Mapped[datetime | None]
    accepted_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))


class PasswordResetToken(UUIDPrimaryKey, Base):
    __tablename__ = "password_reset_tokens"
    __table_args__ = (UniqueConstraint("token_hash"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    token_hash: Mapped[str]
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
    requested_ip: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class EmailVerificationToken(UUIDPrimaryKey, Base):
    __tablename__ = "email_verification_tokens"
    __table_args__ = (UniqueConstraint("token_hash"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    token_hash: Mapped[str]
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class LoginHistory(UUIDPrimaryKey, Base):
    __tablename__ = "login_history"
    __table_args__ = (Index("ix_login_history_user_created", "user_id", "created_at"),)

    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("tenants.id"))
    email_attempted: Mapped[str | None]
    event: Mapped[str]  # login | logout | refresh | switch_workspace | mfa
    success: Mapped[bool]
    failure_reason: Mapped[str | None]
    ip_address: Mapped[str | None]
    user_agent: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
