"""Request-scoped identity and tenant context.

A :class:`RequestContext` is only ever built from a verified access token and
the database rows it points to (session, membership, tenant). Nothing in it is
taken from the request body, query string or headers.
"""
from __future__ import annotations

import uuid
from contextvars import ContextVar
from dataclasses import dataclass, field


@dataclass(frozen=True)
class RequestContext:
    user_id: uuid.UUID
    session_id: uuid.UUID
    email: str = ""
    full_name: str = ""
    tenant_id: uuid.UUID | None = None
    membership_id: uuid.UUID | None = None
    branch_id: uuid.UUID | None = None
    allowed_branch_ids: frozenset[uuid.UUID] = field(default_factory=frozenset)
    all_branches: bool = False
    role_codes: frozenset[str] = field(default_factory=frozenset)
    permissions: frozenset[str] = field(default_factory=frozenset)
    platform_role: str | None = None
    platform_permissions: frozenset[str] = field(default_factory=frozenset)
    tenant_status: str | None = None
    subscription_status: str | None = None
    read_only: bool = False
    legacy_role: str = ""
    ip: str | None = None
    user_agent: str | None = None
    request_id: str | None = None

    @property
    def has_tenant(self) -> bool:
        return self.tenant_id is not None and self.membership_id is not None

    def can(self, permission: str) -> bool:
        return permission in self.permissions or permission in self.platform_permissions

    def can_access_branch(self, branch_id: uuid.UUID | None) -> bool:
        if branch_id is None:
            return True
        return self.all_branches or branch_id in self.allowed_branch_ids


# Correlation id for logs and audit rows; set by the request-context middleware.
request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)
