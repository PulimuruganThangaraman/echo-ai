"""Create (or promote) a platform Super Admin.

Usage (from backend/, with DATABASE_URL set):
    python scripts/create_super_admin.py --email admin@example.com --name "Platform Admin"

The password is read interactively, or from SUPER_ADMIN_PASSWORD for automation.
It is never accepted as a command-line argument (it would land in shell history).
"""
from __future__ import annotations

import argparse
import getpass
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--email", required=True)
    parser.add_argument("--name", required=True)
    parser.add_argument("--role", default="super_admin", choices=["super_admin", "support_admin"])
    args = parser.parse_args()

    from app.core.config import get_settings

    if not get_settings().multi_tenant_enabled:
        print("DATABASE_URL is not set; nothing to do.", file=sys.stderr)
        return 2
    password = os.environ.get("SUPER_ADMIN_PASSWORD") or getpass.getpass("Password: ")
    from app.modules.platform.bootstrap import create_platform_admin

    user_id = create_platform_admin(args.email, password, args.name, args.role)
    print(f"Platform admin ready: {args.email} ({args.role}) id={user_id}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
