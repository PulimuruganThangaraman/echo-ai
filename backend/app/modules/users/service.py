"""Staff memberships, invitations and custom roles inside one tenant.

Privilege-escalation rules
--------------------------
* You can only grant a role whose permissions you already hold.
* You can only create or edit a role with permissions you already hold.
* You can only grant branches you can access; ``all_branches`` needs ``all_branches``.
* Nobody can change their own roles or deactivate themselves.
* The last active Hospital Admin cannot be removed or demoted.
"""
from __future__ import annotations

import re
import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.exceptions import AppError, Conflict, NotFound, PermissionDenied
from app.core.permissions import TENANT_PERMISSION_CODES
from app.core.security import hash_token, new_opaque_token, utcnow
from app.core.tenancy import RequestContext
from app.database.session import DbContext, db_session
from app.modules.audit import service as audit
from app.modules.auth.models import (
    BranchMembership, MembershipRole, Permission, Role, RolePermission, TenantMembership, User, UserInvitation,
)
from app.modules.subscriptions.entitlements import enforce_limit
from app.modules.tenants.models import Branch, Tenant
from app.services.email import send_email

INVITE_DAYS = 7
_CODE_RE = re.compile(r"^[a-z][a-z0-9_]{2,40}$")


def tenant_db(ctx: RequestContext):
    return db_session(DbContext(tenant_id=ctx.tenant_id, user_id=ctx.user_id))


def _role_permissions(db: Session, role_ids: list[uuid.UUID]) -> set[str]:
    if not role_ids:
        return set()
    return set(db.scalars(select(RolePermission.permission_code).where(RolePermission.role_id.in_(role_ids))))


def _roles_by_code(db: Session, tenant_id: uuid.UUID, codes: list[str]) -> list[Role]:
    roles = db.scalars(select(Role).where(Role.tenant_id == tenant_id, Role.code.in_(codes))).all()
    missing = set(codes) - {r.code for r in roles}
    if missing:
        raise AppError(f"Unknown roles: {', '.join(sorted(missing))}", code="unknown_role", status_code=422)
    return list(roles)


def _assert_grantable(ctx: RequestContext, permissions: set[str]) -> None:
    excess = permissions - set(ctx.permissions)
    if excess:
        raise PermissionDenied("You cannot grant permissions you do not have.", code="privilege_escalation",
                               details={"not_held": sorted(excess)})


def _assert_branches(ctx: RequestContext, branch_ids: list[uuid.UUID], all_branches: bool) -> None:
    if all_branches and not ctx.all_branches:
        raise PermissionDenied("Only users with access to every branch can grant it.", code="privilege_escalation")
    for bid in branch_ids:
        if not ctx.can_access_branch(bid):
            raise PermissionDenied("You cannot grant access to a branch you cannot access.", code="privilege_escalation")


def _member_dict(db: Session, m: TenantMembership, user: User) -> dict[str, Any]:
    roles = db.execute(select(Role.code, Role.name).join(MembershipRole, MembershipRole.role_id == Role.id)
                       .where(MembershipRole.membership_id == m.id)).all()
    branches = list(db.scalars(select(BranchMembership.branch_id).where(BranchMembership.membership_id == m.id)))
    return {
        "membership_id": str(m.id), "user_id": str(user.id), "email": user.email, "name": user.full_name,
        "mobile": user.mobile, "status": m.status, "designation": m.designation, "all_branches": m.all_branches,
        "branch_ids": [str(b) for b in branches], "roles": [r.code for r in roles], "role_names": [r.name for r in roles],
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
    }


def list_members(ctx: RequestContext) -> list[dict[str, Any]]:
    with tenant_db(ctx) as db:
        rows = db.execute(select(TenantMembership, User).join(User, User.id == TenantMembership.user_id)
                          .where(TenantMembership.tenant_id == ctx.tenant_id).order_by(User.full_name)).all()
        return [_member_dict(db, m, u) for m, u in rows]


def list_invitations(ctx: RequestContext) -> list[dict[str, Any]]:
    with tenant_db(ctx) as db:
        rows = db.scalars(select(UserInvitation).where(UserInvitation.tenant_id == ctx.tenant_id)
                          .order_by(UserInvitation.created_at.desc())).all()
        return [{"id": str(i.id), "email": i.email, "full_name": i.full_name, "roles": i.role_codes, "status": i.status,
                 "expires_at": i.expires_at.isoformat(), "created_at": i.created_at.isoformat()} for i in rows]


