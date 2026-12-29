#!/usr/bin/env python3
"""
Dependency-free, transactional, idempotent WHO ICD-11 MMS importer for EchoAI.

Prefers SimpleTabulation-ICD-11-MMS-en.txt (UTF-8 TSV) inside the official WHO ZIP
to avoid Excel formula/trailing-column quirks. Extracts raw URLs from =hyperlink(...)
formulas and strips leading hierarchy dashes into a clean `title` column while
preserving `raw_title`.

Usage:
    python import_icd11.py --zip /path/to/SimpleTabulation-ICD-11-MMS-en.zip --release-id MMS-2026-01
    python import_icd11.py --txt /path/to/SimpleTabulation-ICD-11-MMS-en.txt --db ./echo.db
"""
import argparse
import csv
import logging
import os
import re
import sqlite3
import sys
import tempfile
import time
import zipfile
from collections import Counter

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("import_icd11")

DEFAULT_DB_PATH = os.environ.get(
    "DB_PATH",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "echo.db"),
)

HYPERLINK_RE = re.compile(r'=hyperlink\(\s*"([^"]+)"', re.IGNORECASE)
LEADING_DASH_RE = re.compile(r"^(?:-\s+)+")


def extract_browser_url(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        return ""
    m = HYPERLINK_RE.search(s)
    if m:
        return m.group(1).strip()
    if s.startswith("http://") or s.startswith("https://"):
        return s
    return s


def clean_title(raw: str) -> str:
    s = (raw or "").strip()
    return LEADING_DASH_RE.sub("", s).strip() or s


def _to_bool_int(raw: str) -> int:
    return 1 if str(raw or "").strip().lower() in ("true", "1", "yes") else 0


def _to_int_or_none(raw: str):
    s = str(raw or "").strip()
    if not s:
        return None
    try:
        return int(float(s))
    except ValueError:
        return None


def ensure_icd11_schema(conn: sqlite3.Connection) -> bool:
    """Create ICD-11 MMS tables, additive coding_system column, and FTS5 index."""
    conn.execute("""
        CREATE TABLE IF NOT EXISTS icd11_datasets (
            release_id TEXT PRIMARY KEY,
            linearization TEXT NOT NULL DEFAULT 'MMS',
            release_version TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
            record_count INTEGER NOT NULL DEFAULT 0,
            source_filename TEXT,
            imported_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    conn.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS idx_icd11_datasets_single_active
        ON icd11_datasets(is_active)
        WHERE is_active = 1
    """)

    conn.execute("""
        CREATE TABLE IF NOT EXISTS icd11_entities (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            release_id TEXT NOT NULL,
            foundation_uri TEXT,
            linearization_uri TEXT NOT NULL,
            code TEXT,
            block_id TEXT,
            title TEXT NOT NULL,
            raw_title TEXT NOT NULL,
            class_kind TEXT NOT NULL CHECK (class_kind IN ('Chapter', 'Block', 'Category')),
            depth_in_kind INTEGER,
            is_residual INTEGER NOT NULL DEFAULT 0 CHECK (is_residual IN (0, 1)),
            chapter_no TEXT NOT NULL,
            browser_url TEXT,
            is_leaf INTEGER NOT NULL DEFAULT 0 CHECK (is_leaf IN (0, 1)),
            primary_tabulation INTEGER,
            grouping1 TEXT,
            grouping2 TEXT,
            grouping3 TEXT,
            grouping4 TEXT,
            grouping5 TEXT,
            coding_note TEXT,
            parent_foundation_uri TEXT,
            UNIQUE(release_id, linearization_uri),
            FOREIGN KEY (release_id) REFERENCES icd11_datasets(release_id)
        )
    """)
    conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_icd11_rel_code
        ON icd11_entities(release_id, code COLLATE NOCASE)
        WHERE code IS NOT NULL
    """)
    conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_icd11_rel_kind
        ON icd11_entities(release_id, class_kind)
    """)
    conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_icd11_rel_chapter
        ON icd11_entities(release_id, chapter_no)
    """)
    conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_icd11_rel_parent
        ON icd11_entities(release_id, parent_foundation_uri)
    """)

    # Additive coding_system column on existing report_icd_codes (backward compatible)
    table_exists = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='report_icd_codes'"
    ).fetchone()
    if table_exists:
        existing_cols = {
            r[1] for r in conn.execute("PRAGMA table_info(report_icd_codes)").fetchall()
        }
        if "coding_system" not in existing_cols:
            conn.execute(
                "ALTER TABLE report_icd_codes ADD COLUMN coding_system TEXT NOT NULL DEFAULT 'ICD-10-CM'"
            )

    fts5_available = False
    try:
        conn.execute("""
            CREATE VIRTUAL TABLE IF NOT EXISTS icd11_entities_fts USING fts5(
                code,
                title,
                coding_note,
                release_id UNINDEXED,
                content='icd11_entities',
                content_rowid='id',
                tokenize='unicode61'
            )
        """)
        fts5_available = True
    except sqlite3.OperationalError as exc:
        logger.warning("SQLite FTS5 unavailable for ICD-11 (%s); LIKE fallback will be used.", exc)

    return fts5_available


