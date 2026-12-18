"""Idempotent seeding of platform catalogues.

Used by migration 0003 and by ``python -m app.cli sync-catalog`` after the
permission catalogue or plan defaults change. Runs as the schema owner (or a
platform-context session); every statement is an upsert.

Plan prices are placeholders for development. The product owner sets real
prices in the Super Admin portal before launch.
"""
from __future__ import annotations

import json
from decimal import Decimal

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.permissions import PERMISSIONS, ROLE_TEMPLATES

FEATURES = [
    ("adult_echo", "Adult Echo", True),
    ("fetal_echo", "Fetal Echo", True),
    ("pediatric_echo", "Pediatric Echo", True),
    ("pdf_reports", "PDF report generation", True),
    ("custom_branding", "Custom branding", False),
    ("multi_branch", "Multiple branches", False),
    ("patient_portal", "Patient portal", False),
    ("referral_portal", "Referral doctor portal", False),
    ("advanced_analytics", "Advanced analytics", False),
    ("patient_billing", "Patient billing", True),
    ("api_access", "API access", False),
    ("priority_support", "Priority support", False),
    ("sms_notifications", "SMS notifications", False),
    ("whatsapp_notifications", "WhatsApp notifications", False),
    ("dicom", "DICOM files", False),
    ("ai_module", "AI module", False),
]

_CORE = {"adult_echo", "fetal_echo", "pediatric_echo", "pdf_reports", "patient_billing"}

# code, name, monthly, yearly, trial_days, branches, doctors, staff, patients, scans/month, storage MB, features
PLANS = [
    ("free_trial", "Free Trial", "0", "0", 30, 1, 2, 3, 500, 100, 2048, _CORE),
    ("basic", "Basic", "2999", "29990", 0, 1, 3, 5, None, 300, 10240, _CORE),
    ("professional", "Professional", "7999", "79990", 0, 3, 10, 25, None, 1500, 51200,
     _CORE | {"custom_branding", "multi_branch", "referral_portal", "advanced_analytics", "sms_notifications"}),
    ("enterprise", "Enterprise", "19999", "199990", 0, None, None, None, None, None, 512000,
     {code for code, _, _ in FEATURES} - {"ai_module"}),
    ("custom", "Custom", "0", "0", 0, None, None, None, None, None, None, _CORE),
]


