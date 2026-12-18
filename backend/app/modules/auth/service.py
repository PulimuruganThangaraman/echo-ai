"""Authentication, sessions, workspace (tenant) selection and account recovery.

Token formats
-------------
* Access token: short-lived JWT (``sub`` user, ``sid`` session, ``tid``/``mid``
  workspace). Kept in browser memory only.
* Refresh token: ``<user_uuid>.<random>`` in an HttpOnly cookie, stored as a
  SHA-256 hash, rotated on every use. Reusing a rotated token revokes the
  whole token family and the session (token theft detection).
* Invitation token: ``<tenant_uuid>.<random>``; reset / verification tokens:
  ``<user_uuid>.<random>``. The UUID prefix only selects which row-level
  security scope to search; the random part must still match a stored hash.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.exceptions import AppError, Conflict, NotAuthenticated, NotFound, PermissionDenied
from app.core.permissions import PLATFORM_ROLES, ROLE_TEMPLATES_BY_CODE, legacy_role_for
from app.core.security import (
    TokenError, create_access_token, decode_access_token, decrypt_field, encrypt_field, hash_password, hash_token,
    new_opaque_token, new_totp_secret, password_needs_rehash, totp_provisioning_uri, utcnow,
    validate_password_strength, verify_password, verify_totp,
)
from app.core.tenancy import RequestContext
from app.database.session import DbContext, db_session, set_context
from app.modules.audit import service as audit
from app.modules.auth.models import (
    BranchMembership, EmailVerificationToken, LoginHistory, MembershipRole, PasswordResetToken, RefreshToken, Role,
    RolePermission, TenantMembership, User, UserInvitation, UserSession,
)
from app.modules.subscriptions.models import TenantSubscription
from app.modules.tenants.models import Branch, Tenant
from app.services.email import render, send_email

READ_ONLY_ACTIONS = {"view", "download", "print", "export"}
BLOCKED_TENANT_STATUSES = {"archived", "inactive", "onboarding"}
READ_ONLY_SUBSCRIPTION_STATUSES = {"expired", "cancelled", "suspended"}
RESET_TOKEN_MINUTES = 30
VERIFY_TOKEN_HOURS = 48


@dataclass
class ClientInfo:
    ip: str | None = None
    user_agent: str | None = None
    request_id: str | None = None


@dataclass
class AuthResult:
    access_token: str | None
    access_expires_at: datetime | None
    refresh_token: str | None
    session_id: uuid.UUID | None
    user: dict[str, Any] = field(default_factory=dict)
    workspaces: list[dict[str, Any]] = field(default_factory=list)
    workspace: dict[str, Any] | None = None
    mfa_required: bool = False

    def body(self) -> dict[str, Any]:
        return {
            "access_token": self.access_token,
            "token_type": "bearer",
            "expires_at": self.access_expires_at.isoformat() if self.access_expires_at else None,
            "user": self.user,
            "workspaces": self.workspaces,
            "workspace": self.workspace,
            "requires_workspace_selection": self.access_token is not None and self.workspace is None
            and len(self.workspaces) > 0,
            "mfa_required": self.mfa_required,
        }


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _split_token(raw: str | None) -> tuple[uuid.UUID, str] | None:
    if not raw or "." not in raw:
        return None
    prefix, _, _rest = raw.partition(".")
    try:
        return uuid.UUID(prefix), raw
    except ValueError:
        return None


def _user_dict(user: User) -> dict[str, Any]:
    return {
        "id": str(user.id), "email": user.email, "name": user.full_name, "first_name": user.first_name,
        "last_name": user.last_name, "initials": user.initials or "".join(p[0] for p in user.full_name.split()[:2]).upper(),
        "mobile": user.mobile, "platform_role": user.platform_role, "mfa_enabled": user.mfa_enabled,
        "email_verified": user.email_verified_at is not None, "must_change_password": user.must_change_password,
    }


def list_workspaces(db: Session, user_id: uuid.UUID) -> list[dict[str, Any]]:
    set_context(db, DbContext(user_id=user_id))
    rows = db.execute(
        select(TenantMembership, Tenant)
        .join(Tenant, Tenant.id == TenantMembership.tenant_id)
        .where(TenantMembership.user_id == user_id, TenantMembership.status == "active")
        .order_by(Tenant.name)
    ).all()
    return [
        {"tenant_id": str(t.id), "membership_id": str(m.id), "name": t.name, "tenant_code": t.tenant_code,
         "hospital_code": t.hospital_code, "designation": m.designation, "tenant_status": t.status,
         "available": t.status not in BLOCKED_TENANT_STATUSES}
        for m, t in rows
    ]


def build_context(db: Session, user: User, session_row: UserSession | None, tenant_id: uuid.UUID | None,
                  membership_id: uuid.UUID | None, client: ClientInfo, requested_branch: uuid.UUID | None = None) -> RequestContext:
    """Resolve a verified identity into a RequestContext. Raises if the workspace is not (or no longer) valid."""
    platform_role = user.platform_role
    platform_permissions = PLATFORM_ROLES.get(platform_role or "", frozenset())
    base = dict(user_id=user.id, session_id=session_row.id if session_row else uuid.uuid4(), email=user.email,
                full_name=user.full_name, platform_role=platform_role, platform_permissions=platform_permissions,
                ip=client.ip, user_agent=client.user_agent, request_id=client.request_id)
    if tenant_id is None:
        return RequestContext(**base)

    set_context(db, DbContext(tenant_id=tenant_id, user_id=user.id))
    membership = db.get(TenantMembership, membership_id) if membership_id else db.scalars(
        select(TenantMembership).where(TenantMembership.tenant_id == tenant_id, TenantMembership.user_id == user.id)).first()
    if membership is None or membership.user_id != user.id or membership.tenant_id != tenant_id:
        raise PermissionDenied("You are not a member of this hospital.", code="membership_invalid")
    if membership.status != "active":
        raise PermissionDenied("Your access to this hospital is not active.", code="membership_inactive")
    tenant = db.get(Tenant, tenant_id)
    if tenant is None or tenant.status in BLOCKED_TENANT_STATUSES:
        raise PermissionDenied("This hospital workspace is not available.", code="tenant_unavailable")

    sub = db.scalars(select(TenantSubscription).where(TenantSubscription.tenant_id == tenant_id,
                                                      TenantSubscription.is_current.is_(True))
                     .order_by(TenantSubscription.created_at.desc())).first()
    sub_status = sub.status if sub else None
    read_only = tenant.status == "suspended" or (sub_status in READ_ONLY_SUBSCRIPTION_STATUSES)

    role_rows = db.execute(select(Role.id, Role.code).join(MembershipRole, MembershipRole.role_id == Role.id)
                           .where(MembershipRole.membership_id == membership.id)).all()
    role_ids = [r.id for r in role_rows]
    role_codes = frozenset(r.code for r in role_rows)
    perms = frozenset(db.scalars(select(RolePermission.permission_code).where(RolePermission.role_id.in_(role_ids)))) if role_ids else frozenset()

    if membership.all_branches:
        branch_ids = frozenset(db.scalars(select(Branch.id).where(Branch.tenant_id == tenant_id, Branch.archived_at.is_(None))))
    else:
        branch_ids = frozenset(db.scalars(select(BranchMembership.branch_id).where(BranchMembership.membership_id == membership.id)))
    branch_id = None
    for candidate in (requested_branch, session_row.branch_id if session_row else None, membership.default_branch_id):
        if candidate and candidate in branch_ids:
            branch_id = candidate
            break
    if branch_id is None and branch_ids:
        branch_id = sorted(branch_ids, key=str)[0]
    if requested_branch and requested_branch not in branch_ids:
        raise PermissionDenied("You do not have access to that branch.", code="branch_denied")

    legacy = legacy_role_for(list(role_codes))
    return RequestContext(**base, tenant_id=tenant_id, membership_id=membership.id, branch_id=branch_id,
                          allowed_branch_ids=branch_ids, all_branches=membership.all_branches, role_codes=role_codes,
                          permissions=perms, tenant_status=tenant.status, subscription_status=sub_status,
                          read_only=read_only, legacy_role=legacy)


def workspace_dict(db: Session, ctx: RequestContext) -> dict[str, Any] | None:
    if not ctx.has_tenant:
        return None
    tenant = db.get(Tenant, ctx.tenant_id)
    branches = db.scalars(select(Branch).where(Branch.id.in_(ctx.allowed_branch_ids)).order_by(Branch.branch_code)).all() if ctx.allowed_branch_ids else []
    return {
        "tenant_id": str(ctx.tenant_id), "membership_id": str(ctx.membership_id), "name": tenant.name,
        "tenant_code": tenant.tenant_code, "hospital_code": tenant.hospital_code, "time_zone": tenant.time_zone,
        "currency": tenant.currency, "tenant_status": ctx.tenant_status, "subscription_status": ctx.subscription_status,
        "read_only": ctx.read_only, "roles": sorted(ctx.role_codes),
        "role_names": [ROLE_TEMPLATES_BY_CODE[c].name if c in ROLE_TEMPLATES_BY_CODE else c for c in sorted(ctx.role_codes)],
        "legacy_role": ctx.legacy_role, "permissions": sorted(ctx.permissions),
        "branch_id": str(ctx.branch_id) if ctx.branch_id else None,
        "branches": [{"id": str(b.id), "name": b.name, "code": b.branch_code} for b in branches],
        "enabled_modules": tenant.enabled_modules,
    }


def _issue(db: Session, user: User, sess: UserSession, ctx: RequestContext, *, rotate_from: RefreshToken | None = None,
           new_refresh: bool = True) -> tuple[str, datetime, str | None]:
    settings = get_settings()
    access, expires = create_access_token(user_id=user.id, session_id=sess.id, tenant_id=ctx.tenant_id,
                                          membership_id=ctx.membership_id, branch_id=ctx.branch_id,
                                          platform_role=user.platform_role)
    raw_refresh = None
    if new_refresh:
        raw_refresh = f"{user.id}.{new_opaque_token()}"
        token = RefreshToken(user_id=user.id, session_id=sess.id,
                             family_id=rotate_from.family_id if rotate_from else uuid.uuid4(),
                             token_hash=hash_token(raw_refresh),
                             expires_at=utcnow() + timedelta(days=settings.refresh_token_expire_days))
        db.add(token)
        db.flush()
        if rotate_from is not None:
            rotate_from.used_at = utcnow()
            rotate_from.revoked_at = utcnow()
            rotate_from.replaced_by_id = token.id
    return access, expires, raw_refresh


def _history(db: Session, *, user_id, email, event, success, reason, client: ClientInfo, tenant_id=None) -> None:
    audit.append_row(db, LoginHistory.__table__, dict(user_id=user_id, tenant_id=tenant_id, email_attempted=(email or "")[:200] or None, event=event,
                        success=success, failure_reason=reason, ip_address=client.ip,
                        user_agent=(client.user_agent or "")[:400] or None))


# ---------------------------------------------------------------------------
# login / refresh / logout
# ---------------------------------------------------------------------------
def login(login_id: str, password: str, client: ClientInfo, mfa_code: str | None = None) -> AuthResult:
    settings = get_settings()
    login_id = (login_id or "").strip()
    failure: AppError | None = None
    result: AuthResult | None = None
    with db_session() as db:
        uid = db.execute(text("SELECT auth_lookup_login(:l)"), {"l": login_id}).scalar() if login_id else None
        if uid is None:
            verify_password(password or "", None)
            _history(db, user_id=None, email=login_id, event="login", success=False, reason="unknown_user", client=client)
            audit.record(db, action="auth.login", module="auth", status="failure", failure_reason="unknown_user",
                         ip=client.ip, user_agent=client.user_agent)
            failure = NotAuthenticated("Invalid email or password.", code="invalid_credentials")
        else:
            set_context(db, DbContext(user_id=uid))
            user = db.get(User, uid)
            now = utcnow()
            if user.locked_until and user.locked_until > now:
                _history(db, user_id=uid, email=login_id, event="login", success=False, reason="locked", client=client)
                failure = AppError("Too many failed attempts. Try again later or reset your password.",
                                   code="account_locked", status_code=423)
            elif user.status == "inactive":
                verify_password(password or "", None)
                _history(db, user_id=uid, email=login_id, event="login", success=False, reason="inactive", client=client)
                failure = NotAuthenticated("Invalid email or password.", code="invalid_credentials")
            elif not verify_password(password or "", user.password_hash):
                user.failed_login_count = (user.failed_login_count or 0) + 1
                reason = "bad_password"
                if user.failed_login_count >= settings.max_failed_logins:
                    user.locked_until = now + timedelta(minutes=settings.lockout_minutes)
                    user.failed_login_count = 0
                    reason = "locked_after_failures"
                    audit.security_event(db, "account_locked", severity="high", user_id=uid, ip=client.ip,
                                         details={"minutes": settings.lockout_minutes})
                _history(db, user_id=uid, email=login_id, event="login", success=False, reason=reason, client=client)
                audit.record(db, action="auth.login", module="auth", user_id=uid, status="failure",
                             failure_reason=reason, ip=client.ip, user_agent=client.user_agent)
                failure = NotAuthenticated("Invalid email or password.", code="invalid_credentials")
            elif user.mfa_enabled and not mfa_code:
                result = AuthResult(None, None, None, None, user={"email": user.email}, mfa_required=True)
            elif user.mfa_enabled and not verify_totp(decrypt_field(user.mfa_secret_encrypted) or "", mfa_code or ""):
                _history(db, user_id=uid, email=login_id, event="mfa", success=False, reason="bad_mfa_code", client=client)
                failure = NotAuthenticated("The verification code is incorrect.", code="invalid_mfa_code")
            else:
                result = _complete_login(db, user, client)
    if failure:
        raise failure
    assert result is not None
    return result


def _complete_login(db: Session, user: User, client: ClientInfo) -> AuthResult:
    settings = get_settings()
    now = utcnow()
    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now
    if user.status == "locked":
        user.status = "active"
    if password_needs_rehash(user.password_hash):
        pass  # rehash requires the clear password; handled in login() callers that still have it
    workspaces = list_workspaces(db, user.id)
    available = [w for w in workspaces if w["available"]]
    sess = UserSession(user_id=user.id, ip_address=client.ip, user_agent=(client.user_agent or "")[:400] or None,
                       mfa_verified=user.mfa_enabled, expires_at=now + timedelta(days=settings.refresh_token_expire_days))
    ctx: RequestContext
    if len(available) == 1:
        ws = available[0]
        sess.tenant_id = uuid.UUID(ws["tenant_id"])
        sess.membership_id = uuid.UUID(ws["membership_id"])
    set_context(db, DbContext(user_id=user.id))
    db.add(sess)
    db.flush()
    ctx = build_context(db, user, sess, sess.tenant_id, sess.membership_id, client)
    sess.branch_id = ctx.branch_id
    access, expires, refresh = _issue(db, user, sess, ctx)
    set_context(db, DbContext(user_id=user.id, tenant_id=ctx.tenant_id))
    _history(db, user_id=user.id, email=user.email, event="login", success=True, reason=None, client=client,
             tenant_id=ctx.tenant_id)
    audit.record(db, action="auth.login", module="auth", ctx=ctx)
    return AuthResult(access, expires, refresh, sess.id, user=_user_dict(user), workspaces=workspaces,
                      workspace=workspace_dict(db, ctx))


def refresh(raw_refresh: str | None, client: ClientInfo) -> AuthResult:
    parsed = _split_token(raw_refresh)
    if not parsed:
        raise NotAuthenticated("Session expired. Please sign in again.", code="refresh_invalid")
    user_id, raw = parsed
    failure: AppError | None = None
    result: AuthResult | None = None
    with db_session(DbContext(user_id=user_id)) as db:
        token = db.scalars(select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw))).first()
        now = utcnow()
        if token is None or token.user_id != user_id:
            failure = NotAuthenticated("Session expired. Please sign in again.", code="refresh_invalid")
        elif token.revoked_at is not None:
            # A rotated token came back: assume theft and end the whole family.
            db.execute(update(RefreshToken).where(RefreshToken.family_id == token.family_id, RefreshToken.revoked_at.is_(None))
                       .values(revoked_at=now))
            db.execute(update(UserSession).where(UserSession.id == token.session_id, UserSession.revoked_at.is_(None))
                       .values(revoked_at=now, revoke_reason="refresh_token_reuse"))
            audit.security_event(db, "refresh_token_reuse", severity="high", user_id=user_id, ip=client.ip,
                                 details={"session_id": str(token.session_id)})
            failure = NotAuthenticated("Session expired. Please sign in again.", code="refresh_reused")
        elif token.expires_at <= now:
            failure = NotAuthenticated("Session expired. Please sign in again.", code="refresh_expired")
        else:
            sess = db.get(UserSession, token.session_id)
            user = db.get(User, user_id)
            if sess is None or sess.revoked_at is not None or sess.expires_at <= now or user.status != "active":
                failure = NotAuthenticated("Session expired. Please sign in again.", code="session_revoked")
            else:
                try:
                    ctx = build_context(db, user, sess, sess.tenant_id, sess.membership_id, client)
                except PermissionDenied:
                    # Membership or tenant no longer valid: drop back to the workspace picker.
                    set_context(db, DbContext(user_id=user_id))
                    sess.tenant_id = sess.membership_id = sess.branch_id = None
                    ctx = build_context(db, user, sess, None, None, client)
                set_context(db, DbContext(user_id=user_id, tenant_id=ctx.tenant_id))
                sess.last_seen_at = now
                access, expires, new_raw = _issue(db, user, sess, ctx, rotate_from=token)
                result = AuthResult(access, expires, new_raw, sess.id, user=_user_dict(user),
                                    workspaces=list_workspaces(db, user_id), workspace=None)
                set_context(db, DbContext(user_id=user_id, tenant_id=ctx.tenant_id))
                result.workspace = workspace_dict(db, ctx)
    if failure:
        raise failure
    return result


def authenticate(access_token: str, client: ClientInfo, requested_branch: uuid.UUID | None = None) -> RequestContext:
    """Validate an access token against the live session, membership and tenant on every request."""
    try:
        claims = decode_access_token(access_token)
        user_id = uuid.UUID(claims["sub"])
        session_id = uuid.UUID(claims["sid"])
        tenant_id = uuid.UUID(claims["tid"]) if claims.get("tid") else None
        membership_id = uuid.UUID(claims["mid"]) if claims.get("mid") else None
    except (TokenError, ValueError, KeyError) as exc:
        raise NotAuthenticated("Your session has expired. Please sign in again.", code=str(exc) or "token_invalid")
    settings = get_settings()
    with db_session(DbContext(user_id=user_id)) as db:
        sess = db.get(UserSession, session_id)
        now = utcnow()
        if sess is None or sess.user_id != user_id or sess.revoked_at is not None or sess.expires_at <= now:
            raise NotAuthenticated("Your session has ended. Please sign in again.", code="session_revoked")
        if sess.last_seen_at + timedelta(minutes=settings.session_idle_timeout_minutes) < now:
            sess.revoked_at, sess.revoke_reason = now, "idle_timeout"
            db.flush()
            raise NotAuthenticated("You were signed out after a period of inactivity.", code="session_idle")
        if sess.tenant_id != tenant_id:
            raise NotAuthenticated("The workspace changed. Refresh your session.", code="workspace_changed")
        user = db.get(User, user_id)
        if user is None or user.status != "active":
            raise NotAuthenticated("Your account is not active.", code="user_inactive")
        if (now - sess.last_seen_at).total_seconds() > 60:
            sess.last_seen_at = now
        return build_context(db, user, sess, tenant_id, membership_id, client, requested_branch=requested_branch)


def switch_workspace(ctx: RequestContext, tenant_id: uuid.UUID, client: ClientInfo) -> AuthResult:
    with db_session(DbContext(user_id=ctx.user_id)) as db:
        user = db.get(User, ctx.user_id)
        sess = db.get(UserSession, ctx.session_id)
        membership = db.scalars(select(TenantMembership).where(TenantMembership.user_id == ctx.user_id,
                                                               TenantMembership.tenant_id == tenant_id)).first()
        if membership is None:
            audit.security_event(db, "workspace_switch_denied", user_id=ctx.user_id, ip=client.ip,
                                 details={"requested_tenant": str(tenant_id)})
            raise PermissionDenied("You are not a member of that hospital.", code="membership_invalid")
        new_ctx = build_context(db, user, sess, tenant_id, membership.id, client)
        set_context(db, DbContext(user_id=ctx.user_id))
        sess.tenant_id, sess.membership_id, sess.branch_id = tenant_id, membership.id, new_ctx.branch_id
        # Rotate the refresh family so tokens minted for the previous workspace stop working.
        db.execute(update(RefreshToken).where(RefreshToken.session_id == sess.id, RefreshToken.revoked_at.is_(None))
                   .values(revoked_at=utcnow()))
        access, expires, refresh_raw = _issue(db, user, sess, new_ctx)
        set_context(db, DbContext(user_id=ctx.user_id, tenant_id=tenant_id))
        _history(db, user_id=ctx.user_id, email=user.email, event="switch_workspace", success=True, reason=None,
                 client=client, tenant_id=tenant_id)
        audit.record(db, action="auth.switch_workspace", module="auth", ctx=new_ctx,
                     new_values={"from_tenant": str(ctx.tenant_id) if ctx.tenant_id else None, "to_tenant": str(tenant_id)})
        ws = workspace_dict(db, new_ctx)
        workspaces = list_workspaces(db, ctx.user_id)
        return AuthResult(access, expires, refresh_raw, sess.id, user=_user_dict(user), workspaces=workspaces, workspace=ws)


def switch_branch(ctx: RequestContext, branch_id: uuid.UUID, client: ClientInfo) -> AuthResult:
    if not ctx.can_access_branch(branch_id):
        raise PermissionDenied("You do not have access to that branch.", code="branch_denied")
    with db_session(DbContext(user_id=ctx.user_id)) as db:
        sess = db.get(UserSession, ctx.session_id)
        user = db.get(User, ctx.user_id)
        sess.branch_id = branch_id
        new_ctx = build_context(db, user, sess, ctx.tenant_id, ctx.membership_id, client, requested_branch=branch_id)
        access, expires, _ = _issue(db, user, sess, new_ctx, new_refresh=False)
        return AuthResult(access, expires, None, sess.id, user=_user_dict(user), workspace=workspace_dict(db, new_ctx))


def logout(ctx: RequestContext, client: ClientInfo, *, everywhere: bool = False) -> int:
    now = utcnow()
    with db_session(DbContext(user_id=ctx.user_id, tenant_id=ctx.tenant_id)) as db:
        cond = UserSession.user_id == ctx.user_id if everywhere else UserSession.id == ctx.session_id
        ids = list(db.scalars(select(UserSession.id).where(cond, UserSession.revoked_at.is_(None))))
        if ids:
            db.execute(update(UserSession).where(UserSession.id.in_(ids)).values(revoked_at=now,
                       revoke_reason="logout_all" if everywhere else "logout"))
            db.execute(update(RefreshToken).where(RefreshToken.session_id.in_(ids), RefreshToken.revoked_at.is_(None))
                       .values(revoked_at=now))
        _history(db, user_id=ctx.user_id, email=ctx.email, event="logout", success=True, reason="all" if everywhere else None,
                 client=client, tenant_id=ctx.tenant_id)
        audit.record(db, action="auth.logout_all" if everywhere else "auth.logout", module="auth", ctx=ctx)
        return len(ids)


def logout_by_refresh(raw_refresh: str | None, client: ClientInfo) -> None:
    parsed = _split_token(raw_refresh)
    if not parsed:
        return
    user_id, raw = parsed
    with db_session(DbContext(user_id=user_id)) as db:
        token = db.scalars(select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw))).first()
        if token:
            now = utcnow()
            db.execute(update(UserSession).where(UserSession.id == token.session_id).values(revoked_at=now, revoke_reason="logout"))
            db.execute(update(RefreshToken).where(RefreshToken.session_id == token.session_id, RefreshToken.revoked_at.is_(None))
                       .values(revoked_at=now))


# ---------------------------------------------------------------------------
# sessions & history
# ---------------------------------------------------------------------------
def list_sessions(ctx: RequestContext) -> list[dict[str, Any]]:
    with db_session(DbContext(user_id=ctx.user_id)) as db:
        rows = db.scalars(select(UserSession).where(UserSession.user_id == ctx.user_id, UserSession.revoked_at.is_(None),
                                                    UserSession.expires_at > utcnow()).order_by(UserSession.last_seen_at.desc())).all()
        return [{"id": str(s.id), "ip_address": s.ip_address, "user_agent": s.user_agent, "created_at": s.created_at.isoformat(),
                 "last_seen_at": s.last_seen_at.isoformat(), "current": s.id == ctx.session_id} for s in rows]


def revoke_session(ctx: RequestContext, session_id: uuid.UUID) -> None:
    with db_session(DbContext(user_id=ctx.user_id)) as db:
        sess = db.get(UserSession, session_id)
        if sess is None or sess.user_id != ctx.user_id:
            raise NotFound("Session not found.")
        now = utcnow()
        sess.revoked_at, sess.revoke_reason = now, "revoked_by_user"
        db.execute(update(RefreshToken).where(RefreshToken.session_id == session_id, RefreshToken.revoked_at.is_(None)).values(revoked_at=now))


def login_history(ctx: RequestContext, limit: int = 50) -> list[dict[str, Any]]:
    with db_session(DbContext(user_id=ctx.user_id)) as db:
        rows = db.scalars(select(LoginHistory).where(LoginHistory.user_id == ctx.user_id)
                          .order_by(LoginHistory.created_at.desc()).limit(limit)).all()
        return [{"event": r.event, "success": r.success, "failure_reason": r.failure_reason, "ip_address": r.ip_address,
                 "user_agent": r.user_agent, "created_at": r.created_at.isoformat()} for r in rows]


# ---------------------------------------------------------------------------
# passwords
# ---------------------------------------------------------------------------
def _check_strength(password: str) -> None:
    problems = validate_password_strength(password)
    if problems:
        raise AppError(" ".join(problems), code="weak_password", status_code=422)


def forgot_password(login_id: str, client: ClientInfo) -> None:
    """Always succeeds from the caller's point of view, so it cannot be used to discover accounts."""
    settings = get_settings()
    with db_session() as db:
        uid = db.execute(text("SELECT auth_lookup_login(:l)"), {"l": (login_id or "").strip()}).scalar()
        if uid is None:
            return
        set_context(db, DbContext(user_id=uid))
        user = db.get(User, uid)
        if user.status == "inactive":
            return
        raw = f"{uid}.{new_opaque_token()}"
        db.add(PasswordResetToken(user_id=uid, token_hash=hash_token(raw), requested_ip=client.ip,
                                  expires_at=utcnow() + timedelta(minutes=RESET_TOKEN_MINUTES)))
        audit.record(db, action="auth.password_reset_requested", module="auth", user_id=uid, ip=client.ip)
        link = f"{settings.frontend_url}/reset-password?token={raw}"
        send_email(user.email, "Reset your Echo AI password",
                   render("Use this link to reset your password: {{link}}\nIt expires in 30 minutes. "
                          "If you did not ask for it, ignore this email.", {"link": link}))


