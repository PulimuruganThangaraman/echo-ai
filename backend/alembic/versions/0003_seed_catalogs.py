"""Seed permissions, system role templates, features, plans and notification templates.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-17

Idempotent: every statement is an upsert, so re-running is safe. Downgrade
removes only the seeded catalogue rows, and only when no tenant uses them.
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    from app.core.seed import sync_catalog
    sync_catalog(op.get_bind())


def downgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM tenants) THEN
                RAISE EXCEPTION 'Tenants exist; refusing to remove the seeded catalogue';
            END IF;
        END $$;
        DELETE FROM platform_settings WHERE key = 'numbering_defaults';
        DELETE FROM notification_templates WHERE tenant_id IS NULL;
        DELETE FROM plan_features;
        DELETE FROM subscription_plans;
        DELETE FROM feature_flags;
        DELETE FROM role_permissions WHERE tenant_id IS NULL;
        DELETE FROM roles WHERE tenant_id IS NULL;
        DELETE FROM permissions;
    """)
