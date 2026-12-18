"""Row-level security, application role, append-only audit and usage counters.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-17

Security model
--------------
* The application connects through ``echoai_app`` (NOBYPASSRLS, not the table
  owner). Every tenant-owned table has RLS ENABLED and FORCED, with a policy
  that only exposes rows whose ``tenant_id`` equals the transaction-local
  ``app.tenant_id`` setting. If that setting is missing, no rows match.
* Global tables (users, sessions, tokens, plans, ...) have RLS enabled with
  narrower policies keyed on ``app.user_id`` or ``app.platform``.
* ``app.platform = 'on'`` is only set by the API after verifying a platform
  administrator's token. It grants access to platform tables and tenant
  metadata, never to clinical tables (patients, visits, scans, reports, files).
* Audit, security-event and login-history rows cannot be updated or deleted.
* Signed or released report content cannot be changed in place.
"""
from __future__ import annotations

import os
from typing import Sequence, Union

from alembic import op

revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

APP_ROLE = os.environ.get("DB_APP_ROLE", "echoai_app") or "echoai_app"

TENANT_TABLES = [
    "branches", "custom_options", "disclaimer_templates", "hospital_settings", "impression_templates",
    "lookup_options", "notifications", "numbering_sequences", "referral_institutes", "saved_queries",
    "service_catalog", "support_tickets", "tenant_branding", "tenant_domains", "tenant_feature_overrides",
    "tenant_subscriptions", "usage_counters", "user_invitations", "zscore_references", "departments",
    "migration_id_map", "migration_quarantine", "referral_doctors", "report_templates", "service_prices",
    "subscription_invoices", "support_access_grants", "support_messages", "subscription_payments",
    "tenant_memberships", "branch_memberships", "doctors", "membership_roles", "doctor_schedules", "patients",
    "appointments", "patient_contacts", "visits", "echo_scans", "patient_invoices", "fetal_echo_details",
    "fetal_echo_fetuses", "invoice_items", "medical_reports", "patient_payments", "scan_measurements",
    "scan_observations", "scan_reviews", "scan_versions", "stored_files", "patient_consents", "refunds",
    "report_share_tokens", "report_versions", "report_approvals", "report_signatures",
]

# Tenant tables a verified platform administrator may read and manage (no clinical data).
PLATFORM_VISIBLE_TENANT_TABLES = [
    "branches", "tenant_memberships", "membership_roles", "user_invitations", "tenant_subscriptions",
    "subscription_invoices", "subscription_payments", "usage_counters", "tenant_feature_overrides",
    "tenant_domains", "tenant_branding", "hospital_settings", "support_tickets", "support_messages",
    "support_access_grants", "numbering_sequences", "departments", "report_templates", "doctors",
]

USER_OWNED_TABLES = ["user_sessions", "refresh_tokens", "password_reset_tokens", "email_verification_tokens"]

CATALOG_TABLES = ["permissions", "subscription_plans", "plan_features", "feature_flags", "announcements"]

APPEND_ONLY_TABLES = ["audit_logs", "security_events", "login_history"]

USAGE_TRIGGERS = {
    "patients": "patients",
    "visits": "visits",
    "echo_scans": "scans",
    "medical_reports": "reports",
    "stored_files": "files",
    "branches": "branches",
    "doctors": "doctors",
    "tenant_memberships": "memberships",
}


