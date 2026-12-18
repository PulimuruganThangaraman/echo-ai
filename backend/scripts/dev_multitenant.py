"""Run Echo AI in multi-tenant mode on a development machine (one command per step).

Uses an embedded PostgreSQL 16 (the ``pgserver`` package; data in ``backend/.pgdata``),
applies the migrations automatically, and then:

    python scripts/dev_multitenant.py admin --email you@example.com --name "Your Name"
        Create the platform Super Admin (or reset its password). Asks for the password.

    python scripts/dev_multitenant.py serve
        Start the API on http://127.0.0.1:8002 in multi-tenant mode. With
        ``npm run dev`` in frontend/, open http://127.0.0.1:3000 and sign in.

    python scripts/dev_multitenant.py invite-link --email admin@hospital.example.com
        No email is sent in development. After onboarding a hospital (or inviting
        staff), this prints the invitation link to open in the browser instead.

    python scripts/dev_multitenant.py stop
        Stop the embedded PostgreSQL (data is kept).

    python scripts/dev_multitenant.py url
        Print DATABASE_URL, e.g. for a database client.

Development only: no SMTP, development secrets, HTTP cookies. Run from backend/ with
the backend virtualenv (``pip install -r requirements-dev.txt``). To go back to the
single-tenant SQLite app, start uvicorn normally without DATABASE_URL.
"""
from __future__ import annotations

import argparse
import getpass
import os
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
sys.path.insert(0, str(BACKEND / "scripts"))

from dev_postgres import DEFAULT_DATA_DIR, ensure_database, prepare_driver_env, start_server  # noqa: E402


def _database(data_dir: Path, name: str) -> str:
    prepare_driver_env()  # Windows: psycopg pure-Python mode with pgserver's libpq
    server = start_server(data_dir)  # starts it, or reuses the one already running
    url = ensure_database(server, name)
    os.environ["DATABASE_URL"] = url
    os.environ.setdefault("ENVIRONMENT", "development")
    from app.core.config import reset_settings_cache

    reset_settings_cache()
    return url


def _migrate(url: str) -> None:
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "alembic"))
    cfg.attributes["database_url"] = url
    command.upgrade(cfg, "head")


def _read_password() -> str:
    from app.core.security import validate_password_strength

    env = os.environ.get("SUPER_ADMIN_PASSWORD")
    if env:
        return env
    while True:
        first = getpass.getpass("Choose a password: ")
        problems = validate_password_strength(first)
        if problems:
            print("  " + " ".join(problems))
            continue
        if getpass.getpass("Repeat the password: ") != first:
            print("  The passwords do not match.")
            continue
        return first


def cmd_admin(args: argparse.Namespace) -> int:
    url = _database(Path(args.data_dir), args.db)
    _migrate(url)
    from app.modules.platform.bootstrap import create_platform_admin

    password = _read_password()
    create_platform_admin(args.email, password, args.name, args.role)
    print(f"\nSuper Admin ready: {args.email.strip().lower()}")
    print("Next: python scripts/dev_multitenant.py serve   (and npm run dev in frontend/)")
    return 0


def _built_frontend_note(port: int) -> str:
    """main.py also serves frontend/dist on the API port; say whether that copy is current."""
    frontend = BACKEND.parent / "frontend"
    index = frontend / "dist" / "index.html"
    if not index.exists():
        return "No built frontend in frontend/dist; use the dev server on port 3000."
    newest_source = max((p.stat().st_mtime for p in (frontend / "src").rglob("*") if p.is_file()), default=0)
    if newest_source > index.stat().st_mtime:
        return (f"WARNING: frontend/dist is older than frontend/src, so http://127.0.0.1:{port} shows an OLD page "
                "that cannot sign in here. Use http://127.0.0.1:3000, or run 'npm run build' in frontend/.")
    return f"The built frontend (frontend/dist) is also served at http://127.0.0.1:{port}."


