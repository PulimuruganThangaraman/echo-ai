"""Permission catalogue and default role templates.

Permission codes follow ``<module>.<action>``. The catalogue is seeded into the
``permissions`` table by migration and onboarding; default roles are copied
into each tenant at onboarding so hospital admins can edit their own copies
without affecting other tenants.
"""
from __future__ import annotations

from dataclasses import dataclass

# --------------------------------------------------------------------------
# Catalogue
# --------------------------------------------------------------------------
_TENANT_MODULES: dict[str, list[str]] = {
    "patients": ["view", "create", "update", "archive", "restore", "export", "merge", "view_sensitive"],
    "appointments": ["view", "create", "update", "cancel"],
    "visits": ["view", "create", "update", "archive"],
    "scans": ["view", "create", "update", "review", "approve", "archive"],
    "reports": ["view", "create", "update", "approve", "reject", "sign", "release", "amend", "print", "download", "share", "archive"],
    "files": ["view", "upload", "download", "archive"],
    "referrals": ["view", "create", "update", "archive"],
    "doctors": ["view", "create", "update", "archive"],
    "branches": ["view", "create", "update", "archive"],
    "departments": ["view", "create", "update", "archive"],
    "users": ["view", "invite", "manage"],
    "roles": ["view", "manage"],
    "billing": ["view", "create", "manage", "refund", "export"],
    "analytics": ["view", "export"],
    "audit": ["view", "export"],
    "settings": ["view", "manage"],
    "templates": ["view", "manage"],
    "notifications": ["view", "manage"],
    "subscription": ["view", "manage"],
    "support": ["view", "create", "grant_access"],
}

_PLATFORM_MODULES: dict[str, list[str]] = {
    "platform.dashboard": ["view"],
    "platform.tenants": ["view", "create", "update", "suspend", "archive", "impersonate_support"],
    "platform.subscriptions": ["view", "manage"],
    "platform.plans": ["view", "manage"],
    "platform.features": ["view", "manage"],
    "platform.billing": ["view", "manage"],
    "platform.audit": ["view", "export"],
    "platform.support": ["view", "manage"],
    "platform.settings": ["view", "manage"],
    "platform.monitoring": ["view"],
}


@dataclass(frozen=True)
class PermissionDef:
    code: str
    module: str
    action: str
    scope: str  # tenant | platform

    @property
    def description(self) -> str:
        return f"{self.action.replace('_', ' ').capitalize()} {self.module.replace('platform.', '').replace('_', ' ')}"


def _build_catalogue() -> list[PermissionDef]:
    items = []
    for module, actions in _TENANT_MODULES.items():
        for action in actions:
            items.append(PermissionDef(f"{module}.{action}", module, action, "tenant"))
    for module, actions in _PLATFORM_MODULES.items():
        for action in actions:
            items.append(PermissionDef(f"{module}.{action}", module, action, "platform"))
    return items


PERMISSIONS: list[PermissionDef] = _build_catalogue()
PERMISSION_CODES: frozenset[str] = frozenset(p.code for p in PERMISSIONS)
TENANT_PERMISSION_CODES: frozenset[str] = frozenset(p.code for p in PERMISSIONS if p.scope == "tenant")
PLATFORM_PERMISSION_CODES: frozenset[str] = frozenset(p.code for p in PERMISSIONS if p.scope == "platform")


def _all(module: str) -> set[str]:
    return {f"{module}.{a}" for a in _TENANT_MODULES[module]}


def _pick(module: str, *actions: str) -> set[str]:
    codes = {f"{module}.{a}" for a in actions}
    unknown = codes - PERMISSION_CODES
    if unknown:
        raise ValueError(f"Unknown permission codes: {sorted(unknown)}")
    return codes


# --------------------------------------------------------------------------
# Default tenant roles
# --------------------------------------------------------------------------
@dataclass(frozen=True)
class RoleTemplate:
    code: str
    name: str
    description: str
    permissions: frozenset[str]
    legacy_role: str  # role string the existing UI understands


_CLINICAL_READ = (
    _pick("patients", "view") | _pick("visits", "view") | _pick("scans", "view") | _pick("reports", "view")
    | _pick("files", "view", "download") | _pick("referrals", "view") | _pick("doctors", "view")
    | _pick("appointments", "view") | _pick("templates", "view") | _pick("notifications", "view")
    | _pick("settings", "view") | _pick("branches", "view") | _pick("departments", "view")
)