def import_icd11_txt(
    txt_path: str,
    db_path: str = DEFAULT_DB_PATH,
    release_id: str = "MMS-2026-01",
    source_filename: str = None,
    batch_size: int = 5000,
) -> dict:
    """Validate and idempotently import WHO ICD-11 MMS TSV file into SQLite."""
    t0 = time.time()
    source_label = source_filename or os.path.basename(txt_path)

    conn = sqlite3.connect(db_path, timeout=60.0)
    conn.execute("PRAGMA busy_timeout=30000")
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        conn.execute("PRAGMA journal_mode=WAL")
    except sqlite3.Error:
        pass

    fts5_available = ensure_icd11_schema(conn)

    upsert_sql = """
        INSERT INTO icd11_entities (
            release_id, foundation_uri, linearization_uri, code, block_id,
            title, raw_title, class_kind, depth_in_kind, is_residual,
            chapter_no, browser_url, is_leaf, primary_tabulation,
            grouping1, grouping2, grouping3, grouping4, grouping5,
            coding_note, parent_foundation_uri
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(release_id, linearization_uri) DO UPDATE SET
            foundation_uri = excluded.foundation_uri,
            code = excluded.code,
            block_id = excluded.block_id,
            title = excluded.title,
            raw_title = excluded.raw_title,
            class_kind = excluded.class_kind,
            depth_in_kind = excluded.depth_in_kind,
            is_residual = excluded.is_residual,
            chapter_no = excluded.chapter_no,
            browser_url = excluded.browser_url,
            is_leaf = excluded.is_leaf,
            primary_tabulation = excluded.primary_tabulation,
            grouping1 = excluded.grouping1,
            grouping2 = excluded.grouping2,
            grouping3 = excluded.grouping3,
            grouping4 = excluded.grouping4,
            grouping5 = excluded.grouping5,
            coding_note = excluded.coding_note,
            parent_foundation_uri = excluded.parent_foundation_uri
    """

    class_counts = Counter()
    rejected = 0
    release_version = "Unknown"
    batch = []

    logger.info("Starting transactional ICD-11 MMS import from %s into %s", source_label, db_path)
    try:
        with open(txt_path, "r", encoding="utf-8-sig", newline="") as f:
            reader = csv.reader(f, delimiter="\t")
            headers = next(reader)
            col_idx = {h.strip(): i for i, h in enumerate(headers)}
            for h in headers:
                if h.strip().lower().startswith("version:"):
                    release_version = h.strip().split(":", 1)[1].strip()

            def _get(row, name):
                i = col_idx.get(name)
                if i is None or i >= len(row):
                    return ""
                return row[i].strip()

            conn.execute("BEGIN IMMEDIATE")
            conn.execute("UPDATE icd11_datasets SET is_active = 0")
            conn.execute("""
                INSERT INTO icd11_datasets (release_id, linearization, release_version, is_active, record_count, source_filename, imported_at)
                VALUES (?, 'MMS', ?, 1, 0, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(release_id) DO UPDATE SET
                    release_version = excluded.release_version,
                    is_active = 1,
                    source_filename = excluded.source_filename,
                    imported_at = CURRENT_TIMESTAMP
            """, (release_id, release_version, source_label))

            for row in reader:
                if not row or not any(cell.strip() for cell in row):
                    continue
                luri = _get(row, "Linearization URI")
                raw_t = _get(row, "Title")
                ck = _get(row, "ClassKind")
                chapter_no = _get(row, "ChapterNo")
                if not luri or not raw_t or ck not in ("Chapter", "Block", "Category"):
                    rejected += 1
                    logger.warning("Rejected invalid row: luri=%r class_kind=%r", luri, ck)
                    continue

                code_val = _get(row, "Code").upper() or None
                prim_raw = _get(row, "Primary tabulation")
                prim_val = _to_bool_int(prim_raw) if prim_raw else None

                batch.append((
                    release_id,
                    _get(row, "Foundation URI") or None,
                    luri,
                    code_val,
                    _get(row, "BlockId") or None,
                    clean_title(raw_t),
                    raw_t,
                    ck,
                    _to_int_or_none(_get(row, "DepthInKind")),
                    _to_bool_int(_get(row, "IsResidual")),
                    chapter_no,
                    extract_browser_url(_get(row, "BrowserLink")) or None,
                    _to_bool_int(_get(row, "isLeaf")),
                    prim_val,
                    _get(row, "Grouping1") or None,
                    _get(row, "Grouping2") or None,
                    _get(row, "Grouping3") or None,
                    _get(row, "Grouping4") or None,
                    _get(row, "Grouping5") or None,
                    _get(row, "CodingNote") or None,
                    _get(row, "Parent") or None,
                ))
                class_counts[ck] += 1

                if len(batch) >= batch_size:
                    conn.executemany(upsert_sql, batch)
                    batch.clear()

            if batch:
                conn.executemany(upsert_sql, batch)
                batch.clear()

            total_for_release = conn.execute(
                "SELECT COUNT(*) FROM icd11_entities WHERE release_id = ?",
                (release_id,),
            ).fetchone()[0]
            conn.execute(
                "UPDATE icd11_datasets SET record_count = ?, imported_at = CURRENT_TIMESTAMP WHERE release_id = ?",
                (total_for_release, release_id),
            )

            if fts5_available:
                logger.info("Rebuilding FTS5 index icd11_entities_fts...")
                conn.execute("INSERT INTO icd11_entities_fts(icd11_entities_fts) VALUES('rebuild')")

            conn.commit()
    except Exception:
        conn.rollback()
        logger.exception("ICD-11 MMS import failed; transaction rolled back.")
        conn.close()
        raise

    total_db_rows = conn.execute("SELECT COUNT(*) FROM icd11_entities").fetchone()[0]
    fts_rows = conn.execute("SELECT COUNT(*) FROM icd11_entities_fts").fetchone()[0] if fts5_available else 0
    conn.close()

    elapsed = round(time.time() - t0, 2)
    summary = {
        "release_id": release_id,
        "release_version": release_version,
        "source_filename": source_label,
        "class_counts": dict(class_counts),
        "total_db_rows": total_db_rows,
        "fts5_rows": fts_rows,
        "fts5_rebuilt": fts5_available,
        "rejected_rows": rejected,
        "elapsed_seconds": elapsed,
    }
    logger.info("ICD-11 import complete in %ss: %s", elapsed, summary)
    return summary


