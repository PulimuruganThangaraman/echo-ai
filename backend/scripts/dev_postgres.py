"""Start a local PostgreSQL for development and tests, without installing PostgreSQL.

Uses the ``pgserver`` package (PostgreSQL 16 binaries shipped as a Python
wheel). Prints the environment variables to export.

    python scripts/dev_postgres.py                 # start and create database "echoai"
    python scripts/dev_postgres.py --db echoai_test

Production and staging use a managed PostgreSQL instead.
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
DEFAULT_DATA_DIR = BACKEND_DIR / ".pgdata"


def pgserver_bin_dir() -> Path | None:
    try:
        import pgserver  # noqa: F401
    except ImportError:
        return None
    import pgserver as _pg
    candidate = Path(_pg.__file__).parent / "pginstall" / "bin"
    return candidate if candidate.exists() else None


def prepare_driver_env() -> None:
    """On Windows, use psycopg's pure-Python mode with pgserver's libpq (some machines block the binary wheel's DLL)."""
    if os.name != "nt":
        return
    bin_dir = pgserver_bin_dir()
    if bin_dir and str(bin_dir) not in os.environ.get("PATH", ""):
        os.environ["PATH"] = str(bin_dir) + os.pathsep + os.environ.get("PATH", "")
    os.environ.setdefault("PSYCOPG_IMPL", "python")


def start_server(data_dir: Path = DEFAULT_DATA_DIR):
    import pgserver
    data_dir.mkdir(parents=True, exist_ok=True)
    return pgserver.get_server(str(data_dir), cleanup_mode=None)


def ensure_database(server, name: str) -> str:
    exists = server.psql(f"SELECT 1 FROM pg_database WHERE datname = '{name}';")
    if "(1 row)" not in exists:
        server.psql(f'CREATE DATABASE "{name}";')
    base = server.get_uri()  # postgresql://postgres:@127.0.0.1:PORT/postgres
    return base.rsplit("/", 1)[0] + f"/{name}"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--db", default="echoai")
    parser.add_argument("--data-dir", default=str(DEFAULT_DATA_DIR))
    args = parser.parse_args()
    prepare_driver_env()
    server = start_server(Path(args.data_dir))
    url = ensure_database(server, args.db)
    print(f"DATABASE_URL={url}")
    if os.name == "nt":
        print(f"PATH={pgserver_bin_dir()};%PATH%")
        print("PSYCOPG_IMPL=python")
    return 0


if __name__ == "__main__":
    sys.exit(main())