ROLE_TEMPLATES: list[RoleTemplate] = [
    RoleTemplate(
        "hospital_admin", "Hospital Admin", "Full control of this hospital's workspace.",
        frozenset(TENANT_PERMISSION_CODES), "Founder",
    ),
    RoleTemplate(
        "branch_admin", "Branch Admin", "Manages staff, appointments and settings for assigned branches.",
        frozenset(
            _CLINICAL_READ | _all("appointments") | _pick("patients", "create", "update", "export")
            | _pick("visits", "create", "update") | _pick("users", "view", "invite") | _pick("roles", "view")
            | _pick("branches", "update") | _pick("doctors", "create", "update") | _pick("referrals", "create", "update")
            | _pick("analytics", "view", "export") | _pick("billing", "view", "create", "manage")
            | _pick("audit", "view") | _pick("support", "view", "create") | _pick("reports", "print", "download")
        ),
        "Founder",
    ),
    RoleTemplate(
        "doctor", "Doctor / Cardiologist", "Reviews scans, approves and signs reports.",
        frozenset(
            _CLINICAL_READ | _pick("patients", "create", "update", "view_sensitive")
            | _pick("visits", "create", "update") | _pick("scans", "create", "update", "review", "approve")
            | _pick("reports", "create", "update", "approve", "reject", "sign", "release", "amend", "print", "download", "share")
            | _pick("files", "upload") | _pick("referrals", "create", "update") | _pick("templates", "manage")
            | _pick("analytics", "view") | _pick("appointments", "create", "update")
        ),
        "Doctor",
    ),
    RoleTemplate(
        "technician", "Echo Technician", "Records scans and measurements and uploads images.",
        frozenset(
            _CLINICAL_READ | _pick("scans", "create", "update") | _pick("reports", "create", "update", "print")
            | _pick("files", "upload") | _pick("visits", "update") | _pick("patients", "update")
        ),
        "Clinician",
    ),
    RoleTemplate(
        "receptionist", "Receptionist", "Registers patients and manages appointments and visits.",
        frozenset(
            _pick("patients", "view", "create", "update") | _pick("appointments", "view", "create", "update", "cancel")
            | _pick("visits", "view", "create", "update") | _pick("referrals", "view", "create", "update")
            | _pick("doctors", "view") | _pick("branches", "view") | _pick("notifications", "view")
            | _pick("settings", "view") | _pick("billing", "view", "create")
        ),
        "Front desk assistant",
    ),
    RoleTemplate(
        "billing_executive", "Billing Executive", "Raises invoices and records payments.",
        frozenset(
            _pick("patients", "view") | _pick("visits", "view") | _all("billing") | _pick("analytics", "view")
            | _pick("notifications", "view") | _pick("branches", "view") | _pick("settings", "view")
        ),
        "Front desk assistant",
    ),
    RoleTemplate(
        "referral_doctor", "Referral Doctor", "Views released reports of patients they referred.",
        frozenset(_pick("reports", "view", "download") | _pick("patients", "view") | _pick("notifications", "view")),
        "Clinician",
    ),
    RoleTemplate(
        "patient", "Patient", "Views their own released reports and appointments.",
        frozenset(_pick("reports", "view", "download") | _pick("appointments", "view") | _pick("notifications", "view")),
        "Front desk assistant",
    ),
    RoleTemplate(
        "auditor", "Read-Only Auditor", "Reads records and the audit trail; cannot change anything.",
        frozenset(_CLINICAL_READ | _pick("audit", "view", "export") | _pick("analytics", "view") | _pick("billing", "view")
                  | _pick("users", "view") | _pick("roles", "view")),
        "Clinician",
    ),
]

ROLE_TEMPLATES_BY_CODE = {r.code: r for r in ROLE_TEMPLATES}

# Roles whose holders only see records linked to them (object-level rules).
RESTRICTED_SCOPE_ROLES = frozenset({"referral_doctor", "patient"})

# --------------------------------------------------------------------------
# Platform roles (stored on users.platform_role)
# --------------------------------------------------------------------------
PLATFORM_ROLES: dict[str, frozenset[str]] = {
    "super_admin": frozenset(PLATFORM_PERMISSION_CODES),
    "support_admin": frozenset({
        "platform.dashboard.view", "platform.tenants.view", "platform.subscriptions.view",
        "platform.support.view", "platform.support.manage", "platform.monitoring.view",
        "platform.audit.view",
    }),
}


def legacy_role_for(role_codes: list[str]) -> str:
    """Pick the role string the existing UI uses to show or hide clinical screens."""
    order = ["hospital_admin", "branch_admin", "doctor", "technician", "auditor", "referral_doctor",
             "receptionist", "billing_executive", "patient"]
    for code in order:
        if code in role_codes:
            return ROLE_TEMPLATES_BY_CODE[code].legacy_role
    return "Front desk assistant"