def reset_password(raw_token: str, new_password: str, client: ClientInfo) -> None:
    parsed = _split_token(raw_token)
    if not parsed:
        raise AppError("This reset link is invalid or has expired.", code="reset_invalid")
    _check_strength(new_password)
    user_id, raw = parsed
    with db_session(DbContext(user_id=user_id)) as db:
        token = db.scalars(select(PasswordResetToken).where(PasswordResetToken.token_hash == hash_token(raw))).first()
        now = utcnow()
        if token is None or token.used_at is not None or token.expires_at <= now:
            raise AppError("This reset link is invalid or has expired.", code="reset_invalid")
        user = db.get(User, user_id)
        user.password_hash = hash_password(new_password)
        user.password_changed_at = now
        user.must_change_password = False
        user.failed_login_count, user.locked_until = 0, None
        if user.status == "locked":
            user.status = "active"
        token.used_at = now
        db.execute(update(UserSession).where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
                   .values(revoked_at=now, revoke_reason="password_reset"))
        db.execute(update(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None)).values(revoked_at=now))
        audit.record(db, action="auth.password_reset", module="auth", user_id=user_id, ip=client.ip)


def change_password(ctx: RequestContext, current: str, new_password: str, client: ClientInfo) -> None:
    _check_strength(new_password)
    with db_session(DbContext(user_id=ctx.user_id, tenant_id=ctx.tenant_id)) as db:
        user = db.get(User, ctx.user_id)
        if not verify_password(current, user.password_hash):
            audit.record(db, action="auth.password_change", module="auth", ctx=ctx, status="failure", failure_reason="bad_password")
            raise PermissionDenied("Your current password is incorrect.", code="invalid_credentials")
        now = utcnow()
        user.password_hash = hash_password(new_password)
        user.password_changed_at, user.must_change_password = now, False
        # Sign out every other device.
        db.execute(update(UserSession).where(UserSession.user_id == ctx.user_id, UserSession.id != ctx.session_id,
                                             UserSession.revoked_at.is_(None)).values(revoked_at=now, revoke_reason="password_change"))
        audit.record(db, action="auth.password_change", module="auth", ctx=ctx)