def invite(ctx: RequestContext, *, email: str, full_name: str | None, role_codes: list[str], branch_ids: list[uuid.UUID],
           all_branches: bool = False, designation: str | None = None) -> dict[str, Any]:
    email = email.strip().lower()
    if not role_codes:
        raise AppError("Choose at least one role.", code="role_required", status_code=422)
    _assert_branches(ctx, branch_ids, all_branches)
    with tenant_db(ctx) as db:
        roles = _roles_by_code(db, ctx.tenant_id, role_codes)
        _assert_grantable(ctx, _role_permissions(db, [r.id for r in roles]))
        enforce_limit(db, ctx.tenant_id, "staff")
        if "doctor" in role_codes:
            enforce_limit(db, ctx.tenant_id, "doctor")
        for bid in branch_ids:
            if db.get(Branch, bid) is None:
                raise NotFound("Branch not found.")
        existing_member = db.execute(
            select(TenantMembership.id).join(User, User.id == TenantMembership.user_id)
            .where(TenantMembership.tenant_id == ctx.tenant_id, func.lower(User.email) == email,
                   TenantMembership.status == "active")).first()
        if existing_member:
            raise Conflict("This person already has access to this hospital.")
        db.execute(UserInvitation.__table__.update().where(
            UserInvitation.tenant_id == ctx.tenant_id, func.lower(UserInvitation.email) == email,
            UserInvitation.status == "pending").values(status="revoked"))
        raw = f"{ctx.tenant_id}.{new_opaque_token()}"
        inv = UserInvitation(tenant_id=ctx.tenant_id, email=email, full_name=full_name, role_codes=role_codes,
                             branch_ids=[str(b) for b in branch_ids], all_branches=all_branches, designation=designation,
                             token_hash=hash_token(raw), invited_by=ctx.user_id,
                             expires_at=utcnow() + timedelta(days=INVITE_DAYS))
        db.add(inv)
        db.flush()
        tenant = db.get(Tenant, ctx.tenant_id)
        audit.record(db, action="users.invited", module="users", ctx=ctx, entity_type="invitation", entity_id=inv.id,
                     new_values={"email": email, "roles": ",".join(role_codes)})
        link = f"{get_settings().frontend_url}/accept-invitation?token={raw}"
        send_email(email, f"You're invited to {tenant.name} on Echo AI",
                   f"Hello {full_name or ''},\n\n{ctx.full_name} invited you to join {tenant.name}.\n"
                   f"Accept: {link}\n\nThis link expires in {INVITE_DAYS} days.")
        return {"id": str(inv.id), "email": email, "expires_at": inv.expires_at.isoformat(), "token": raw}


def revoke_invitation(ctx: RequestContext, invitation_id: uuid.UUID) -> None:
    with tenant_db(ctx) as db:
        inv = db.get(UserInvitation, invitation_id)
        if inv is None:
            raise NotFound("Invitation not found.")
        inv.status = "revoked"
        audit.record(db, action="users.invitation_revoked", module="users", ctx=ctx, entity_type="invitation", entity_id=inv.id)


def _active_admin_count(db: Session, tenant_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).select_from(MembershipRole)
                     .join(Role, Role.id == MembershipRole.role_id)
                     .join(TenantMembership, TenantMembership.id == MembershipRole.membership_id)
                     .where(Role.tenant_id == tenant_id, Role.code == "hospital_admin", TenantMembership.status == "active")) or 0


def update_member(ctx: RequestContext, membership_id: uuid.UUID, *, role_codes: list[str] | None = None,
                  branch_ids: list[uuid.UUID] | None = None, all_branches: bool | None = None,
                  status: str | None = None, designation: str | None = None) -> dict[str, Any]:
    if membership_id == ctx.membership_id and (role_codes is not None or status is not None or all_branches is not None):
        raise PermissionDenied("You cannot change your own roles or status.", code="self_modification")
    if status is not None and status not in ("active", "inactive", "suspended"):
        raise AppError("Invalid status.", code="invalid_status", status_code=422)
    with tenant_db(ctx) as db:
        m = db.get(TenantMembership, membership_id)
        if m is None:
            raise NotFound("Staff member not found.")
        current_roles = db.scalars(select(Role).join(MembershipRole, MembershipRole.role_id == Role.id)
                                   .where(MembershipRole.membership_id == m.id)).all()
        # Managing someone who holds more power than you is also escalation.
        _assert_grantable(ctx, _role_permissions(db, [r.id for r in current_roles]))
        was_admin = any(r.code == "hospital_admin" for r in current_roles)
        old = {"roles": ",".join(sorted(r.code for r in current_roles)), "status": m.status, "designation": m.designation}
        if role_codes is not None:
            if not role_codes:
                raise AppError("Choose at least one role.", code="role_required", status_code=422)
            new_roles = _roles_by_code(db, ctx.tenant_id, role_codes)
            _assert_grantable(ctx, _role_permissions(db, [r.id for r in new_roles]))
            if was_admin and "hospital_admin" not in role_codes and _active_admin_count(db, ctx.tenant_id) <= 1:
                raise Conflict("A hospital needs at least one active Hospital Admin.")
            db.execute(delete(MembershipRole).where(MembershipRole.membership_id == m.id))
            for r in new_roles:
                db.add(MembershipRole(tenant_id=ctx.tenant_id, membership_id=m.id, role_id=r.id, granted_by=ctx.user_id))
        if branch_ids is not None or all_branches is not None:
            _assert_branches(ctx, branch_ids or [], bool(all_branches))
            if all_branches is not None:
                m.all_branches = all_branches
            if branch_ids is not None:
                db.execute(delete(BranchMembership).where(BranchMembership.membership_id == m.id))
                for bid in branch_ids:
                    db.add(BranchMembership(tenant_id=ctx.tenant_id, membership_id=m.id, branch_id=bid))
                m.default_branch_id = branch_ids[0] if branch_ids else m.default_branch_id
        if status is not None:
            if was_admin and status != "active" and _active_admin_count(db, ctx.tenant_id) <= 1:
                raise Conflict("A hospital needs at least one active Hospital Admin.")
            # Every request re-validates the membership (auth.service.build_context), so a deactivated
            # member is refused on their next call without touching their sessions in other hospitals.
            m.status = status
        if designation is not None:
            m.designation = designation
        db.flush()
        user = db.get(User, m.user_id)
        result = _member_dict(db, m, user)
        new = {"roles": ",".join(sorted(result["roles"])), "status": m.status, "designation": m.designation}
        changed, o, n = audit.diff(old, new)
        audit.record(db, action="users.updated", module="users", ctx=ctx, entity_type="membership", entity_id=m.id,
                     changed_fields=changed, old_values=o, new_values=n)
        return result