def upgrade() -> None:
    # ------------------------------------------------------------------ helpers
    op.execute("""
        CREATE OR REPLACE FUNCTION app_current_tenant() RETURNS uuid
        LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

        CREATE OR REPLACE FUNCTION app_current_user() RETURNS uuid
        LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

        CREATE OR REPLACE FUNCTION app_is_platform() RETURNS boolean
        LANGUAGE sql STABLE AS $$ SELECT COALESCE(current_setting('app.platform', true), '') = 'on' $$;
    """)

    # --------------------------------------------------------- application role
    op.execute(f"""
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{APP_ROLE}') THEN
                CREATE ROLE "{APP_ROLE}" NOLOGIN NOBYPASSRLS;
            END IF;
            BEGIN
                EXECUTE format('GRANT %I TO %I', '{APP_ROLE}', current_user);
            EXCEPTION WHEN others THEN
                RAISE NOTICE 'Could not grant {APP_ROLE} to %: %', current_user, SQLERRM;
            END;
        END $$;
        GRANT USAGE ON SCHEMA public TO "{APP_ROLE}";
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "{APP_ROLE}";
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "{APP_ROLE}";
        REVOKE ALL ON alembic_version FROM "{APP_ROLE}";
        REVOKE UPDATE, DELETE ON audit_logs, security_events, login_history FROM "{APP_ROLE}";
        REVOKE INSERT, UPDATE, DELETE ON permissions FROM "{APP_ROLE}";
        GRANT EXECUTE ON FUNCTION app_current_tenant(), app_current_user(), app_is_platform() TO "{APP_ROLE}";
    """)

    # ------------------------------------------------------- tenant isolation
    for table in TENANT_TABLES:
        op.execute(f"""
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            ALTER TABLE {table} FORCE ROW LEVEL SECURITY;
            CREATE POLICY tenant_isolation ON {table}
                USING (tenant_id = app_current_tenant())
                WITH CHECK (tenant_id = app_current_tenant());
        """)
    for table in PLATFORM_VISIBLE_TENANT_TABLES:
        op.execute(f"""
            CREATE POLICY platform_access ON {table}
                USING (app_is_platform()) WITH CHECK (app_is_platform());
        """)

    # A user can list their own memberships across tenants (workspace picker).
    op.execute("""
        CREATE POLICY own_memberships ON tenant_memberships FOR SELECT
            USING (user_id = app_current_user());
    """)

    # ------------------------------------------------------------- tenants
    op.execute("""
        ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
        CREATE POLICY tenant_self_read ON tenants FOR SELECT
            USING (id = app_current_tenant()
                   OR id IN (SELECT tm.tenant_id FROM tenant_memberships tm WHERE tm.user_id = app_current_user()));
        CREATE POLICY tenant_self_update ON tenants FOR UPDATE
            USING (id = app_current_tenant()) WITH CHECK (id = app_current_tenant());
        CREATE POLICY platform_access ON tenants
            USING (app_is_platform()) WITH CHECK (app_is_platform());
    """)

    # ---------------------------------------------------------------- users
    op.execute("""
        ALTER TABLE users ENABLE ROW LEVEL SECURITY;
        CREATE POLICY user_visible ON users FOR SELECT
            USING (id = app_current_user()
                   OR app_is_platform()
                   OR EXISTS (SELECT 1 FROM tenant_memberships tm
                              WHERE tm.user_id = users.id AND tm.tenant_id = app_current_tenant()));
        CREATE POLICY user_insert ON users FOR INSERT WITH CHECK (true);
        CREATE POLICY user_update ON users FOR UPDATE
            USING (id = app_current_user()
                   OR app_is_platform()
                   OR EXISTS (SELECT 1 FROM tenant_memberships tm
                              WHERE tm.user_id = users.id AND tm.tenant_id = app_current_tenant()))
            WITH CHECK (true);

        -- Pre-authentication lookup: the only way to find a user without an identity context.
        CREATE OR REPLACE FUNCTION auth_lookup_login(p_login text) RETURNS uuid
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
            SELECT id FROM users
            WHERE lower(email) = lower(trim(p_login)) OR lower(user_name) = lower(trim(p_login))
            ORDER BY (lower(email) = lower(trim(p_login))) DESC
            LIMIT 1
        $$;
        REVOKE ALL ON FUNCTION auth_lookup_login(text) FROM PUBLIC;
    """)
    op.execute(f'GRANT EXECUTE ON FUNCTION auth_lookup_login(text) TO "{APP_ROLE}";')

    for table in USER_OWNED_TABLES:
        op.execute(f"""
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY own_rows ON {table}
                USING (user_id = app_current_user()) WITH CHECK (user_id = app_current_user());
        """)
    op.execute("CREATE POLICY platform_read ON user_sessions FOR SELECT USING (app_is_platform());")

    # ------------------------------------------------------- roles & catalogs
    op.execute("""
        ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
        CREATE POLICY roles_read ON roles FOR SELECT
            USING (tenant_id IS NULL OR tenant_id = app_current_tenant() OR app_is_platform());
        CREATE POLICY roles_write ON roles
            USING (tenant_id = app_current_tenant() OR app_is_platform())
            WITH CHECK (tenant_id = app_current_tenant() OR app_is_platform());

        ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
        CREATE POLICY role_permissions_read ON role_permissions FOR SELECT
            USING (tenant_id IS NULL OR tenant_id = app_current_tenant() OR app_is_platform());
        CREATE POLICY role_permissions_write ON role_permissions
            USING (tenant_id = app_current_tenant() OR app_is_platform())
            WITH CHECK (tenant_id = app_current_tenant() OR app_is_platform());

        ALTER TABLE notification_templates ENABLE ROW LEVEL SECURITY;
        CREATE POLICY templates_read ON notification_templates FOR SELECT
            USING (tenant_id IS NULL OR tenant_id = app_current_tenant() OR app_is_platform());
        CREATE POLICY templates_write ON notification_templates
            USING (tenant_id = app_current_tenant() OR app_is_platform())
            WITH CHECK (tenant_id = app_current_tenant() OR app_is_platform());
    """)
    for table in CATALOG_TABLES:
        op.execute(f"""
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY catalog_read ON {table} FOR SELECT USING (true);
            CREATE POLICY catalog_write ON {table} USING (app_is_platform()) WITH CHECK (app_is_platform());
        """)
    for table in ["payment_webhook_events", "platform_settings", "migration_runs"]:
        op.execute(f"""
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY platform_only ON {table} USING (app_is_platform()) WITH CHECK (app_is_platform());
        """)
    op.execute("""
        ALTER TABLE background_jobs ENABLE ROW LEVEL SECURITY;
        CREATE POLICY jobs_access ON background_jobs
            USING (tenant_id = app_current_tenant() OR app_is_platform())
            WITH CHECK (tenant_id = app_current_tenant() OR app_is_platform());
    """)

    # ------------------------------------------------- append-only audit data
    op.execute("""
        ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
        CREATE POLICY audit_insert ON audit_logs FOR INSERT
            WITH CHECK (tenant_id IS NULL OR tenant_id = app_current_tenant() OR app_is_platform());
        CREATE POLICY audit_read ON audit_logs FOR SELECT
            USING (tenant_id = app_current_tenant() OR (tenant_id IS NULL AND app_is_platform()));

        ALTER TABLE security_events ENABLE ROW LEVEL SECURITY;
        CREATE POLICY security_insert ON security_events FOR INSERT WITH CHECK (true);
        CREATE POLICY security_read ON security_events FOR SELECT
            USING (tenant_id = app_current_tenant() OR app_is_platform());

        ALTER TABLE login_history ENABLE ROW LEVEL SECURITY;
        CREATE POLICY login_insert ON login_history FOR INSERT WITH CHECK (true);
        CREATE POLICY login_read ON login_history FOR SELECT
            USING (user_id = app_current_user() OR tenant_id = app_current_tenant() OR app_is_platform());

        CREATE OR REPLACE FUNCTION app_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
        END $$;
    """)
    for table in APPEND_ONLY_TABLES:
        op.execute(f"""
            CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table}
                FOR EACH ROW EXECUTE FUNCTION app_reject_change();
        """)

    # ------------------------------------------------- report immutability
    op.execute("""
        CREATE OR REPLACE FUNCTION app_protect_report_version() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.is_locked THEN
                RAISE EXCEPTION 'Report version % is locked; create an amendment instead', OLD.version_number
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
        END $$;
        CREATE TRIGGER report_versions_locked BEFORE UPDATE OR DELETE ON report_versions
            FOR EACH ROW EXECUTE FUNCTION app_protect_report_version();

        CREATE OR REPLACE FUNCTION app_protect_signed_report() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.status IN ('signed', 'released') AND NEW.status NOT IN ('amended', 'cancelled')
               AND (NEW.findings IS DISTINCT FROM OLD.findings
                    OR NEW.conclusion IS DISTINCT FROM OLD.conclusion
                    OR NEW.data IS DISTINCT FROM OLD.data
                    OR NEW.report_title IS DISTINCT FROM OLD.report_title) THEN
                RAISE EXCEPTION 'Signed report % cannot be edited; create an amendment', OLD.report_code
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            RETURN NEW;
        END $$;
        CREATE TRIGGER medical_reports_signed_immutable BEFORE UPDATE ON medical_reports
            FOR EACH ROW EXECUTE FUNCTION app_protect_signed_report();
    """)

    # ------------------------------------------------------- usage counters
    op.execute("""
        CREATE OR REPLACE FUNCTION app_bump_usage(p_tenant uuid, p_metric text, p_period text, p_delta bigint)
        RETURNS void LANGUAGE sql AS $$
            INSERT INTO usage_counters (tenant_id, metric, period, value, updated_at)
            VALUES (p_tenant, p_metric, p_period, p_delta, now())
            ON CONFLICT (tenant_id, metric, period)
            DO UPDATE SET value = usage_counters.value + EXCLUDED.value, updated_at = now();
        $$;

        CREATE OR REPLACE FUNCTION app_track_usage() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE
            metric text := TG_ARGV[0];
            rec record;
            delta bigint;
        BEGIN
            IF TG_OP = 'INSERT' THEN rec := NEW; delta := 1;
            ELSIF TG_OP = 'DELETE' THEN rec := OLD; delta := -1;
            ELSE RETURN NULL;
            END IF;
            PERFORM app_bump_usage(rec.tenant_id, metric, 'total', delta);
            IF TG_TABLE_NAME = 'echo_scans' THEN
                PERFORM app_bump_usage(rec.tenant_id, 'scans_' || lower(replace(rec.scan_type, ' ', '_')), 'total', delta);
                PERFORM app_bump_usage(rec.tenant_id, 'scans', to_char(rec.scan_date AT TIME ZONE 'UTC', 'YYYY-MM'), delta);
            ELSIF TG_TABLE_NAME = 'stored_files' THEN
                PERFORM app_bump_usage(rec.tenant_id, 'storage_bytes', 'total', delta * rec.size_bytes);
            ELSIF TG_TABLE_NAME = 'patients' THEN
                PERFORM app_bump_usage(rec.tenant_id, 'patients', to_char(rec.created_at AT TIME ZONE 'UTC', 'YYYY-MM'), delta);
            END IF;
            RETURN NULL;
        END $$;
    """)
    for table, metric in USAGE_TRIGGERS.items():
        op.execute(f"""
            CREATE TRIGGER {table}_usage AFTER INSERT OR DELETE ON {table}
                FOR EACH ROW EXECUTE FUNCTION app_track_usage('{metric}');
        """)

    # Future tables created by later migrations get the same base privileges.
    op.execute(f"""
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "{APP_ROLE}";
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO "{APP_ROLE}";
    """)


