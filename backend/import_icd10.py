#!/usr/bin/env python3
"""
Dependency-free, transactional, idempotent ICD-10-CM Excel/ZIP importer for EchoAI.

Uses only Python standard library (zipfile + xml.etree.ElementTree.iterparse) so no
external packages (like openpyxl) are required. Safe to re-run repeatedly.

Usage:
    python import_icd10.py --zip /path/to/ref_icd10cm_code_compressed.zip --active-fy FY2027
    python import_icd10.py --xlsx /path/to/ref_icd10cm_code.xlsx --db ./echo.db --active-fy FY2027
"""
import argparse
import io
import logging
import os
import re
import sqlite3
import sys
import tempfile
import time
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("import_icd10")

EXPECTED_COLUMNS = [
    "code",
    "fiscal_year",
    "order_number",
    "is_billable",
    "code_length",
    "short_description",
    "long_description",
    "chapter_num",
    "block_id",
    "category",
    "parent_code",
]

CODE_PATTERN = re.compile(r"^[A-Z][0-9A-Z]{2}(?:\.[0-9A-Z]{1,4})?$")
NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}

DEFAULT_DB_PATH = os.environ.get(
    "DB_PATH",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "echo.db"),
)


def _col_to_idx(ref: str) -> int:
    match = re.match(r"([A-Z]+)", ref or "")
    if not match:
        return 0
    idx = 0
    for ch in match.group(1):
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def ensure_icd_schema(conn: sqlite3.Connection) -> bool:
    """Create ICD-10-CM master, FTS5, and report link tables if absent. Returns True if FTS5 is available."""
    conn.execute("""
        CREATE TABLE IF NOT EXISTS icd10_datasets (
            fiscal_year TEXT PRIMARY KEY,
            is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
            record_count INTEGER NOT NULL DEFAULT 0,
            source_filename TEXT,
            imported_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    conn.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS idx_icd10_datasets_single_active
        ON icd10_datasets(is_active)
        WHERE is_active = 1
    """)

    conn.execute("""
        CREATE TABLE IF NOT EXISTS icd10_codes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT NOT NULL,
            fiscal_year TEXT NOT NULL,
            order_number INTEGER,
            is_billable INTEGER NOT NULL DEFAULT 0 CHECK (is_billable IN (0, 1)),
            code_length INTEGER,
            short_description TEXT NOT NULL,
            long_description TEXT,
            chapter_num INTEGER,
            block_id TEXT,
            category TEXT,
            parent_code TEXT,
            UNIQUE(fiscal_year, code)
        )
    """)
    conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_icd10_fy_code
        ON icd10_codes(fiscal_year, code COLLATE NOCASE)
    """)
    conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_icd10_fy_parent
        ON icd10_codes(fiscal_year, parent_code COLLATE NOCASE)
    """)
    conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_icd10_fy_billable
        ON icd10_codes(fiscal_year, is_billable)
    """)
    conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_icd10_fy_category
        ON icd10_codes(fiscal_year, category)
    """)

    conn.execute("""
        CREATE TABLE IF NOT EXISTS report_icd_codes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            scan_id INTEGER NULL,
            report_id INTEGER NULL,
            code TEXT NOT NULL,
            fiscal_year TEXT NOT NULL,
            short_description TEXT NOT NULL,
            long_description TEXT,
            is_billable INTEGER NOT NULL DEFAULT 0 CHECK (is_billable IN (0, 1)),
            source_type TEXT NOT NULL DEFAULT 'master' CHECK (source_type IN ('master', 'custom')),
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            CHECK (
                (scan_id IS NOT NULL AND report_id IS NULL)
                OR (scan_id IS NULL AND report_id IS NOT NULL)
            ),
            FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE,
            FOREIGN KEY (report_id) REFERENCES clinical_reports(id) ON DELETE CASCADE
        )
    """)
    conn.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS idx_report_icd_scan_code
        ON report_icd_codes(scan_id, UPPER(TRIM(code)))
        WHERE scan_id IS NOT NULL AND source_type = 'master' AND TRIM(code) != ''
    """)
    conn.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS idx_report_icd_report_code
        ON report_icd_codes(report_id, UPPER(TRIM(code)))
        WHERE report_id IS NOT NULL AND source_type = 'master' AND TRIM(code) != ''
    """)
    conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_report_icd_code
        ON report_icd_codes(code)
    """)

    fts5_available = False
    try:
        conn.execute("""
            CREATE VIRTUAL TABLE IF NOT EXISTS icd10_codes_fts USING fts5(
                code,
                short_description,
                long_description,
                fiscal_year UNINDEXED,
                content='icd10_codes',
                content_rowid='id',
                tokenize='unicode61'
            )
        """)
        fts5_available = True
    except sqlite3.OperationalError as exc:
        logger.warning("SQLite FTS5 unavailable (%s); search API will use indexed LIKE fallback.", exc)

    return fts5_available


def _iter_xlsx_rows(xlsx_path: str):
    """Yield (row_dict, source_sheet_name) for each non-empty data row in the first sheet."""
    with zipfile.ZipFile(xlsx_path, "r") as zf:
        names = set(zf.namelist())
        wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
        first_sheet = wb_root.find(".//m:sheets/m:sheet", NS)
        if first_sheet is None:
            raise ValueError("No worksheet found inside workbook.")
        sheet_name = first_sheet.attrib.get("name", "Sheet1")
        rid = first_sheet.attrib.get(f"{{{NS['r']}}}id")

        rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        rid_to_target = {rel.attrib.get("Id"): rel.attrib.get("Target") for rel in rels_root}
        target = (rid_to_target.get(rid) or "worksheets/sheet1.xml").lstrip("/")
        if not target.startswith("xl/"):
            target = "xl/" + target

        shared_strings = []
        if "xl/sharedStrings.xml" in names:
            with zf.open("xl/sharedStrings.xml") as sf:
                for _, elem in ET.iterparse(sf, events=("end",)):
                    if elem.tag.endswith("}si"):
                        parts = [t.text or "" for t in elem.iter() if t.tag.endswith("}t")]
                        shared_strings.append("".join(parts))
                        elem.clear()

        headers = None
        with zf.open(target) as wf:
            for _, elem in ET.iterparse(wf, events=("end",)):
                if not elem.tag.endswith("}row"):
                    continue
                row_vals = {}
                max_col = -1
                for cell in elem:
                    if not cell.tag.endswith("}c"):
                        continue
                    ref = cell.attrib.get("r", "")
                    idx = _col_to_idx(ref) if ref else max_col + 1
                    if idx > max_col:
                        max_col = idx
                    ctype = cell.attrib.get("t", "")
                    if ctype == "s":
                        v = cell.find(f"{{{NS['m']}}}v")
                        val = shared_strings[int(v.text)] if v is not None and v.text is not None else ""
                    elif ctype == "inlineStr":
                        val = "".join(t.text or "" for t in cell.iter() if t.tag.endswith("}t"))
                    elif ctype == "b":
                        v = cell.find(f"{{{NS['m']}}}v")
                        val = "1" if (v is not None and v.text == "1") else "0"
                    else:
                        v = cell.find(f"{{{NS['m']}}}v")
                        val = v.text if v is not None and v.text is not None else ""
                    row_vals[idx] = val
                elem.clear()

                if headers is None:
                    headers = [str(row_vals.get(i, "")).strip() for i in range(max_col + 1)]
                    missing = [c for c in EXPECTED_COLUMNS if c not in headers]
                    if missing:
                        raise ValueError(f"Missing expected columns in sheet '{sheet_name}': {missing}")
                    continue

                if not any(str(v).strip() for v in row_vals.values()):
                    continue

                yield {col: str(row_vals.get(i, "")).strip() for i, col in enumerate(headers)}, sheet_name


def _to_int_or_none(value: str):
    if value is None:
        return None
    s = str(value).strip()
    if s == "":
        return None
    try:
        return int(float(s))
    except ValueError:
        return None


def import_icd10_workbook(
    xlsx_path: str,
    db_path: str = DEFAULT_DB_PATH,
    active_fy: str = "FY2027",
    source_filename: str = None,
    batch_size: int = 5000,
) -> dict:
    """Validate and idempotently import an ICD-10-CM .xlsx workbook into EchoAI's SQLite DB."""
    t0 = time.time()
    source_label = source_filename or os.path.basename(xlsx_path)

    conn = sqlite3.connect(db_path, timeout=60.0)
    conn.execute("PRAGMA busy_timeout=30000")
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        conn.execute("PRAGMA journal_mode=WAL")
    except sqlite3.Error:
        pass

    fts5_available = ensure_icd_schema(conn)

    upsert_sql = """
        INSERT INTO icd10_codes (
            code, fiscal_year, order_number, is_billable, code_length,
            short_description, long_description, chapter_num, block_id,
            category, parent_code
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(fiscal_year, code) DO UPDATE SET
            order_number = excluded.order_number,
            is_billable = excluded.is_billable,
            code_length = excluded.code_length,
            short_description = excluded.short_description,
            long_description = excluded.long_description,
            chapter_num = excluded.chapter_num,
            block_id = excluded.block_id,
            category = excluded.category,
            parent_code = excluded.parent_code
    """

    fy_counts = Counter()
    rejected = 0
    seen_keys = set()
    duplicates_in_file = 0
    batch = []
    sheet_name = None

    logger.info("Starting transactional ICD-10-CM import from %s into %s", source_label, db_path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        for row, sh_name in _iter_xlsx_rows(xlsx_path):
            sheet_name = sh_name
            code = row["code"].strip().upper()
            fy = row["fiscal_year"].strip().upper()
            short_desc = row["short_description"].strip()
            long_desc = row["long_description"].strip() or short_desc

            if not code or not fy or not short_desc:
                rejected += 1
                logger.warning("Rejected incomplete row: code=%r fy=%r", code, fy)
                continue
            if not CODE_PATTERN.match(code):
                rejected += 1
                logger.warning("Rejected invalid code format: code=%r fy=%r", code, fy)
                continue

            dup_key = (fy, code)
            if dup_key in seen_keys:
                duplicates_in_file += 1
                logger.warning("Duplicate code in source file: %s %s (latest row wins)", fy, code)
            seen_keys.add(dup_key)

            is_billable_raw = row["is_billable"].strip().lower()
            is_billable = 1 if is_billable_raw in ("1", "true", "yes") else 0

            batch.append((
                code,
                fy,
                _to_int_or_none(row["order_number"]),
                is_billable,
                _to_int_or_none(row["code_length"]),
                short_desc,
                long_desc,
                _to_int_or_none(row["chapter_num"]),
                row["block_id"].strip(),
                row["category"].strip().upper(),
                row["parent_code"].strip().upper() or None,
            ))
            fy_counts[fy] += 1

            if len(batch) >= batch_size:
                conn.executemany(upsert_sql, batch)
                batch.clear()

        if batch:
            conn.executemany(upsert_sql, batch)
            batch.clear()

        if not fy_counts:
            raise ValueError("No valid ICD-10-CM rows found in workbook.")

        # Ensure only one active fiscal year
        active_fy_norm = (active_fy or "").strip().upper()
        if active_fy_norm not in fy_counts:
            active_fy_norm = sorted(fy_counts.keys())[-1]
            logger.warning("Requested active_fy %r not in imported datasets; defaulting to %r", active_fy, active_fy_norm)

        conn.execute("UPDATE icd10_datasets SET is_active = 0")
        for fy in sorted(fy_counts.keys()):
            db_count = conn.execute(
                "SELECT COUNT(*) FROM icd10_codes WHERE fiscal_year = ?",
                (fy,),
            ).fetchone()[0]
            conn.execute("""
                INSERT INTO icd10_datasets (fiscal_year, is_active, record_count, source_filename, imported_at)
                VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(fiscal_year) DO UPDATE SET
                    is_active = excluded.is_active,
                    record_count = excluded.record_count,
                    source_filename = excluded.source_filename,
                    imported_at = CURRENT_TIMESTAMP
            """, (fy, 1 if fy == active_fy_norm else 0, db_count, source_label))

        if fts5_available:
            logger.info("Rebuilding FTS5 index icd10_codes_fts...")
            conn.execute("INSERT INTO icd10_codes_fts(icd10_codes_fts) VALUES('rebuild')")

        conn.commit()
    except Exception:
        conn.rollback()
        logger.exception("ICD-10-CM import failed; transaction rolled back.")
        conn.close()
        raise

    total_db_rows = conn.execute("SELECT COUNT(*) FROM icd10_codes").fetchone()[0]
    active_row = conn.execute("SELECT fiscal_year, record_count FROM icd10_datasets WHERE is_active = 1").fetchone()
    conn.close()

    elapsed = round(time.time() - t0, 2)
    summary = {
        "source_filename": source_label,
        "sheet_name": sheet_name,
        "imported_counts_by_fy": dict(sorted(fy_counts.items())),
        "total_db_rows": total_db_rows,
        "active_fiscal_year": active_row[0] if active_row else None,
        "active_fiscal_year_count": active_row[1] if active_row else 0,
        "rejected_rows": rejected,
        "duplicates_in_file": duplicates_in_file,
        "fts5_rebuilt": fts5_available,
        "elapsed_seconds": elapsed,
    }
    logger.info("Import complete in %ss: %s", elapsed, summary)
    return summary


def import_icd10_zip(
    zip_path: str,
    db_path: str = DEFAULT_DB_PATH,
    active_fy: str = "FY2027",
) -> dict:
    with zipfile.ZipFile(zip_path, "r") as zf:
        xlsx_members = [n for n in zf.namelist() if n.lower().endswith(".xlsx") and not os.path.basename(n).startswith("~$")]
        if not xlsx_members:
            raise ValueError(f"No .xlsx file found in archive: {zip_path}")
        member = xlsx_members[0]
        with tempfile.TemporaryDirectory(prefix="echoai_icd10_") as tmpdir:
            extracted_path = zf.extract(member, tmpdir)
            return import_icd10_workbook(
                xlsx_path=extracted_path,
                db_path=db_path,
                active_fy=active_fy,
                source_filename=os.path.basename(member),
            )


def main(argv=None):
    parser = argparse.ArgumentParser(description="Import ICD-10-CM Excel/ZIP dataset into EchoAI SQLite DB.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--zip", dest="zip_path", help="Path to ZIP containing the ICD-10-CM .xlsx workbook")
    group.add_argument("--xlsx", dest="xlsx_path", help="Path to the ICD-10-CM .xlsx workbook")
    parser.add_argument("--db", dest="db_path", default=DEFAULT_DB_PATH, help="Target SQLite DB path")
    parser.add_argument("--active-fy", dest="active_fy", default="FY2027", help="Fiscal year to mark active")
    args = parser.parse_args(argv)

    if args.zip_path:
        summary = import_icd10_zip(args.zip_path, db_path=args.db_path, active_fy=args.active_fy)
    else:
        summary = import_icd10_workbook(args.xlsx_path, db_path=args.db_path, active_fy=args.active_fy)

    print(summary)
    return 0


if __name__ == "__main__":
    sys.exit(main())
