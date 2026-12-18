"""/api/v1/users, /api/v1/roles and /api/v1/permissions."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.core.tenancy import RequestContext
from app.dependencies.auth import require_permission
from app.modules.users import service

router = APIRouter(tags=["users"])


class InviteIn(BaseModel):
    email: str = Field(max_length=254)
    full_name: str | None = Field(default=None, max_length=200)
    role_codes: list[str]
    branch_ids: list[uuid.UUID] = []
    all_branches: bool = False
    designation: str | None = Field(default=None, max_length=120)


class MemberUpdateIn(BaseModel):
    role_codes: list[str] | None = None
    branch_ids: list[uuid.UUID] | None = None
    all_branches: bool | None = None
    status: str | None = None
    designation: str | None = Field(default=None, max_length=120)


class RoleIn(BaseModel):
    code: str | None = Field(default=None, max_length=40)
    name: str = Field(max_length=80)
    description: str | None = Field(default=None, max_length=300)
    permissions: list[str]


@router.get("/users")
def list_users(ctx: RequestContext = Depends(require_permission("users.view"))):
    return {"success": True, "data": service.list_members(ctx)}


@router.get("/users/invitations")
def list_invitations(ctx: RequestContext = Depends(require_permission("users.view"))):
    return {"success": True, "data": service.list_invitations(ctx)}


@router.post("/users/invitations", status_code=201)
def invite(body: InviteIn, ctx: RequestContext = Depends(require_permission("users.invite"))):
    result = service.invite(ctx, email=body.email, full_name=body.full_name, role_codes=body.role_codes,
                            branch_ids=body.branch_ids, all_branches=body.all_branches, designation=body.designation)
    result.pop("token", None)  # delivered by email only
    return {"success": True, "data": result}


@router.delete("/users/invitations/{invitation_id}")
def revoke_invitation(invitation_id: uuid.UUID, ctx: RequestContext = Depends(require_permission("users.invite"))):
    service.revoke_invitation(ctx, invitation_id)
    return {"success": True}


@router.patch("/users/{membership_id}")
def update_user(membership_id: uuid.UUID, body: MemberUpdateIn, ctx: RequestContext = Depends(require_permission("users.manage"))):
    return {"success": True, "data": service.update_member(ctx, membership_id, **body.model_dump(exclude_unset=True))}


@router.get("/roles")
def list_roles(ctx: RequestContext = Depends(require_permission("roles.view"))):
    return {"success": True, "data": service.list_roles(ctx)}


@router.get("/permissions")
def list_permissions(ctx: RequestContext = Depends(require_permission("roles.view"))):
    return {"success": True, "data": service.list_permissions()}


@router.post("/roles", status_code=201)
def create_role(body: RoleIn, ctx: RequestContext = Depends(require_permission("roles.manage"))):
    return {"success": True, "data": service.save_role(ctx, role_id=None, code=body.code, name=body.name,
                                                       description=body.description, permissions=body.permissions)}


@router.put("/roles/{role_id}")
def update_role(role_id: uuid.UUID, body: RoleIn, ctx: RequestContext = Depends(require_permission("roles.manage"))):
    return {"success": True, "data": service.save_role(ctx, role_id=role_id, code=None, name=body.name,
                                                       description=body.description, permissions=body.permissions)}


@router.delete("/roles/{role_id}")
def delete_role(role_id: uuid.UUID, ctx: RequestContext = Depends(require_permission("roles.manage"))):
    service.delete_role(ctx, role_id)
    return {"success": True}