def sync_catalog(conn: Connection) -> dict[str, int]:
    for p in PERMISSIONS:
        conn.execute(
            text("""
                INSERT INTO permissions (code, module, action, scope, description)
                VALUES (:code, :module, :action, :scope, :description)
                ON CONFLICT (code) DO UPDATE SET module = EXCLUDED.module, action = EXCLUDED.action,
                    scope = EXCLUDED.scope, description = EXCLUDED.description
            """),
            {"code": p.code, "module": p.module, "action": p.action, "scope": p.scope, "description": p.description},
        )

    for role in ROLE_TEMPLATES:
        role_id = conn.execute(
            text("SELECT id FROM roles WHERE tenant_id IS NULL AND code = :code"), {"code": role.code}
        ).scalar()
        if role_id is None:
            role_id = conn.execute(
                text("""
                    INSERT INTO roles (tenant_id, code, name, description, is_system, legacy_role)
                    VALUES (NULL, :code, :name, :description, true, :legacy) RETURNING id
                """),
                {"code": role.code, "name": role.name, "description": role.description, "legacy": role.legacy_role},
            ).scalar()
        else:
            conn.execute(
                text("UPDATE roles SET name = :name, description = :description, legacy_role = :legacy WHERE id = :id"),
                {"id": role_id, "name": role.name, "description": role.description, "legacy": role.legacy_role},
            )
        conn.execute(text("DELETE FROM role_permissions WHERE role_id = :id"), {"id": role_id})
        for code in sorted(role.permissions):
            conn.execute(
                text("INSERT INTO role_permissions (role_id, permission_code, tenant_id) VALUES (:id, :code, NULL)"),
                {"id": role_id, "code": code},
            )

    for code, name, default in FEATURES:
        conn.execute(
            text("""
                INSERT INTO feature_flags (code, name, default_enabled) VALUES (:code, :name, :default)
                ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
            """),
            {"code": code, "name": name, "default": default},
        )

    for order, (code, name, monthly, yearly, trial, branches, doctors, staff, patients, scans, storage, features) in enumerate(PLANS):
        plan_id = conn.execute(
            text("""
                INSERT INTO subscription_plans (code, name, description, monthly_price, yearly_price, trial_days,
                    max_branches, max_doctors, max_staff, max_patients, max_monthly_scans, max_storage_mb, sort_order)
                VALUES (:code, :name, :description, :monthly, :yearly, :trial, :branches, :doctors, :staff,
                    :patients, :scans, :storage, :order)
                ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
                RETURNING id
            """),
            {"code": code, "name": name, "description": "Placeholder pricing - confirm before launch.",
             "monthly": Decimal(monthly), "yearly": Decimal(yearly), "trial": trial, "branches": branches,
             "doctors": doctors, "staff": staff, "patients": patients, "scans": scans, "storage": storage,
             "order": order},
        ).scalar()
        for feature_code, _, _ in FEATURES:
            conn.execute(
                text("""
                    INSERT INTO plan_features (plan_id, feature_code, enabled) VALUES (:plan, :feature, :enabled)
                    ON CONFLICT (plan_id, feature_code) DO NOTHING
                """),
                {"plan": plan_id, "feature": feature_code, "enabled": feature_code in features},
            )

    defaults = [
        ("staff_invitation", "email", "You're invited to {{hospital_name}} on Echo AI",
         "Hello {{name}},\n\n{{inviter}} invited you to join {{hospital_name}}.\nAccept: {{link}}\n\nThis link expires in 7 days."),
        ("password_reset", "email", "Reset your Echo AI password",
         "Use this link to reset your password: {{link}}\nIt expires in 30 minutes. If you did not ask for it, ignore this email."),
        ("email_verification", "email", "Verify your email", "Confirm your email address: {{link}}"),
        ("appointment_confirmation", "sms", None, "{{hospital_name}}: appointment on {{date}} at {{time}}. Token {{token}}."),
        ("appointment_reminder", "sms", None, "{{hospital_name}}: reminder - appointment tomorrow at {{time}}."),
        ("report_available", "sms", None, "{{hospital_name}}: your report is ready. Collect it or sign in to the patient portal."),
        ("subscription_expiry", "email", "Your Echo AI subscription expires on {{date}}",
         "Renew before {{date}} to avoid interruption. Your data is never deleted when a subscription lapses."),
        ("storage_limit_warning", "email", "Storage is {{percent}}% full", "Your hospital has used {{percent}}% of its storage."),
        ("security_alert", "email", "New sign-in to your Echo AI account", "A new sign-in from {{device}} at {{time}}."),
    ]
    for event, channel, subject, body in defaults:
        conn.execute(
            text("""
                INSERT INTO notification_templates (tenant_id, event_code, channel, subject, body)
                SELECT NULL, :event, :channel, :subject, :body
                WHERE NOT EXISTS (SELECT 1 FROM notification_templates
                                  WHERE tenant_id IS NULL AND event_code = :event AND channel = :channel)
            """),
            {"event": event, "channel": channel, "subject": subject, "body": body},
        )
    conn.execute(
        text("""
            INSERT INTO platform_settings (key, value) VALUES ('numbering_defaults', CAST(:value AS jsonb))
            ON CONFLICT (key) DO NOTHING
        """),
        {"value": json.dumps({"patient": "SEC", "visit": "VIS", "scan": "SCN", "report": "RPT",
                              "invoice": "INV", "receipt": "RCP", "appointment": "APT"})},
    )
    return {"permissions": len(PERMISSIONS), "roles": len(ROLE_TEMPLATES), "features": len(FEATURES), "plans": len(PLANS)}
