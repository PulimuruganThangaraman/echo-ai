"""Import the legacy single-tenant SQLite database into one hospital workspace.

1. Onboard the hospital first (Super Admin -> Hospitals -> Onboard) and note its tenant id.
2. Back up the SQLite file. This tool opens it read-only and never changes it.
3. Dry run (default; nothing is written):
       python scripts/migrate_legacy_sqlite.py --sqlite echo.db --tenant-id <uuid>
4. Review the report, then apply:
       python scripts/migrate_legacy_sqlite.py --sqlite echo.db --tenant-id <uuid> --apply --uploads-dir uploads

Re-running is safe: rows already imported are skipped. Rows that cannot be
placed safely are listed in migration_quarantine for manual review.
Rollback: restore the PostgreSQL backup taken before --apply (see MULTI_TENANT_IMPLEMENTATION.md).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sqlite", required=True, help="path to the legacy echo.db")
    parser.add_argument("--tenant-id", required=True, type=uuid.UUID, help="hospital workspace to import into")
    parser.add_argument("--apply", action="store_true", help="write the data (default is a dry run)")
    parser.add_argument("--uploads-dir", help="legacy uploads folder, to copy images into private storage")
    parser.add_argument("--no-invite-users", action="store_true", help="do not create staff invitations")
    args = parser.parse_args()

    from app.core.config import get_settings

    if not get_settings().multi_tenant_enabled:
        print("DATABASE_URL is not set.", file=sys.stderr)
        return 2
    from app.migration.legacy_sqlite import migrate

    report = migrate(args.sqlite, args.tenant_id, apply=args.apply, uploads_dir=args.uploads_dir,
                     invite_users=not args.no_invite_users)
    print(json.dumps(report, indent=2, default=str))
    if not report.get("all_rows_accounted_for"):
        print("WARNING: some source rows are not accounted for; see the report.", file=sys.stderr)
        return 1
    print("\nDRY RUN: nothing was written." if report.get("dry_run") else "\nImport committed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