# ---------------------------------------------------------------------------
# email verification & MFA
# ---------------------------------------------------------------------------
def request_email_verification(ctx: RequestContext) -> None:
    settings = get_settings()
    with db_session(DbContext(user_id=ctx.user_id)) as db:
        user = db.get(User, ctx.user_id)
        if user.email_verified_at:
            return
        raw = f"{user.id}.{new_opaque_token()}"
        db.add(EmailVerificationToken(user_id=user.id, token_hash=hash_token(raw),
                                      expires_at=utcnow() + timedelta(hours=VERIFY_TOKEN_HOURS)))
        send_email(user.email, "Verify your email", f"Confirm your email address: {settings.frontend_url}/verify-email?token={raw}")


def verify_email(raw_token: str) -> None:
    parsed = _split_token(raw_token)
    if not parsed:
        raise AppError("This verification link is invalid or has expired.", code="verification_invalid")
    user_id, raw = parsed
    with db_session(DbContext(user_id=user_id)) as db:
        token = db.scalars(select(EmailVerificationToken).where(EmailVerificationToken.token_hash == hash_token(raw))).first()
        if token is None or token.used_at or token.expires_at <= utcnow():
            raise AppError("This verification link is invalid or has expired.", code="verification_invalid")
        token.used_at = utcnow()
        db.get(User, user_id).email_verified_at = utcnow()


