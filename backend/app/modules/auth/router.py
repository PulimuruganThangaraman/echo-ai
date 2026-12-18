"""/api/v1/auth endpoints."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.tenancy import RequestContext
from app.dependencies.auth import client_info, current_context
from app.middleware.request_context import verify_csrf
from app.modules.auth import service
from app.modules.auth.service import AuthResult

router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_COOKIE = "echoai_refresh"
COOKIE_PATH = "/api/v1/auth"


def _set_refresh_cookie(response: Response, token: str | None) -> None:
    if not token:
        return
    s = get_settings()
    response.set_cookie(REFRESH_COOKIE, token, max_age=s.refresh_token_expire_days * 86400, httponly=True,
                        secure=s.cookie_secure, samesite=s.cookie_samesite, path=COOKIE_PATH, domain=s.cookie_domain)


def _clear_refresh_cookie(response: Response) -> None:
    s = get_settings()
    response.delete_cookie(REFRESH_COOKIE, path=COOKIE_PATH, domain=s.cookie_domain, secure=s.cookie_secure,
                           httponly=True, samesite=s.cookie_samesite)


def _respond(response: Response, result: AuthResult) -> dict:
    _set_refresh_cookie(response, result.refresh_token)
    return {"success": True, "data": result.body()}


class LoginIn(BaseModel):
    email: str | None = Field(default=None, max_length=254)
    user_name: str | None = Field(default=None, max_length=254)
    password: str = Field(max_length=256)
    mfa_code: str | None = Field(default=None, max_length=10)


class TenantIn(BaseModel):
    tenant_id: uuid.UUID


class BranchIn(BaseModel):
    branch_id: uuid.UUID


class EmailIn(BaseModel):
    email: str = Field(max_length=254)


class ResetIn(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(max_length=256)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(max_length=256)
    new_password: str = Field(max_length=256)


class TokenIn(BaseModel):
    token: str = Field(max_length=200)


class AcceptInvitationIn(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(max_length=256)
    full_name: str | None = Field(default=None, max_length=200)


class CodeIn(BaseModel):
    code: str = Field(max_length=10)


class MfaDisableIn(BaseModel):
    password: str = Field(max_length=256)
    code: str = Field(max_length=10)


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response):
    result = service.login(body.email or body.user_name or "", body.password, client_info(request), body.mfa_code)
    return _respond(response, result)


@router.post("/refresh")
def refresh(request: Request, response: Response):
    verify_csrf(request)
    try:
        result = service.refresh(request.cookies.get(REFRESH_COOKIE), client_info(request))
    except Exception:
        _clear_refresh_cookie(response)
        raise
    return _respond(response, result)


@router.post("/logout")
def logout(request: Request, response: Response):
    verify_csrf(request)
    try:
        ctx = current_context(request)
        service.logout(ctx, client_info(request))
    except Exception:
        service.logout_by_refresh(request.cookies.get(REFRESH_COOKIE), client_info(request))
    _clear_refresh_cookie(response)
    return {"success": True}


@router.post("/logout-all")
def logout_all(request: Request, response: Response, ctx: RequestContext = Depends(current_context)):
    count = service.logout(ctx, client_info(request), everywhere=True)
    _clear_refresh_cookie(response)
    return {"success": True, "data": {"sessions_ended": count}}


@router.get("/me")
def me(ctx: RequestContext = Depends(current_context)):
    from app.database.session import DbContext, db_session
    from app.modules.auth.models import User

    with db_session(DbContext(user_id=ctx.user_id, tenant_id=ctx.tenant_id)) as db:
        user = db.get(User, ctx.user_id)
        workspace = service.workspace_dict(db, ctx)
        workspaces = service.list_workspaces(db, ctx.user_id)
        return {"success": True, "data": {"user": service._user_dict(user), "workspace": workspace, "workspaces": workspaces,
                                          "platform_permissions": sorted(ctx.platform_permissions)}}


@router.get("/workspaces")
def workspaces(ctx: RequestContext = Depends(current_context)):
    from app.database.session import DbContext, db_session

    with db_session(DbContext(user_id=ctx.user_id)) as db:
        return {"success": True, "data": service.list_workspaces(db, ctx.user_id)}


@router.post("/switch-workspace")
def switch_workspace(body: TenantIn, request: Request, response: Response, ctx: RequestContext = Depends(current_context)):
    return _respond(response, service.switch_workspace(ctx, body.tenant_id, client_info(request)))


@router.post("/switch-branch")
def switch_branch(body: BranchIn, request: Request, response: Response, ctx: RequestContext = Depends(current_context)):
    return _respond(response, service.switch_branch(ctx, body.branch_id, client_info(request)))


@router.post("/forgot-password")
def forgot_password(body: EmailIn, request: Request):
    service.forgot_password(body.email, client_info(request))
    return {"success": True, "message": "If that account exists, a reset link has been sent."}


@router.post("/reset-password")
def reset_password(body: ResetIn, request: Request):
    service.reset_password(body.token, body.password, client_info(request))
    return {"success": True, "message": "Password updated. Sign in with your new password."}


@router.post("/change-password")
def change_password(body: ChangePasswordIn, request: Request, ctx: RequestContext = Depends(current_context)):
    service.change_password(ctx, body.current_password, body.new_password, client_info(request))
    return {"success": True}


@router.post("/verify-email/request")
def request_verification(ctx: RequestContext = Depends(current_context)):
    service.request_email_verification(ctx)
    return {"success": True}


@router.post("/verify-email")
def verify_email(body: TokenIn):
    service.verify_email(body.token)
    return {"success": True}


@router.get("/invitations/{token}")
def invitation(token: str):
    return {"success": True, "data": service.invitation_info(token)}


@router.post("/invitations/accept")
def accept_invitation(body: AcceptInvitationIn, request: Request, response: Response):
    return _respond(response, service.accept_invitation(body.token, body.full_name, body.password, client_info(request)))


@router.post("/mfa/setup")
def mfa_setup(ctx: RequestContext = Depends(current_context)):
    return {"success": True, "data": service.mfa_setup(ctx)}


@router.post("/mfa/enable")
def mfa_enable(body: CodeIn, ctx: RequestContext = Depends(current_context)):
    service.mfa_enable(ctx, body.code)
    return {"success": True}


@router.post("/mfa/disable")
def mfa_disable(body: MfaDisableIn, ctx: RequestContext = Depends(current_context)):
    service.mfa_disable(ctx, body.password, body.code)
    return {"success": True}


@router.get("/sessions")
def sessions(ctx: RequestContext = Depends(current_context)):
    return {"success": True, "data": service.list_sessions(ctx)}


@router.delete("/sessions/{session_id}")
def revoke_session(session_id: uuid.UUID, ctx: RequestContext = Depends(current_context)):
    service.revoke_session(ctx, session_id)
    return {"success": True}


@router.get("/login-history")
def history(ctx: RequestContext = Depends(current_context)):
    return {"success": True, "data": service.login_history(ctx)}