# ---------------------------------------------------------------------------
# roles
# ---------------------------------------------------------------------------
def list_roles(ctx: RequestContext) -> list[dict[str, Any]]:
    with tenant_db(ctx) as db:
        roles = db.scalars(select(Role).where(Role.tenant_id == ctx.tenant_id).order_by(Role.is_system.desc(), Role.name)).all()
        out = []
        for r in roles:
            perms = sorted(_role_permissions(db, [r.id]))
            members = db.scalar(select(func.count()).select_from(MembershipRole).where(MembershipRole.role_id == r.id)) or 0
            out.append({"id": str(r.id), "code": r.code, "name": r.name, "description": r.description,
                        "is_system": r.is_system, "permissions": perms, "member_count": members})
        return out


def list_permissions() -> list[dict[str, Any]]:
    with db_session() as db:
        rows = db.scalars(select(Permission).where(Permission.scope == "tenant").order_by(Permission.module, Permission.action)).all()
        return [{"code": p.code, "module": p.module, "action": p.action, "description": p.description} for p in rows]


def save_role(ctx: RequestContext, *, role_id: uuid.UUID | None, code: str | None, name: str, description: str | None,
              permissions: list[str]) -> dict[str, Any]:
    perms = set(permissions)
    unknown = perms - TENANT_PERMISSION_CODES
    if unknown:
        raise AppError(f"Unknown permissions: {', '.join(sorted(unknown))}", code="unknown_permission", status_code=422)
    _assert_grantable(ctx, perms)
    with tenant_db(ctx) as db:
        if role_id is None:
            if not code or not _CODE_RE.match(code):
                raise AppError("Role code must be 3-40 lowercase letters, digits or underscores.", code="invalid_code", status_code=422)
            if db.scalars(select(Role.id).where(Role.tenant_id == ctx.tenant_id, Role.code == code)).first():
                raise Conflict("A role with that code already exists.")
            role = Role(tenant_id=ctx.tenant_id, code=code, name=name, description=description, is_system=False)
            db.add(role)
            db.flush()
            old_perms: set[str] = set()
        else:
            role = db.get(Role, role_id)
            if role is None or role.tenant_id != ctx.tenant_id:
                raise NotFound("Role not found.")
            if role.code == "hospital_admin":
                raise PermissionDenied("The Hospital Admin role always has every permission.", code="protected_role")
            old_perms = _role_permissions(db, [role.id])
            _assert_grantable(ctx, old_perms)
            role.name, role.description = name, description
            db.execute(delete(RolePermission).where(RolePermission.role_id == role.id))
        for p in sorted(perms):
            db.add(RolePermission(role_id=role.id, permission_code=p, tenant_id=ctx.tenant_id))
        db.flush()
        audit.record(db, action="roles.saved", module="roles", ctx=ctx, entity_type="role", entity_id=role.id,
                     changed_fields=sorted(old_perms ^ perms),
                     new_values={"code": role.code, "added": ",".join(sorted(perms - old_perms)),
                                 "removed": ",".join(sorted(old_perms - perms))})
        return {"id": str(role.id), "code": role.code, "name": role.name, "permissions": sorted(perms)}


def delete_role(ctx: RequestContext, role_id: uuid.UUID) -> None:
    with tenant_db(ctx) as db:
        role = db.get(Role, role_id)
        if role is None or role.tenant_id != ctx.tenant_id:
            raise NotFound("Role not found.")
        if role.is_system:
            raise PermissionDenied("Built-in roles cannot be deleted.", code="protected_role")
        if db.scalar(select(func.count()).select_from(MembershipRole).where(MembershipRole.role_id == role.id)):
            raise Conflict("Remove this role from all staff before deleting it.")
        db.execute(delete(RolePermission).where(RolePermission.role_id == role.id))
        db.delete(role)
        audit.record(db, action="roles.deleted", module="roles", ctx=ctx, entity_type="role", entity_id=role_id)