def import_icd11_zip(
    zip_path: str,
    db_path: str = DEFAULT_DB_PATH,
    release_id: str = "MMS-2026-01",
) -> dict:
    with zipfile.ZipFile(zip_path, "r") as zf:
        txt_members = [n for n in zf.namelist() if n.lower().endswith(".txt") and "simpletabulation" in n.lower()]
        if not txt_members:
            raise ValueError(f"No SimpleTabulation ICD-11 TXT file found in archive: {zip_path}")
        member = txt_members[0]
        with tempfile.TemporaryDirectory(prefix="echoai_icd11_") as tmpdir:
            extracted_path = zf.extract(member, tmpdir)
            return import_icd11_txt(
                txt_path=extracted_path,
                db_path=db_path,
                release_id=release_id,
                source_filename=os.path.basename(member),
            )


def main(argv=None):
    parser = argparse.ArgumentParser(description="Import WHO ICD-11 MMS dataset into EchoAI SQLite DB.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--zip", dest="zip_path", help="Path to WHO ICD-11 MMS ZIP archive")
    group.add_argument("--txt", dest="txt_path", help="Path to SimpleTabulation-ICD-11-MMS-en.txt")
    parser.add_argument("--db", dest="db_path", default=DEFAULT_DB_PATH, help="Target SQLite DB path")
    parser.add_argument("--release-id", dest="release_id", default="MMS-2026-01", help="Release identifier")
    args = parser.parse_args(argv)

    if args.zip_path:
        summary = import_icd11_zip(args.zip_path, db_path=args.db_path, release_id=args.release_id)
    else:
        summary = import_icd11_txt(args.txt_path, db_path=args.db_path, release_id=args.release_id)

    print(summary)
    return 0


if __name__ == "__main__":
    sys.exit(main())