def mfa_setup(ctx: RequestContext) -> dict[str, str]:
    with db_session(DbContext(user_id=ctx.user_id)) as db:
        user = db.get(User, ctx.user_id)
        if user.mfa_enabled:
            raise Conflict("Two-step verification is already on.")
        secret = new_totp_secret()
        user.mfa_secret_encrypted = encrypt_field(secret)
        return {"secret": secret, "otpauth_uri": totp_provisioning_uri(secret, user.email)}


def mfa_enable(ctx: RequestContext, code: str) -> None:
    with db_session(DbContext(user_id=ctx.user_id, tenant_id=ctx.tenant_id)) as db:
        user = db.get(User, ctx.user_id)
        secret = decrypt_field(user.mfa_secret_encrypted)
        if not secret or not verify_totp(secret, code):
            raise AppError("The verification code is incorrect.", code="invalid_mfa_code")
        user.mfa_enabled = True
        audit.record(db, action="auth.mfa_enabled", module="auth", ctx=ctx)


def mfa_disable(ctx: RequestContext, password: str, code: str) -> None:
    with db_session(DbContext(user_id=ctx.user_id, tenant_id=ctx.tenant_id)) as db:
        user = db.get(User, ctx.user_id)
        if not verify_password(password, user.password_hash) or not verify_totp(decrypt_field(user.mfa_secret_encrypted) or "", code):
            raise PermissionDenied("Password or verification code is incorrect.", code="invalid_credentials")
        user.mfa_enabled, user.mfa_secret_encrypted = False, None
        audit.record(db, action="auth.mfa_disabled", module="auth", ctx=ctx)
        audit.security_event(db, "mfa_disabled", user_id=ctx.user_id, tenant_id=ctx.tenant_id, ip=ctx.ip)


