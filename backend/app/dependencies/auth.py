"""FastAPI dependencies for authentication, tenant context and authorization.

Tenant context comes only from the verified access token and the session /
membership rows it points to. Any ``tenant_id`` in a body, query or header is
ignored. ``X-Branch-Id`` is accepted as a *request* to work in a branch and is
validated against the caller's branch memberships.
"""
from __future__ import annotations

import uuid
from typing import Callable

from fastapi import Depends, Request

from app.core.exceptions import FeatureNotAvailable, NotAuthenticated, PermissionDenied, TenantRequired
from app.core.tenancy import RequestContext, request_id_var
from app.modules.auth import service as auth_service
from app.modules.auth.service import READ_ONLY_ACTIONS, ClientInfo


def client_info(request: Request) -> ClientInfo:
    forwarded = request.headers.get("x-forwarded-for", "")
    ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else None)
    return ClientInfo(ip=ip, user_agent=request.headers.get("user-agent"), request_id=request_id_var.get())


def _bearer(request: Request) -> str | None:
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip() or None
    return None


def current_context(request: Request) -> RequestContext:
    cached = getattr(request.state, "auth_ctx", None)
    if cached is not None:
        return cached
    token = _bearer(request)
    if not token:
        raise NotAuthenticated("Sign in to continue.")
    branch_header = request.headers.get("x-branch-id")
    requested_branch = None
    if branch_header:
        try:
            requested_branch = uuid.UUID(branch_header)
        except ValueError:
            raise PermissionDenied("Invalid branch.", code="branch_denied")
    ctx = auth_service.authenticate(token, client_info(request), requested_branch=requested_branch)
    request.state.auth_ctx = ctx
    return ctx


def tenant_context(ctx: RequestContext = Depends(current_context)) -> RequestContext:
    if not ctx.has_tenant:
        raise TenantRequired("Choose a hospital workspace first.")
    return ctx


def require_permission(*codes: str, any_of: bool = False) -> Callable[..., RequestContext]:
    """Allow the request only if the caller holds the permission(s) in the current tenant."""

    def dependency(ctx: RequestContext = Depends(tenant_context)) -> RequestContext:
        check(ctx, *codes, any_of=any_of)
        return ctx

    return dependency


def check(ctx: RequestContext, *codes: str, any_of: bool = False) -> None:
    held = [c for c in codes if ctx.can(c)]
    if (any_of and not held) or (not any_of and len(held) != len(codes)):
        raise PermissionDenied("You do not have permission to do this.", details={"required": list(codes)})
    if ctx.read_only:
        writes = [c for c in codes if c.rsplit(".", 1)[-1] not in READ_ONLY_ACTIONS]
        if writes:
            raise PermissionDenied(
                "This hospital's workspace is read-only because the subscription is not active. "
                "You can still view and export records.", code="workspace_read_only")


def require_platform(*codes: str) -> Callable[..., RequestContext]:
    def dependency(ctx: RequestContext = Depends(current_context)) -> RequestContext:
        if not ctx.platform_role:
            raise PermissionDenied("Platform administrators only.")
        missing = [c for c in codes if c not in ctx.platform_permissions]
        if missing:
            raise PermissionDenied("You do not have permission to do this.", details={"required": missing})
        return ctx

    return dependency


def require_feature(feature_code: str) -> Callable[..., RequestContext]:
    from app.modules.subscriptions.entitlements import feature_enabled

    def dependency(ctx: RequestContext = Depends(tenant_context)) -> RequestContext:
        if not feature_enabled(ctx.tenant_id, feature_code):
            raise FeatureNotAvailable("This feature is not included in your hospital's plan.", details={"feature": feature_code})
        return ctx

    return dependency