def downgrade() -> None:
    for table in USAGE_TRIGGERS:
        op.execute(f"DROP TRIGGER IF EXISTS {table}_usage ON {table};")
    op.execute("DROP FUNCTION IF EXISTS app_track_usage(); DROP FUNCTION IF EXISTS app_bump_usage(uuid, text, text, bigint);")
    op.execute("""
        DROP TRIGGER IF EXISTS medical_reports_signed_immutable ON medical_reports;
        DROP TRIGGER IF EXISTS report_versions_locked ON report_versions;
        DROP FUNCTION IF EXISTS app_protect_signed_report();
        DROP FUNCTION IF EXISTS app_protect_report_version();
    """)
    for table in APPEND_ONLY_TABLES:
        op.execute(f"DROP TRIGGER IF EXISTS {table}_append_only ON {table};")
    op.execute("DROP FUNCTION IF EXISTS app_reject_change();")

    all_tables = (
        TENANT_TABLES + USER_OWNED_TABLES + CATALOG_TABLES + APPEND_ONLY_TABLES
        + ["tenants", "users", "roles", "role_permissions", "notification_templates", "payment_webhook_events",
           "platform_settings", "migration_runs", "background_jobs"]
    )
    for table in all_tables:
        op.execute(f"""
            DO $$
            DECLARE pol record;
            BEGIN
                FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = '{table}' LOOP
                    EXECUTE format('DROP POLICY %I ON {table}', pol.policyname);
                END LOOP;
            END $$;
            ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY;
            ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;
        """)
    op.execute("DROP FUNCTION IF EXISTS auth_lookup_login(text);")
    op.execute(f"""
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM "{APP_ROLE}";
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM "{APP_ROLE}";
        REVOKE ALL ON ALL TABLES IN SCHEMA public FROM "{APP_ROLE}";
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM "{APP_ROLE}";
    """)
    op.execute("DROP FUNCTION IF EXISTS app_current_tenant(); DROP FUNCTION IF EXISTS app_current_user(); DROP FUNCTION IF EXISTS app_is_platform();")