# ---------------------------------------------------------------------------
# invitations
# ---------------------------------------------------------------------------
def _find_invitation(db: Session, raw_token: str) -> UserInvitation:
    parsed = _split_token(raw_token)
    if not parsed:
        raise AppError("This invitation link is invalid or has expired.", code="invitation_invalid")
    tenant_id, raw = parsed
    set_context(db, DbContext(tenant_id=tenant_id))
    inv = db.scalars(select(UserInvitation).where(UserInvitation.token_hash == hash_token(raw))).first()
    if inv is None or inv.status != "pending" or inv.expires_at <= utcnow():
        raise AppError("This invitation link is invalid or has expired.", code="invitation_invalid")
    return inv


def invitation_info(raw_token: str) -> dict[str, Any]:
    with db_session() as db:
        inv = _find_invitation(db, raw_token)
        tenant = db.get(Tenant, inv.tenant_id)
        existing = db.execute(text("SELECT auth_lookup_login(:e)"), {"e": inv.email}).scalar()
        has_password = False
        if existing:
            set_context(db, DbContext(tenant_id=inv.tenant_id, user_id=existing))
            has_password = bool(db.get(User, existing).password_hash)
        return {"email": inv.email, "full_name": inv.full_name, "hospital": tenant.name, "roles": inv.role_codes,
                "existing_account": has_password, "expires_at": inv.expires_at.isoformat()}