def cmd_serve(args: argparse.Namespace) -> int:
    url = _database(Path(args.data_dir), args.db)
    _migrate(url)
    os.chdir(BACKEND)
    import uvicorn

    print(f"Multi-tenant API on http://{args.host}:{args.port}  (database: {url.rsplit('/', 1)[-1]})")
    print("Open the app at http://127.0.0.1:3000 (npm run dev in frontend/). Ctrl+C to stop.")
    print(_built_frontend_note(args.port))
    uvicorn.run("main:app", host=args.host, port=args.port, reload=False)
    return 0


def cmd_stop(args: argparse.Namespace) -> int:
    import subprocess

    from dev_postgres import pgserver_bin_dir

    data_dir = Path(args.data_dir)
    if not (data_dir / "postmaster.pid").exists():
        print(f"Embedded PostgreSQL is not running ({data_dir}).")
        return 0
    bin_dir = pgserver_bin_dir()
    if bin_dir is None:
        print("pgserver is not installed in this environment.", file=sys.stderr)
        return 1
    # pg_ctl directly: pgserver only stops the server from its last registered process.
    pg_ctl = bin_dir / ("pg_ctl.exe" if os.name == "nt" else "pg_ctl")
    result = subprocess.run([str(pg_ctl), "-D", str(data_dir), "-w", "-m", "fast", "stop"],
                            capture_output=True, text=True)
    if result.returncode != 0:
        print((result.stderr or result.stdout).strip(), file=sys.stderr)
        return 1
    print("Embedded PostgreSQL stopped. Data kept in", data_dir)
    return 0


def cmd_url(args: argparse.Namespace) -> int:
    print(_database(Path(args.data_dir), args.db))
    return 0


def cmd_invite_link(args: argparse.Namespace) -> int:
    """Development stand-in for the invitation email: re-issue the newest open invitation and print its link.

    Connects as the embedded database's owner (row-level security does not apply), so it
    must never be pointed at a real database.
    """
    url = _database(Path(args.data_dir), args.db)
    from app.core.config import get_settings

    settings = get_settings()
    if settings.is_production:
        print("Refusing to run with ENVIRONMENT=production.", file=sys.stderr)
        return 2
    import psycopg
    from app.core.security import hash_token, new_opaque_token

    with psycopg.connect(url) as conn:
        row = conn.execute(
            "SELECT i.id, i.tenant_id, i.status, t.name FROM user_invitations i JOIN tenants t ON t.id = i.tenant_id "
            "WHERE lower(i.email) = lower(%s) ORDER BY i.created_at DESC LIMIT 1", (args.email.strip(),)).fetchone()
        if row is None:
            print(f"No invitation for {args.email}.", file=sys.stderr)
            return 1
        inv_id, tenant_id, status, hospital = row
        if status not in ("pending", "expired"):
            print(f"The newest invitation for {args.email} ({hospital}) is {status}; nothing to re-issue.", file=sys.stderr)
            return 1
        raw = f"{tenant_id}.{new_opaque_token()}"
        conn.execute("UPDATE user_invitations SET token_hash = %s, status = 'pending', "
                     "expires_at = now() + interval '7 days' WHERE id = %s", (hash_token(raw), inv_id))
    print(f"Invitation to {hospital} for {args.email} (valid 7 days, any older link for it no longer works):")
    print(f"{settings.frontend_url}/accept-invitation?token={raw}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data-dir", default=str(DEFAULT_DATA_DIR), help="embedded PostgreSQL data folder")
    parser.add_argument("--db", default="echoai", help="database name")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("admin", help="create the Super Admin or reset its password")
    p.add_argument("--email", required=True)
    p.add_argument("--name", required=True)
    p.add_argument("--role", default="super_admin", choices=["super_admin", "support_admin"])
    p.set_defaults(func=cmd_admin)

    p = sub.add_parser("serve", help="start the API in multi-tenant mode")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8002)
    p.set_defaults(func=cmd_serve)

    p = sub.add_parser("invite-link", help="print an invitation link (no email server in development)")
    p.add_argument("--email", required=True)
    p.set_defaults(func=cmd_invite_link)

    sub.add_parser("stop", help="stop the embedded PostgreSQL").set_defaults(func=cmd_stop)
    sub.add_parser("url", help="print DATABASE_URL").set_defaults(func=cmd_url)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