def accept_invitation(raw_token: str, full_name: str | None, password: str, client: ClientInfo) -> AuthResult:
    with db_session() as db:
        inv = _find_invitation(db, raw_token)
        tenant_id = inv.tenant_id
        now = utcnow()
        uid = db.execute(text("SELECT auth_lookup_login(:e)"), {"e": inv.email}).scalar()
        set_context(db, DbContext(tenant_id=tenant_id, user_id=uid))
        user = db.get(User, uid) if uid else None
        if user is not None and user.password_hash:
            # Existing account (e.g. a doctor joining a second hospital) must prove it is theirs.
            if not verify_password(password, user.password_hash):
                raise PermissionDenied("Enter the password of your existing Echo AI account to accept.", code="invalid_credentials")
        else:
            _check_strength(password)
            if user is None:
                # The new row must be visible to this session (RETURNING is checked against the
                # SELECT policy), so the context names the user before it is inserted.
                new_id = uuid.uuid4()
                set_context(db, DbContext(tenant_id=tenant_id, user_id=new_id))
                user = User(id=new_id, email=inv.email, full_name=full_name or inv.full_name or inv.email, status="active")
                db.add(user)
                db.flush()
            user.password_hash = hash_password(password)
            user.password_changed_at = now
            user.full_name = full_name or user.full_name
            user.status = "active"
        user.email_verified_at = user.email_verified_at or now
        set_context(db, DbContext(tenant_id=tenant_id, user_id=user.id))
        membership = db.scalars(select(TenantMembership).where(TenantMembership.tenant_id == tenant_id,
                                                               TenantMembership.user_id == user.id)).first()
        if membership is None:
            membership = TenantMembership(tenant_id=tenant_id, user_id=user.id, designation=inv.designation,
                                          all_branches=inv.all_branches)
            db.add(membership)
            db.flush()
        membership.status = "active"
        roles = db.scalars(select(Role).where(Role.tenant_id == tenant_id, Role.code.in_(inv.role_codes or []))).all()
        have = set(db.scalars(select(MembershipRole.role_id).where(MembershipRole.membership_id == membership.id)))
        for role in roles:
            if role.id not in have:
                db.add(MembershipRole(tenant_id=tenant_id, membership_id=membership.id, role_id=role.id, granted_by=inv.invited_by))
        for branch_id in inv.branch_ids or []:
            bid = uuid.UUID(str(branch_id))
            if not db.scalars(select(BranchMembership.id).where(BranchMembership.membership_id == membership.id,
                                                                BranchMembership.branch_id == bid)).first():
                db.add(BranchMembership(tenant_id=tenant_id, membership_id=membership.id, branch_id=bid))
                membership.default_branch_id = membership.default_branch_id or bid
        if membership.all_branches and membership.default_branch_id is None:
            membership.default_branch_id = db.scalars(select(Branch.id).where(Branch.tenant_id == tenant_id, Branch.is_default.is_(True))).first()
        inv.status, inv.accepted_at, inv.accepted_user_id = "accepted", now, user.id
        tenant = db.get(Tenant, tenant_id)
        if tenant.onboarding_status == "awaiting_admin" and "hospital_admin" in (inv.role_codes or []):
            set_context(db, DbContext(tenant_id=tenant_id, user_id=user.id))
            tenant.onboarding_status = "completed"
        db.flush()
        audit.record(db, action="auth.invitation_accepted", module="users", tenant_id=tenant_id, user_id=user.id,
                     entity_type="membership", entity_id=membership.id, new_values={"roles": inv.role_codes})
        result = _complete_login(db, user, client)
        if result.workspace is None or result.workspace["tenant_id"] != str(tenant_id):
            # Multi-hospital user: land in the hospital they just joined.
            set_context(db, DbContext(user_id=user.id))
            sess = db.get(UserSession, result.session_id)
            ctx = build_context(db, user, sess, tenant_id, membership.id, client)
            sess.tenant_id, sess.membership_id, sess.branch_id = tenant_id, membership.id, ctx.branch_id
            access, expires, _ = _issue(db, user, sess, ctx, new_refresh=False)
            result.access_token, result.access_expires_at = access, expires
            set_context(db, DbContext(user_id=user.id, tenant_id=tenant_id))
            result.workspace = workspace_dict(db, ctx)
        return result
