from fastapi import FastAPI, HTTPException, UploadFile, File, Form, Query, Request, Body
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict
from typing import Optional, List, Any, Dict
import sqlite3
import json
from datetime import datetime, date, timezone, timedelta
try:
    from zoneinfo import ZoneInfo
    IST_TZ = ZoneInfo("Asia/Kolkata")
except Exception:
    IST_TZ = timezone(timedelta(hours=5, minutes=30))


def _validate_not_past_ist_date(visit_date_raw):
    if not visit_date_raw:
        return
    raw_str = str(visit_date_raw).strip()
    if not raw_str:
        return
    parsed_date = None
    if "T" in raw_str and (raw_str.endswith("Z") or "+" in raw_str[10:] or "-" in raw_str[10:]):
        try:
            dt = datetime.fromisoformat(raw_str.replace("Z", "+00:00"))
            parsed_date = dt.astimezone(IST_TZ).date()
        except ValueError:
            parsed_date = None
    if parsed_date is None:
        try:
            parsed_date = date.fromisoformat(raw_str[:10])
        except ValueError:
            return
    today_ist = datetime.now(IST_TZ).date()
    if parsed_date < today_ist:
        raise HTTPException(
            status_code=400,
            detail="Appointment date cannot be in the past (Asia/Kolkata)."
        )
import os
import re
import shutil
import uuid

app = FastAPI(title="Echo AI Backend", version="1.0.0")

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Use the bundled database locally and a persistent-disk path on Render.
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DB_PATH = os.path.join(BASE_DIR, 'echo.db')
DB_PATH = os.environ.get('DB_PATH', DEFAULT_DB_PATH)
UPLOADS_DIR = os.environ.get('UPLOADS_DIR', os.path.join(BASE_DIR, 'uploads'))
FRONTEND_DIST = os.environ.get(
    'FRONTEND_DIST',
    os.path.abspath(os.path.join(BASE_DIR, '..', 'frontend', 'dist')),
)

def prepare_runtime_storage():
    global DB_PATH, UPLOADS_DIR
    db_dir = os.path.dirname(os.path.abspath(DB_PATH))
    try:
        os.makedirs(db_dir, exist_ok=True)
        # Test write permission in database directory
        test_file = os.path.join(db_dir, '.perm_test')
        with open(test_file, 'w') as f:
            f.write('')
        os.remove(test_file)
    except (PermissionError, OSError) as e:
        print(f"Warning: Cannot write to {db_dir} ({e}). Falling back to local/tmp storage.")
        try:
            test_file = os.path.join(BASE_DIR, '.perm_test')
            with open(test_file, 'w') as f:
                f.write('')
            os.remove(test_file)
            DB_PATH = DEFAULT_DB_PATH
        except (PermissionError, OSError):
            DB_PATH = os.path.join('/tmp', 'echo.db')

    try:
        os.makedirs(UPLOADS_DIR, exist_ok=True)
        test_file = os.path.join(UPLOADS_DIR, '.perm_test')
        with open(test_file, 'w') as f:
            f.write('')
        os.remove(test_file)
    except (PermissionError, OSError):
        fallback_uploads = os.path.join(BASE_DIR, 'uploads')
        try:
            os.makedirs(fallback_uploads, exist_ok=True)
            UPLOADS_DIR = fallback_uploads
        except (PermissionError, OSError):
            UPLOADS_DIR = '/tmp/uploads'
            os.makedirs(UPLOADS_DIR, exist_ok=True)

    if DB_PATH != DEFAULT_DB_PATH and not os.path.exists(DB_PATH) and os.path.exists(DEFAULT_DB_PATH):
        try:
            shutil.copy2(DEFAULT_DB_PATH, DB_PATH)
        except Exception as e:
            print(f"Warning: Could not copy template database to {DB_PATH}: {e}")

class SQLiteConn:
    def __init__(self, path, timeout=60.0):
        self._conn = sqlite3.connect(path, timeout=timeout)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute('PRAGMA busy_timeout=30000')
        self._conn.execute('PRAGMA foreign_keys=ON')

    def cursor(self):
        return self._conn.cursor()

    def execute(self, sql, parameters=()):
        return self._conn.execute(sql, parameters)

    def executemany(self, sql, seq_of_parameters):
        return self._conn.executemany(sql, seq_of_parameters)

    def commit(self):
        self._conn.commit()

    def rollback(self):
        try:
            self._conn.rollback()
        except Exception:
            pass

    def close(self):
        try:
            self._conn.close()
        except Exception:
            pass

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        if exc_type is not None:
            self.rollback()
        self.close()

    def __del__(self):
        self.close()

    def __getattr__(self, name):
        return getattr(self._conn, name)

def get_db():
    return SQLiteConn(DB_PATH, timeout=60.0)

# Unified Database Initialization
def init_db():
    conn = SQLiteConn(DB_PATH, timeout=60.0)
    try:
        conn.execute('PRAGMA journal_mode=WAL')
    except Exception:
        pass
    c = conn.cursor()
    
    # 1. Patients table
    c.execute('''
        CREATE TABLE IF NOT EXISTS patients (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id TEXT UNIQUE,
            salutation TEXT,
            first_name TEXT NOT NULL,
            middle_name TEXT,
            last_name TEXT,
            gender TEXT,
            age INTEGER,
            age_unit TEXT DEFAULT 'Years',
            dob TEXT,
            mobile TEXT,
            phone1 TEXT,
            phone2 TEXT,
            email TEXT,
            address TEXT,
            street TEXT,
            area TEXT,
            area_po TEXT,
            taluk TEXT,
            city TEXT,
            district_city TEXT,
            state TEXT,
            pincode TEXT,
            zip_code TEXT,
            country TEXT,
            ethnic_origin TEXT,
            aadhar_number TEXT,
            abha_number TEXT,
            blood_group TEXT,
            marital_status TEXT,
            occupation TEXT,
            religion TEXT,
            nationality TEXT,
            emergency_contact_name TEXT,
            emergency_contact_phone TEXT,
            emergency_contact_relation TEXT,
            fax TEXT,
            family_doctor TEXT,
            referred_by TEXT,
            registration_date TEXT,
            referred_by_doctor_id INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # Keep existing seeded and Render databases compatible with the current
    # patient forms. CREATE TABLE IF NOT EXISTS does not add newly introduced
    # columns to an older database, so apply additive migrations explicitly.
    patient_columns = {
        'middle_name': 'TEXT',
        'street': 'TEXT',
        'area': 'TEXT',
        'area_po': 'TEXT',
        'taluk': 'TEXT',
        'district_city': 'TEXT',
        'zip_code': 'TEXT',
        'country': "TEXT DEFAULT 'India'",
        'ethnic_origin': 'TEXT',
        'fax': 'TEXT',
        'family_doctor': 'TEXT',
        'age_unit': "TEXT DEFAULT 'Years'",
        'address_line_2': 'TEXT',
        'allergies': 'TEXT',
        'current_medicines': 'TEXT',
        'chronic_conditions': 'TEXT',
        'insurance_provider': 'TEXT',
        'policy_number': 'TEXT',
        'policy_start_date': 'TEXT',
        'policy_expiry_date': 'TEXT',
        'policy_validity': 'TEXT',
        'relationship_contact_number': 'TEXT',
        'notes': 'TEXT',
        'client_request_id': 'TEXT',
        'registration_status': "TEXT DEFAULT 'registered'",
        'converted_from_pending': 'INTEGER DEFAULT 0',
        'parent_spouse_name': 'TEXT',
    }
    existing_patient_columns = {
        row[1] for row in c.execute('PRAGMA table_info(patients)').fetchall()
    }
    for column, definition in patient_columns.items():
        if column not in existing_patient_columns:
            c.execute(f'ALTER TABLE patients ADD COLUMN {column} {definition}')

    c.execute(
        "UPDATE patients SET registration_status = 'pending' WHERE patient_id IS NULL OR UPPER(TRIM(patient_id)) IN ('', '#', 'AUTO', 'PENDING', '01', '001')"
    )
    c.execute(
        "UPDATE patients SET registration_status = 'registered' WHERE registration_status IS NULL AND patient_id IS NOT NULL AND UPPER(TRIM(patient_id)) NOT IN ('', '#', 'AUTO', 'PENDING', '01', '001')"
    )
    
    # 2. Visits table
    c.execute('''
        CREATE TABLE IF NOT EXISTS visits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER NOT NULL,
            visit_date TEXT,
            visit_type TEXT,
            doctor_id INTEGER,
            diagnosis TEXT,
            notes TEXT,
            referral_doctor TEXT,
            scan_type TEXT,
            report_template TEXT,
            image_count INTEGER DEFAULT 0,
            avi INTEGER DEFAULT 0,
            pregnancy INTEGER DEFAULT 0,
            ob TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (patient_id) REFERENCES patients(id)
        )
    ''')

    visit_columns = {
        'scan_type': 'TEXT',
        'report_template': 'TEXT',
        'consultation_type': 'TEXT',
        'consultant_doctor': 'TEXT',
        'appointment_type': 'TEXT',
        'appointment_status': 'TEXT',
        'priority': 'TEXT',
        'priority_set_by': 'TEXT',
        'total_fee': 'REAL',
        'final_fee': 'REAL',
        'payment_method': 'TEXT',
        'invoice_number': 'TEXT',
        'is_draft': 'INTEGER DEFAULT 0',
        's_no': 'INTEGER',
        'visit_number': 'INTEGER',
        'source_visit_id': 'INTEGER',
        'client_request_id': 'TEXT',
    }
    existing_visit_columns = {
        row[1] for row in c.execute('PRAGMA table_info(visits)').fetchall()
    }
    for column, definition in visit_columns.items():
        if column not in existing_visit_columns:
            c.execute(f'ALTER TABLE visits ADD COLUMN {column} {definition}')

    # Backfill unique appointment serial numbers (S.No) for any legacy visits
    null_sno_rows = c.execute('SELECT id FROM visits WHERE s_no IS NULL ORDER BY id ASC').fetchall()
    if null_sno_rows:
        max_sno_row = c.execute('SELECT COALESCE(MAX(s_no), 0) FROM visits').fetchone()
        next_sno = int(max_sno_row[0] or 0) + 1
        for r in null_sno_rows:
            c.execute('UPDATE visits SET s_no = ? WHERE id = ?', (next_sno, r[0]))
            next_sno += 1
    c.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_visits_s_no ON visits(s_no)')

    # Backfill patient-specific sequential visit numbers (V.No) for any legacy visits
    null_vno_rows = c.execute(
        'SELECT id, patient_id FROM visits WHERE visit_number IS NULL ORDER BY patient_id ASC, COALESCE(created_at, visit_date, "") ASC, id ASC'
    ).fetchall()
    if null_vno_rows:
        per_patient_max = {}
        for row in c.execute('SELECT patient_id, COALESCE(MAX(visit_number), 0) FROM visits GROUP BY patient_id').fetchall():
            per_patient_max[row[0]] = int(row[1] or 0)
        for r in null_vno_rows:
            pid = r[1]
            next_vno = per_patient_max.get(pid, 0) + 1
            per_patient_max[pid] = next_vno
            c.execute('UPDATE visits SET visit_number = ? WHERE id = ?', (next_vno, r[0]))
    c.execute(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_visits_patient_visit_number ON visits(patient_id, visit_number) WHERE visit_number IS NOT NULL'
    )
    c.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_visits_client_request_id ON visits(client_request_id) WHERE client_request_id IS NOT NULL AND TRIM(client_request_id) != ''"
    )
    c.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_patients_client_request_id ON patients(client_request_id) WHERE client_request_id IS NOT NULL AND TRIM(client_request_id) != ''"
    )
    c.execute(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_visits_source_visit_id ON visits(source_visit_id) WHERE source_visit_id IS NOT NULL'
    )
    
    # 3. Scans table
    c.execute('''
        CREATE TABLE IF NOT EXISTS scans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER NOT NULL,
            patient_display_id TEXT,
            visit_id INTEGER,
            scan_type TEXT NOT NULL,
            scan_date TEXT,
            findings TEXT,
            conclusion TEXT,
            status TEXT DEFAULT 'pending',
            abnormal BOOLEAN DEFAULT 0,
            ambiguity BOOLEAN DEFAULT 0,
            growthAbnormality BOOLEAN DEFAULT 0,
            normal BOOLEAN DEFAULT 1,
            normalVariant BOOLEAN DEFAULT 0,
            indication TEXT,
            diagnosis TEXT,
            referralDoctor TEXT,
            primaryConsultant TEXT,
            signedByLeft TEXT,
            signedByRight TEXT,
            typedBy TEXT,
            reviewedBy TEXT,
            icdCode TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (patient_id) REFERENCES patients(id)
        )
    ''')
    c.execute('''
        CREATE UNIQUE INDEX IF NOT EXISTS idx_scans_unique_visit_type
        ON scans(visit_id, LOWER(COALESCE(scan_type, '')))
        WHERE visit_id IS NOT NULL AND TRIM(CAST(visit_id AS TEXT)) != ''
    ''')

    # Keep older seeded and Render databases compatible with the current scan
    # editor. Existing databases only contain the original core scan columns,
    # and CREATE TABLE IF NOT EXISTS does not add the newer workflow fields.
    scan_columns = {
        'patient_display_id': 'TEXT',
        'visit_id': 'INTEGER',
        'abnormal': 'BOOLEAN DEFAULT 0',
        'ambiguity': 'BOOLEAN DEFAULT 0',
        'growthAbnormality': 'BOOLEAN DEFAULT 0',
        'normal': 'BOOLEAN DEFAULT 1',
        'normalVariant': 'BOOLEAN DEFAULT 0',
        'indication': 'TEXT',
        'diagnosis': 'TEXT',
        'referralDoctor': 'TEXT',
        'primaryConsultant': 'TEXT',
        'signedByLeft': 'TEXT',
        'signedByRight': 'TEXT',
        'typedBy': 'TEXT',
        'reviewedBy': 'TEXT',
        'icdCode': 'TEXT',
        # Manual triage priority ('normal' | 'urgent'); NULL means not set yet,
        # in which case the UI falls back to the AI abnormal flag.
        'priority': 'TEXT',
        # Role group that last set priority ('doctor' | 'frontdesk'). Once a
        # doctor sets it, front desk can no longer change it.
        'priority_set_by': 'TEXT',
        # UTC ISO timestamp recorded when the scan is marked completed.
        'completed_at': 'TEXT',
        # Doctor-confirmed Print / PDF section selections per scan.
        'print_options_json': 'TEXT',
        'print_options_confirmed': 'INTEGER DEFAULT 0',
        'print_options_confirmed_by': 'TEXT',
        'print_options_confirmed_at': 'TEXT',
    }
    existing_scan_columns = {
        row[1] for row in c.execute('PRAGMA table_info(scans)').fetchall()
    }
    for column, definition in scan_columns.items():
        if column not in existing_scan_columns:
            c.execute(f'ALTER TABLE scans ADD COLUMN {column} {definition}')

    placeholder_scan_count = c.execute(
        "SELECT COUNT(*) FROM scans WHERE patient_id = 'patient_id'"
    ).fetchone()[0]
    total_scan_count = c.execute('SELECT COUNT(*) FROM scans').fetchone()[0]
    if placeholder_scan_count == 136 and total_scan_count == 136:
        seeded_scan_patient_ids = [
            1, 2, 2, 3, 4, 5, 6, 6, 7, 7, 8, 8, 9, 10, 11, 11, 12, 12,
            13, 14, 15, 15, 16, 17, 17, 18, 18, 19, 20, 21, 21, 22, 23,
            24, 24, 25, 25, 26, 27, 28, 29, 29, 30, 30, 31, 32, 32, 33,
            34, 35, 36, 37, 38, 39, 39, 40, 41, 42, 43, 43, 44, 45, 45,
            46, 47, 48, 49, 50, 51, 52, 53, 54, 54, 55, 55, 56, 57, 57,
            58, 59, 60, 61, 62, 62, 63, 64, 65, 65, 66, 67, 68, 68, 69,
            70, 70, 71, 72, 73, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82,
            83, 84, 84, 85, 86, 86, 87, 87, 88, 88, 89, 89, 90, 91, 91,
            92, 93, 93, 94, 94, 95, 96, 97, 98, 98, 99, 99, 100,
        ]
        c.executemany(
            'UPDATE scans SET patient_id = ? WHERE id = ?',
            [(patient_id, index) for index, patient_id in enumerate(seeded_scan_patient_ids, start=1)],
        )

    c.execute('''
        UPDATE scans
        SET patient_display_id = (
            SELECT patients.patient_id
            FROM patients
            WHERE patients.id = scans.patient_id
        )
        WHERE (patient_display_id IS NULL OR patient_display_id = '' OR patient_display_id = 'patient_display_id')
          AND patient_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM patients
            WHERE patients.id = scans.patient_id
          )
    ''')
    
    # 4. Referral doctors table
    c.execute('''
        CREATE TABLE IF NOT EXISTS referral_doctors (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            qualification TEXT,
            specialty TEXT,
            hospital TEXT,
            clinic_address TEXT,
            phone TEXT,
            email TEXT,
            registration_number TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # 5. Custom options table
    c.execute('''
        CREATE TABLE IF NOT EXISTS custom_options (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            field TEXT NOT NULL,
            value TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # 6. Lookup options table
    c.execute('''
        CREATE TABLE IF NOT EXISTS lookup_options (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category TEXT NOT NULL,
            value TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # 7. Settings table
    c.execute('''
        CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            company_name TEXT,
            short_name TEXT,
            registration_no TEXT,
            tax_id TEXT,
            comments TEXT,
            inactive BOOLEAN DEFAULT 0,
            street TEXT,
            area TEXT,
            area_po TEXT,
            zip_code TEXT,
            city TEXT,
            state TEXT,
            country TEXT,
            phone TEXT,
            mobile TEXT,
            fax TEXT,
            email TEXT,
            id_mode TEXT DEFAULT 'Increase Serial No. one by one',
            prefix TEXT DEFAULT 'TM',
            next_number INTEGER DEFAULT 1,
            pad_length INTEGER DEFAULT 6,
            auto_start BOOLEAN DEFAULT 0,
            auto_backup BOOLEAN DEFAULT 0,
            centre_name TEXT DEFAULT 'Echo Cardiology & Diagnostic Centre',
            date_format TEXT DEFAULT 'DD/MM/YYYY',
            font TEXT DEFAULT 'Arial',
            font_size TEXT DEFAULT '10',
            report_type TEXT DEFAULT 'Report only',
            normal_comments TEXT,
            imageConfig TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    settings_columns = {
        'imageConfig': 'TEXT',
    }
    existing_settings_columns = {
        row[1] for row in c.execute('PRAGMA table_info(settings)').fetchall()
    }
    for column, definition in settings_columns.items():
        if column not in existing_settings_columns:
            c.execute(f'ALTER TABLE settings ADD COLUMN {column} {definition}')
    
    # 8. Report templates table
    c.execute('''
        CREATE TABLE IF NOT EXISTS report_templates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT,
            scan_type TEXT,
            layout TEXT,
            views TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # 8b. Disclaimer templates table
    c.execute('''
        CREATE TABLE IF NOT EXISTS disclaimer_templates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # 8c. Final impression templates table
    c.execute('''
        CREATE TABLE IF NOT EXISTS impression_templates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # 9. Clinical reports table
    c.execute('''
        CREATE TABLE IF NOT EXISTS clinical_reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER,
            scan_id INTEGER,
            scan_type TEXT,
            report_title TEXT,
            findings TEXT,
            conclusion TEXT,
            status TEXT DEFAULT 'draft',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # 10. Users table
    c.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            first_name TEXT,
            last_name TEXT,
            middle_name TEXT,
            initials TEXT,
            user_name TEXT UNIQUE,
            password TEXT,
            designation TEXT,
            registration_no TEXT,
            user_type TEXT DEFAULT 'Sonographer',
            mobile TEXT,
            email TEXT,
            inactive BOOLEAN DEFAULT 0,
            set_default BOOLEAN DEFAULT 0,
            signature TEXT,
            roles TEXT,
            rights TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # Seed default role accounts (Doctor/Founder, Clinician, Front Desk Assistant) as distinct identities
    default_users = [
        ('Dr', 'Shanthi', '', 'DS', 'dr.shanthi', 'password123', 'Senior Consultant', '', 'Founder', '', 'dr.shanthi@echoai.com', '["Founder", "Doctor"]'),
        ('Dr Arjun', 'Nair', '', 'AN', 'clinician', 'password123', 'Clinician', '', 'Clinician', '', 'clinician@echoai.com', '["Clinician"]'),
        ('Priya', 'Sharma', '', 'PS', 'frontdesk', 'password123', 'Front Desk Assistant', '', 'Front desk assistant', '', 'frontdesk@echoai.com', '["Front desk assistant"]'),
    ]
    for fn, ln, mn, ini, uname, pwd, desig, reg, utype, mob, em, rls in default_users:
        c.execute('''
            INSERT OR IGNORE INTO users (
                first_name, last_name, middle_name, initials, user_name, password,
                designation, registration_no, user_type, mobile, email, roles
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (fn, ln, mn, ini, uname, pwd, desig, reg, utype, mob, em, rls))

    # 11. Media records table
    c.execute('''
        CREATE TABLE IF NOT EXISTS media_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id TEXT,
            visit_id TEXT,
            name TEXT,
            type TEXT,
            size INTEGER,
            status TEXT,
            url TEXT,
            data_url TEXT,
            source_type TEXT DEFAULT 'local',
            caption TEXT DEFAULT '',
            stored_filename TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    existing_media_cols = {row[1] for row in c.execute('PRAGMA table_info(media_records)').fetchall()}
    for col_name, col_def in {
        'source_type': "TEXT DEFAULT 'local'",
        'caption': "TEXT DEFAULT ''",
        'stored_filename': "TEXT DEFAULT ''",
    }.items():
        if col_name not in existing_media_cols:
            c.execute(f'ALTER TABLE media_records ADD COLUMN {col_name} {col_def}')

    # 12. Saved queries table
    c.execute('''
        CREATE TABLE IF NOT EXISTS saved_queries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            query TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # 13. Audit logs table (e.g. for doctor name changes & clinical updates)
    c.execute('''
        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entity_type TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            action TEXT NOT NULL,
            field_name TEXT,
            old_value TEXT,
            new_value TEXT,
            performed_by TEXT,
            role TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # 14. Z-Score Reference Constants table for Cardiometry
    c.execute('''
        CREATE TABLE IF NOT EXISTS zscore_references (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            parameter_key TEXT UNIQUE,
            parameter_name TEXT NOT NULL,
            mean REAL DEFAULT NULL,
            standard_deviation REAL DEFAULT NULL,
            unit TEXT DEFAULT 'mm',
            report_type TEXT DEFAULT 'Fetal Echo',
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    default_zscore_params = [
        ('mvAnnulus', 'Mitral valve annulus', None, None, 'mm', 'Fetal Echo'),
        ('tvAnnulus', 'Tricuspid valve annulus', None, None, 'mm', 'Fetal Echo'),
        ('avAnnulus', 'Aortic valve annulus', None, None, 'mm', 'Fetal Echo'),
        ('pvAnnulus', 'Pulmonary valve annulus', None, None, 'mm', 'Fetal Echo'),
        ('raWidth', 'Right atrial width', None, None, 'mm', 'Fetal Echo'),
        ('raLength', 'Right atrial length', None, None, 'mm', 'Fetal Echo'),
        ('laWidth', 'Left atrial width', None, None, 'mm', 'Fetal Echo'),
        ('laLength', 'Left atrial length', None, None, 'mm', 'Fetal Echo'),
        ('rvWidth', 'Right ventricular width', None, None, 'mm', 'Fetal Echo'),
        ('rvLength', 'Right ventricular length', None, None, 'mm', 'Fetal Echo'),
        ('lvWidth', 'Left ventricular width', None, None, 'mm', 'Fetal Echo'),
        ('lvLength', 'Left ventricular length', None, None, 'mm', 'Fetal Echo'),
        ('mpa', 'Main pulmonary artery', None, None, 'mm', 'Fetal Echo'),
        ('ascendingAorta', 'Ascending aorta', None, None, 'mm', 'Fetal Echo'),
        ('aorticArch3vt', 'Aortic arch-3VT', None, None, 'mm', 'Fetal Echo'),
        ('aorticArchSag', 'Aortic arch-sag', None, None, 'mm', 'Fetal Echo'),
        ('aorticArchIsthmusSag', 'Aortic arch isthmus-sag', None, None, 'mm', 'Fetal Echo'),
        ('ductalArch3vt', 'Ductal arch-3VT', None, None, 'mm', 'Fetal Echo'),
    ]
    for param_key, param_name, mean, sd, unit, r_type in default_zscore_params:
        c.execute('''
            INSERT OR IGNORE INTO zscore_references (parameter_key, parameter_name, mean, standard_deviation, unit, report_type)
            VALUES (?, ?, ?, ?, ?, ?)
        ''', (param_key, param_name, mean, sd, unit, r_type))

    # 15. Conversion Drafts table (persists Convert to Patient & Visit multi-step drafts per visit)
    c.execute('''
        CREATE TABLE IF NOT EXISTS conversion_drafts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            visit_id INTEGER NOT NULL UNIQUE,
            patient_id INTEGER,
            step_index INTEGER DEFAULT 0,
            draft_json TEXT NOT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    conn.commit()
    conn.close()

@app.on_event("startup")
def startup():
    prepare_runtime_storage()
    init_db()

@app.get('/api/health')
def health():
    return {"message": "Echo AI Cardiology API Server", "status": "online", "version": "1.0.0"}

# Helper Patient Data Mapper
def _utc_now_iso():
    return datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')


def _normalize_utc_iso(raw):
    if not raw:
        return ''
    s = str(raw).strip()
    if not s:
        return ''
    # Date-only string: keep as-is
    if re.match(r'^\d{4}-\d{2}-\d{2}$', s):
        return s
    # Already has explicit timezone offset or Z
    if re.search(r'([zZ]|[+-]\d{2}:?\d{2})$', s):
        return s
    # SQLite CURRENT_TIMESTAMP "YYYY-MM-DD HH:MM:SS" (stored in UTC)
    if re.match(r'^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$', s):
        return s.replace(' ', 'T') + 'Z'
    return s


def _map_visit_row(row):
    if not row:
        return None
    visit = dict(row)
    if visit.get('created_at'):
        visit['created_at'] = _normalize_utc_iso(visit['created_at'])
    if visit.get('updated_at'):
        visit['updated_at'] = _normalize_utc_iso(visit['updated_at'])
    return visit


def _map_patient_row(row):
    if not row:
        return None
    patient = dict(row)
    # Ensure bidirectional compatibility between frontend & DB fields
    patient['aadhaar_no'] = patient.get('aadhar_number') or patient.get('aadhaar_no') or ''
    patient['aadhar_number'] = patient['aadhaar_no']
    
    patient['zip_code'] = patient.get('pincode') or patient.get('zip_code') or ''
    patient['pincode'] = patient['zip_code']
    
    patient['district_city'] = patient.get('city') or patient.get('district_city') or ''
    patient['city'] = patient['district_city']
    
    patient['street'] = patient.get('address') or patient.get('street') or ''
    patient['address'] = patient['street']

    patient['middle_name'] = patient.get('middle_name') or ''
    patient['area'] = patient.get('area') or ''
    patient['area_po'] = patient.get('area_po') or ''
    patient['taluk'] = patient.get('taluk') or ''
    patient['ethnic_origin'] = patient.get('ethnic_origin') or ''
    patient['country'] = patient.get('country') or 'India'
    patient['fax'] = patient.get('fax') or ''
    patient['family_doctor'] = patient.get('family_doctor') or ''
    patient['age_unit'] = patient.get('age_unit') or 'Years'
    patient['address_line_2'] = patient.get('address_line_2') or patient.get('area') or ''
    patient['allergies'] = patient.get('allergies') or ''
    patient['current_medicines'] = patient.get('current_medicines') or ''
    patient['chronic_conditions'] = patient.get('chronic_conditions') or ''
    patient['insurance_provider'] = patient.get('insurance_provider') or ''
    patient['policy_number'] = patient.get('policy_number') or ''
    patient['policy_start_date'] = patient.get('policy_start_date') or ''
    patient['policy_expiry_date'] = patient.get('policy_expiry_date') or ''
    patient['policy_validity'] = patient.get('policy_validity') or ''
    if patient.get('created_at'):
        patient['created_at'] = _normalize_utc_iso(patient['created_at'])
    if patient.get('updated_at'):
        patient['updated_at'] = _normalize_utc_iso(patient['updated_at'])
    raw_reg = str(patient.get('registration_date') or '').strip()
    if raw_reg and len(raw_reg) > 10:
        patient['registration_date'] = _normalize_utc_iso(raw_reg)
        patient['registration_timestamp'] = patient['registration_date']
    elif patient.get('created_at'):
        patient['registration_timestamp'] = patient['created_at']
    else:
        patient['registration_timestamp'] = raw_reg
    raw_pid = str(patient.get('patient_id') or '').strip()
    reg_status = str(patient.get('registration_status') or '').strip().lower()
    if reg_status == 'pending' or raw_pid.upper() in ('', '#', 'AUTO', 'PENDING', '01', '001'):
        patient['registration_status'] = 'pending'
    else:
        patient['registration_status'] = 'registered'
    patient['patient_id'] = raw_pid
    patient['converted_from_pending'] = bool(patient.get('converted_from_pending'))
    patient['visit_count'] = patient.get('visit_count', 0)

    return patient

# Dashboard Stats Endpoint
@app.get('/api/dashboard/stats')
def get_dashboard_stats():
    conn = get_db()
    c = conn.cursor()
    active_scan_filter = '''
        (visit_id IS NULL OR visit_id NOT IN (
            SELECT source_visit_id FROM visits WHERE source_visit_id IS NOT NULL
        ))
    '''
    active_visit_filter = '''
        id NOT IN (
            SELECT source_visit_id FROM visits WHERE source_visit_id IS NOT NULL
        )
    '''

    total_patients = c.execute(f'SELECT COUNT(*) FROM patients p WHERE {_REGISTERED_PATIENT_SQL_FILTER}').fetchone()[0]
    total_scans = c.execute(f'SELECT COUNT(*) FROM scans WHERE {active_scan_filter}').fetchone()[0]
    total_visits = c.execute(f'SELECT COUNT(*) FROM visits WHERE {active_visit_filter}').fetchone()[0]
    adult_echo = c.execute(f'SELECT COUNT(*) FROM scans WHERE scan_type = "Adult Echo" AND {active_scan_filter}').fetchone()[0]
    fetal_echo = c.execute(f'SELECT COUNT(*) FROM scans WHERE scan_type = "Fetal Echo" AND {active_scan_filter}').fetchone()[0]
    pediatric_echo = c.execute(f'SELECT COUNT(*) FROM scans WHERE scan_type = "Pediatric Echo" AND {active_scan_filter}').fetchone()[0]

    today_str = date.today().isoformat()
    todays_visits = c.execute(f'SELECT COUNT(*) FROM visits WHERE visit_date LIKE ? AND {active_visit_filter}', (f"{today_str}%",)).fetchone()[0]
    upcoming_visits = c.execute(f'SELECT COUNT(*) FROM visits WHERE date(visit_date) > date("now") AND {active_visit_filter}', ()).fetchone()[0]
    
    conn.close()
    
    return {
        "success": True,
        "data": {
            "total_patients": total_patients,
            "total_scans": total_scans,
            "total_visits": total_visits,
            "adult_echo": adult_echo,
            "fetal_echo": fetal_echo,
            "pediatric_echo": pediatric_echo,
            "todays_visits": todays_visits,
            "upcoming_visits": upcoming_visits,
        }
    }


# Patient Endpoints
_REGISTERED_PATIENT_SQL_FILTER = """
    LOWER(COALESCE(p.registration_status, 'registered')) NOT IN ('pending', 'unregistered')
    AND p.patient_id IS NOT NULL
    AND TRIM(p.patient_id) != ''
    AND UPPER(TRIM(p.patient_id)) NOT IN ('#', 'AUTO', 'PENDING')
"""

_UNREGISTERED_PATIENT_SQL_FILTER = """
    LOWER(COALESCE(p.registration_status, 'registered')) IN ('pending', 'unregistered')
    AND (
        p.patient_id IS NULL
        OR TRIM(p.patient_id) = ''
        OR UPPER(TRIM(p.patient_id)) IN ('#', 'AUTO', 'PENDING')
    )
"""

@app.get('/api/patients')
def get_patients(unregistered_only: bool = Query(False), registered_only: bool = Query(False)):
    conn = get_db()
    if unregistered_only:
        patients = conn.execute(
            f'SELECT p.* FROM patients p WHERE {_UNREGISTERED_PATIENT_SQL_FILTER} ORDER BY p.id DESC'
        ).fetchall()
    elif registered_only:
        patients = conn.execute(
            f'SELECT p.* FROM patients p WHERE {_REGISTERED_PATIENT_SQL_FILTER} ORDER BY p.id DESC'
        ).fetchall()
    else:
        patients = conn.execute('SELECT * FROM patients ORDER BY id DESC').fetchall()
    visit_counts = {}
    for r in conn.execute('SELECT patient_id, COUNT(*) as c FROM visits GROUP BY patient_id').fetchall():
        visit_counts[str(r['patient_id'])] = r['c']

    result = []
    for p in patients:
        row_dict = _map_patient_row(p)
        c1 = visit_counts.get(str(p['id']), 0)
        c2 = visit_counts.get(str(p['patient_id']), 0)
        row_dict['visit_count'] = c1 if str(p['id']) == str(p['patient_id']) else (c1 + c2)
        result.append(row_dict)
    conn.close()
    return {"success": True, "data": result}

@app.get('/api/patients/{patient_id}')
def get_patient(patient_id: str):
    conn = get_db()
    if patient_id.isdigit():
        patient = conn.execute('SELECT * FROM patients WHERE id = ? OR patient_id = ?', (int(patient_id), patient_id)).fetchone()
    else:
        patient = conn.execute('SELECT * FROM patients WHERE patient_id = ?', (patient_id,)).fetchone()
    conn.close()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    return {"success": True, "data": _map_patient_row(patient)}

def _compute_next_patient_id(conn):
    settings_row = conn.execute(
        'SELECT id_mode, next_number, prefix, pad_length FROM settings WHERE id = 1'
    ).fetchone()
    id_mode = (settings_row['id_mode'] if settings_row and settings_row['id_mode'] else 'Increase Serial No. one by one')
    raw_prefix = (settings_row['prefix'] if settings_row and settings_row['prefix'] is not None else 'TM')
    prefix = str(raw_prefix).strip() or 'TM'
    pad_len = int(settings_row['pad_length'] if settings_row and settings_row['pad_length'] is not None else 6)
    configured_next = int(settings_row['next_number'] if settings_row and settings_row['next_number'] is not None else 1)

    pattern = re.compile(rf'^{re.escape(prefix)}(\d+)$', re.IGNORECASE)
    rows = conn.execute('SELECT patient_id FROM patients WHERE patient_id IS NOT NULL').fetchall()
    max_seq = 0
    for r in rows:
        pid_val = str(r['patient_id'] or '').strip()
        m = pattern.match(pid_val)
        if m:
            try:
                num = int(m.group(1))
                if num > max_seq:
                    max_seq = num
            except ValueError:
                pass

    next_seq = max_seq + 1 if max_seq > 0 else configured_next
    while True:
        candidate = f"{prefix}{str(next_seq).zfill(pad_len)}"
        exists = conn.execute(
            'SELECT 1 FROM patients WHERE UPPER(patient_id) = UPPER(?)',
            (candidate,),
        ).fetchone()
        if not exists:
            return candidate, next_seq, id_mode, prefix, pad_len
        next_seq += 1


@app.post('/api/patients')
def create_patient(data: dict):
    conn = get_db()
    cursor = conn.cursor()
    
    pending_registration = (
        bool(data.get('pending_registration'))
        or str(data.get('registration_status') or '').strip().lower() == 'pending'
    )
    auto_generate_id = bool(data.get('auto_generate_id'))
    requested_patient_id = str(data.get('patient_id') or '').strip()
    if requested_patient_id.upper() in ('#', 'AUTO', 'PENDING'):
        requested_patient_id = ''
    
    salutation = data.get('salutation', '')
    first_name = data.get('first_name', '')
    middle_name = data.get('middle_name', '')
    last_name = data.get('last_name', '')
    gender = data.get('gender', 'M')
    age = int(data.get('age')) if data.get('age') and str(data.get('age')).isdigit() else None
    age_unit = data.get('age_unit') or 'Years'
    dob = data.get('dob', '')
    mobile = data.get('mobile', '')
    phone1 = data.get('phone1', '')
    phone2 = data.get('phone2', '')
    email = data.get('email', '')
    street = data.get('street') or data.get('address') or ''
    area = data.get('area', '')
    area_po = data.get('area_po', '')
    taluk = data.get('taluk', '')
    city = data.get('district_city') or data.get('city') or ''
    state = data.get('state', '')
    pincode = data.get('zip_code') or data.get('pincode') or ''
    country = data.get('country', 'India')
    ethnic_origin = data.get('ethnic_origin', '')
    aadhar_number = data.get('aadhaar_no') or data.get('aadhar_number') or ''
    abha_number = data.get('abha_number', '')
    blood_group = data.get('blood_group', '')
    parent_spouse_name = data.get('parent_spouse_name', '')
    marital_status = data.get('marital_status', '')
    occupation = data.get('occupation', '')
    religion = data.get('religion', '')
    nationality = data.get('nationality', 'Indian')
    emergency_contact_name = data.get('emergency_contact_name', '')
    emergency_contact_phone = data.get('emergency_contact_phone', '')
    emergency_contact_relation = data.get('emergency_contact_relation', '')
    fax = data.get('fax', '')
    family_doctor = data.get('family_doctor', '')
    referred_by = data.get('referred_by', '')
    raw_reg_date = str(data.get('registration_date') or '').strip()
    if raw_reg_date and len(raw_reg_date) > 10:
        registration_date = _normalize_utc_iso(raw_reg_date)
    else:
        registration_date = _utc_now_iso()
    referred_by_doctor_id = data.get('referred_by_doctor_id')
    address_line_2 = data.get('address_line_2', '')
    allergies = data.get('allergies', '')
    current_medicines = data.get('current_medicines', '')
    chronic_conditions = data.get('chronic_conditions', '')
    insurance_provider = data.get('insurance_provider', '')
    policy_number = data.get('policy_number', '')
    policy_start_date = data.get('policy_start_date', '')
    policy_expiry_date = data.get('policy_expiry_date', '')
    policy_validity = data.get('policy_validity', '')
    
    if not pending_registration and not auto_generate_id and not requested_patient_id:
        conn.close()
        raise HTTPException(status_code=400, detail="ID is required for new patient registration")

    if pending_registration:
        client_request_id = str(data.get('client_request_id') or '').strip() or None
        try:
            if client_request_id:
                existing_req = conn.execute(
                    'SELECT * FROM patients WHERE client_request_id = ?',
                    (client_request_id,),
                ).fetchone()
                if existing_req:
                    return {"success": True, "data": _map_patient_row(existing_req)}
            conn.execute('BEGIN IMMEDIATE')
            cursor.execute('''
                INSERT INTO patients (
                    patient_id, salutation, first_name, middle_name, last_name, gender, age, age_unit, dob,
                    mobile, phone1, phone2, email, address, street, area, area_po, taluk,
                    city, district_city, state, pincode, zip_code, country, ethnic_origin,
                    aadhar_number, abha_number, blood_group, marital_status, occupation,
                    religion, nationality, emergency_contact_name, emergency_contact_phone,
                    emergency_contact_relation, fax, family_doctor, referred_by, registration_date, referred_by_doctor_id,
                    address_line_2, allergies, current_medicines, chronic_conditions,
                    insurance_provider, policy_number, policy_start_date, policy_expiry_date, policy_validity,
                    registration_status, client_request_id, parent_spouse_name
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                None, salutation, first_name, middle_name, last_name, gender, age, age_unit, dob,
                mobile, phone1, phone2, email, street, street, area, area_po, taluk,
                city, city, state, pincode, pincode, country, ethnic_origin,
                aadhar_number, abha_number, blood_group, marital_status, occupation,
                religion, nationality, emergency_contact_name, emergency_contact_phone,
                emergency_contact_relation, fax, family_doctor, referred_by, registration_date, referred_by_doctor_id,
                address_line_2, allergies, current_medicines, chronic_conditions,
                insurance_provider, policy_number, policy_start_date, policy_expiry_date, policy_validity,
                'pending', client_request_id, parent_spouse_name
            ))
            new_id = cursor.lastrowid
            conn.commit()
            inserted = conn.execute('SELECT * FROM patients WHERE id = ?', (new_id,)).fetchone()
            return {"success": True, "data": _map_patient_row(inserted)}
        except HTTPException:
            conn.rollback()
            raise
        except Exception as e:
            conn.rollback()
            raise HTTPException(status_code=500, detail=f"Unable to create patient record: {e}")
        finally:
            conn.close()

    max_attempts = 5
    for attempt in range(max_attempts):
        try:
            conn.execute('BEGIN IMMEDIATE')
            candidate_id, seq_num, id_mode, prefix, _ = _compute_next_patient_id(conn)
            use_auto = auto_generate_id and (not requested_patient_id or id_mode != 'Manual ID')
            if use_auto and requested_patient_id:
                req_exists = conn.execute(
                    'SELECT 1 FROM patients WHERE UPPER(patient_id) = UPPER(?)',
                    (requested_patient_id,),
                ).fetchone()
                patient_id = candidate_id if req_exists else requested_patient_id
            else:
                patient_id = candidate_id if use_auto else requested_patient_id

            if not use_auto:
                dup = conn.execute(
                    'SELECT 1 FROM patients WHERE UPPER(patient_id) = UPPER(?)',
                    (patient_id,),
                ).fetchone()
                if dup:
                    conn.rollback()
                    conn.close()
                    raise HTTPException(status_code=400, detail="This ID is already assigned to another patient")

            cursor.execute('''
                INSERT INTO patients (
                    patient_id, salutation, first_name, middle_name, last_name, gender, age, age_unit, dob,
                    mobile, phone1, phone2, email, address, street, area, area_po, taluk,
                    city, district_city, state, pincode, zip_code, country, ethnic_origin,
                    aadhar_number, abha_number, blood_group, marital_status, occupation,
                    religion, nationality, emergency_contact_name, emergency_contact_phone,
                    emergency_contact_relation, fax, family_doctor, referred_by, registration_date, referred_by_doctor_id,
                    address_line_2, allergies, current_medicines, chronic_conditions,
                    insurance_provider, policy_number, policy_start_date, policy_expiry_date, policy_validity, parent_spouse_name
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                patient_id, salutation, first_name, middle_name, last_name, gender, age, age_unit, dob,
                mobile, phone1, phone2, email, street, street, area, area_po, taluk,
                city, city, state, pincode, pincode, country, ethnic_origin,
                aadhar_number, abha_number, blood_group, marital_status, occupation,
                religion, nationality, emergency_contact_name, emergency_contact_phone,
                emergency_contact_relation, fax, family_doctor, referred_by, registration_date, referred_by_doctor_id,
                address_line_2, allergies, current_medicines, chronic_conditions,
                insurance_provider, policy_number, policy_start_date, policy_expiry_date, policy_validity, parent_spouse_name
            ))
            new_id = cursor.lastrowid

            # Advance settings next_number when an auto ID is assigned or a prefixed ID advances the sequence
            setting = conn.execute('SELECT next_number FROM settings WHERE id = 1').fetchone()
            if setting:
                m = re.match(rf'^{re.escape(prefix)}(\d+)$', str(patient_id).strip(), re.IGNORECASE)
                if m:
                    assigned_seq = int(m.group(1))
                    next_val = max(int(setting['next_number'] or 1), assigned_seq + 1)
                    conn.execute('UPDATE settings SET next_number = ? WHERE id = 1', (next_val,))
                elif use_auto:
                    next_val = max(int(setting['next_number'] or 1) + 1, seq_num + 1)
                    conn.execute('UPDATE settings SET next_number = ? WHERE id = 1', (next_val,))

            conn.commit()
            inserted = conn.execute('SELECT * FROM patients WHERE id = ?', (new_id,)).fetchone()
            conn.close()
            return {"success": True, "data": _map_patient_row(inserted)}
        except sqlite3.IntegrityError:
            conn.rollback()
            if not (auto_generate_id or not requested_patient_id or id_mode != 'Manual ID') or attempt == max_attempts - 1:
                conn.close()
                raise HTTPException(status_code=400, detail="Patient ID already exists")

# Role Authorization Helpers (Doctor and Clinician maintained as separate role identities)
def is_doctor_role(role: Optional[str]) -> bool:
    if not role:
        return False
    r = str(role).strip().lower()
    if any(k in r for k in ['front', 'desk', 'reception', 'intake', 'assistant']):
        return False
    if 'clinician' in r:
        return False
    return any(k in r for k in ['doctor', 'clinical', 'founder', 'physician', 'cardiologist', 'specialist', 'sonographer'])

def is_clinician_role(role: Optional[str]) -> bool:
    if not role:
        return False
    r = str(role).strip().lower()
    if any(k in r for k in ['front', 'desk', 'reception', 'intake', 'assistant']):
        return False
    return 'clinician' in r

def is_frontdesk_role(role: Optional[str]) -> bool:
    if not role:
        return False
    r = str(role).strip().lower()
    return any(k in r for k in ['front', 'desk', 'reception', 'intake', 'assistant'])

def has_clinical_access(role: Optional[str]) -> bool:
    return is_doctor_role(role) or is_clinician_role(role)

@app.get('/api/auth/role-accounts')
def auth_role_accounts():
    conn = get_db()
    rows = conn.execute(
        'SELECT id, first_name, last_name, user_name, email, user_type FROM users WHERE inactive = 0 ORDER BY id ASC'
    ).fetchall()
    conn.close()

    accounts = {'doctor': None, 'clinician': None, 'frontdesk': None}
    for row in rows:
        u = dict(row)
        role = u.get('user_type') or ''
        email = u.get('email') or u.get('user_name') or ''
        if not email:
            continue
        full_name = f"{u.get('first_name') or ''} {u.get('last_name') or ''}".strip() or u.get('user_name') or ''
        entry = {'id': u.get('id'), 'name': full_name, 'email': email, 'role': role}

        if is_frontdesk_role(role) and not accounts['frontdesk']:
            accounts['frontdesk'] = entry
        elif is_clinician_role(role) and not accounts['clinician']:
            accounts['clinician'] = entry
        elif is_doctor_role(role) and not accounts['doctor']:
            # Prefer Founder/Doctor primary account if present
            accounts['doctor'] = entry
        elif is_doctor_role(role) and str(role).strip().lower() in ('founder', 'doctor'):
            accounts['doctor'] = entry

    return {'success': True, 'data': accounts}

@app.post('/api/auth/login')
def auth_login(data: dict):
    login_id = str(data.get('email') or data.get('user_name') or '').strip().lower()
    password = str(data.get('password') or '')
    selected_role = str(data.get('selected_role') or '').strip().lower()
    if not login_id or not password:
        raise HTTPException(status_code=400, detail="Email/username and password are required.")
    conn = get_db()
    user = conn.execute(
        'SELECT * FROM users WHERE (LOWER(email) = ? OR LOWER(user_name) = ?) AND inactive = 0',
        (login_id, login_id)
    ).fetchone()
    conn.close()
    if not user or not user['password'] or user['password'] != password:
        raise HTTPException(status_code=401, detail="Invalid credentials.")
    u = dict(user)
    role = u.get('user_type') or 'Doctor'

    if selected_role == 'doctor' and not is_doctor_role(role):
        raise HTTPException(status_code=403, detail="Selected role (Doctor) does not match this account's assigned role.")
    if selected_role == 'clinician' and not is_clinician_role(role):
        raise HTTPException(status_code=403, detail="Selected role (Clinician) does not match this account's assigned role.")
    if selected_role in ('frontdesk', 'front desk', 'front desk assistant') and not is_frontdesk_role(role):
        raise HTTPException(status_code=403, detail="Selected role (Front Desk Assistant) does not match this account's assigned role.")

    full_name = f"{u.get('first_name') or ''} {u.get('last_name') or ''}".strip() or u.get('user_name')
    return {
        "success": True,
        "data": {
            "id": u.get("id"),
            "name": full_name,
            "role": role,
            "email": u.get("email") or '',
            "userName": u.get("user_name") or '',
            "initials": u.get("initials") or '',
        }
    }

@app.patch('/api/patients/{patient_id}/first-name')
@app.put('/api/patients/{patient_id}/first-name')
def update_patient_first_name(patient_id: str, data: dict, request: Request):
    caller_role = (
        data.get('role')
        or request.headers.get('x-user-role')
        or request.headers.get('role')
        or ''
    )
    performed_by = (
        data.get('performed_by')
        or request.headers.get('x-user-name')
        or 'Doctor'
    )

    # 1. Strict Doctor / Clinician role authorization check
    if not has_clinical_access(caller_role):
        raise HTTPException(
            status_code=403,
            detail="Unauthorized: Only users with Doctor or Clinician role can edit patient first name."
        )

    # 2. Validation
    new_first_name = (data.get('first_name') or '').strip()
    if not new_first_name:
        raise HTTPException(
            status_code=400,
            detail="First name cannot be empty."
        )

    # 3. Patient lookup by numeric id or patient_id
    conn = get_db()
    if patient_id.isdigit():
        patient = conn.execute('SELECT * FROM patients WHERE id = ? OR patient_id = ?', (int(patient_id), patient_id)).fetchone()
    else:
        patient = conn.execute('SELECT * FROM patients WHERE patient_id = ?', (patient_id,)).fetchone()

    if not patient:
        conn.close()
        raise HTTPException(status_code=404, detail="Patient not found.")

    patient_db_id = patient['id']
    old_first_name = patient['first_name'] or ''

    # 4. Atomic update of ONLY first_name and updated_at
    cursor = conn.cursor()
    cursor.execute('''
        UPDATE patients
        SET first_name = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    ''', (new_first_name, patient_db_id))

    # 5. Maintain audit log of who changed the name and when
    cursor.execute('''
        INSERT INTO audit_logs (
            entity_type, entity_id, action, field_name, old_value, new_value, performed_by, role
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ''', (
        'patient',
        str(patient_db_id),
        'update_first_name',
        'first_name',
        old_first_name,
        new_first_name,
        performed_by,
        caller_role
    ))

    conn.commit()

    updated = conn.execute('SELECT * FROM patients WHERE id = ?', (patient_db_id,)).fetchone()
    conn.close()

    return {
        "success": True,
        "message": f"Patient first name successfully updated to '{new_first_name}'",
        "data": _map_patient_row(updated)
    }

@app.get('/api/patients/{patient_id}/audit-logs')
def get_patient_audit_logs(patient_id: str):
    conn = get_db()
    if patient_id.isdigit():
        patient = conn.execute('SELECT id FROM patients WHERE id = ? OR patient_id = ?', (int(patient_id), patient_id)).fetchone()
    else:
        patient = conn.execute('SELECT id FROM patients WHERE patient_id = ?', (patient_id,)).fetchone()
    if not patient:
        conn.close()
        raise HTTPException(status_code=404, detail="Patient not found.")
    logs = conn.execute('SELECT * FROM audit_logs WHERE entity_type = "patient" AND entity_id = ? ORDER BY id DESC', (str(patient['id']),)).fetchall()
    conn.close()
    return {"success": True, "data": [dict(log) for log in logs]}

@app.put('/api/patients/{patient_id}')
def update_patient(patient_id: int, data: dict, request: Request = None):
    conn = get_db()
    cursor = conn.cursor()

    existing = conn.execute('SELECT * FROM patients WHERE id = ?', (patient_id,)).fetchone()
    if not existing:
        conn.close()
        raise HTTPException(status_code=404, detail="Patient not found")

    caller_role = data.get('role') or (request.headers.get('x-user-role') if request else '') or ''
    requested_first_name = data.get('first_name')
    target_first_name = existing['first_name']

    # If first_name is being altered, enforce Doctor/Clinician authorization
    if requested_first_name is not None and requested_first_name.strip() != (existing['first_name'] or '').strip():
        if not has_clinical_access(caller_role):
            conn.close()
            raise HTTPException(
                status_code=403,
                detail="Unauthorized: Only users with Doctor or Clinician role can edit patient first name."
            )
        target_first_name = requested_first_name.strip()
        cursor.execute('''
            INSERT INTO audit_logs (
                entity_type, entity_id, action, field_name, old_value, new_value, performed_by, role
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ''', (
            'patient',
            str(patient_id),
            'update_first_name',
            'first_name',
            existing['first_name'] or '',
            target_first_name,
            data.get('performed_by') or (request.headers.get('x-user-name') if request else 'Doctor') or 'Doctor',
            caller_role
        ))
    
    street = data.get('street') or data.get('address') or ''
    city = data.get('district_city') or data.get('city') or ''
    pincode = data.get('zip_code') or data.get('pincode') or ''
    aadhar_number = data.get('aadhaar_no') or data.get('aadhar_number') or ''
    age = int(data.get('age')) if data.get('age') and str(data.get('age')).isdigit() else None
    age_unit = data.get('age_unit') or 'Years'
    
    try:
        cursor.execute('''
            UPDATE patients SET
                patient_id = ?, salutation = ?, first_name = ?, middle_name = ?, last_name = ?, gender = ?,
                age = ?, age_unit = ?, dob = ?, mobile = ?, phone1 = ?, phone2 = ?, email = ?,
                address = ?, street = ?, area = ?, area_po = ?, taluk = ?, city = ?, district_city = ?,
                state = ?, pincode = ?, zip_code = ?, country = ?, ethnic_origin = ?, aadhar_number = ?,
                abha_number = ?, blood_group = ?, marital_status = ?, occupation = ?,
                religion = ?, nationality = ?, emergency_contact_name = ?,
                emergency_contact_phone = ?, emergency_contact_relation = ?, fax = ?, family_doctor = ?,
                referred_by = ?, registration_date = ?, referred_by_doctor_id = ?,
                address_line_2 = COALESCE(?, address_line_2),
                allergies = COALESCE(?, allergies),
                current_medicines = COALESCE(?, current_medicines),
                chronic_conditions = COALESCE(?, chronic_conditions),
                insurance_provider = COALESCE(?, insurance_provider),
                policy_number = COALESCE(?, policy_number),
                policy_start_date = COALESCE(?, policy_start_date),
                policy_expiry_date = COALESCE(?, policy_expiry_date),
                policy_validity = COALESCE(?, policy_validity),
                relationship_contact_number = COALESCE(?, relationship_contact_number),
                parent_spouse_name = COALESCE(?, parent_spouse_name),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        ''', (
            data.get('patient_id'), data.get('salutation'), target_first_name, data.get('middle_name'),
            data.get('last_name'), data.get('gender'), age, age_unit, data.get('dob'), data.get('mobile'),
            data.get('phone1'), data.get('phone2'), data.get('email'), street, street, data.get('area'),
            data.get('area_po'), data.get('taluk'), city, city, data.get('state'), pincode, pincode,
            data.get('country', 'India'), data.get('ethnic_origin'), aadhar_number, data.get('abha_number'),
            data.get('blood_group'), data.get('marital_status'), data.get('occupation'), data.get('religion'),
            data.get('nationality', 'Indian'), data.get('emergency_contact_name'), data.get('emergency_contact_phone'),
            data.get('emergency_contact_relation'), data.get('fax'), data.get('family_doctor'), data.get('referred_by'),
            data.get('registration_date'), data.get('referred_by_doctor_id'),
            data.get('address_line_2'), data.get('allergies'), data.get('current_medicines'), data.get('chronic_conditions'),
            data.get('insurance_provider'), data.get('policy_number'), data.get('policy_start_date'), data.get('policy_expiry_date'),
            data.get('policy_validity'), data.get('relationship_contact_number'), data.get('parent_spouse_name'), patient_id
        ))

        if cursor.rowcount == 0:
            conn.close()
            raise HTTPException(status_code=404, detail="Patient not found")

        conn.commit()
        updated = conn.execute('SELECT * FROM patients WHERE id = ?', (patient_id,)).fetchone()
        conn.close()
        return {"success": True, "data": _map_patient_row(updated)}
    except sqlite3.IntegrityError:
        conn.close()
        raise HTTPException(status_code=400, detail="Patient ID already exists")

@app.delete('/api/patients/{patient_id}')
def delete_patient(patient_id: int):
    conn = get_db()
    cursor = conn.cursor()
    completed_scan = conn.execute(
        '''
        SELECT 1 FROM scans
        WHERE patient_id = ?
          AND LOWER(COALESCE(status, '')) IN (
              'completed', 'report completed', 'report finalized', 'report dispatch', 'report dispatched'
          )
        LIMIT 1
        ''',
        (patient_id,),
    ).fetchone()
    completed_report = conn.execute(
        '''
        SELECT 1 FROM clinical_reports
        WHERE patient_id = ?
          AND LOWER(COALESCE(status, '')) IN (
              'completed', 'report completed', 'report finalized', 'report dispatch', 'report dispatched'
          )
        LIMIT 1
        ''',
        (patient_id,),
    ).fetchone()
    if completed_scan or completed_report:
        conn.close()
        raise HTTPException(
            status_code=403,
            detail="Cannot delete a patient who has a completed or finalized report.",
        )
    cursor.execute('DELETE FROM visits WHERE patient_id = ?', (patient_id,))
    cursor.execute('DELETE FROM scans WHERE patient_id = ?', (patient_id,))
    cursor.execute('DELETE FROM patients WHERE id = ?', (patient_id,))
    conn.commit()
    conn.close()
    return {"success": True, "message": "Patient deleted successfully"}


@app.get('/api/visits/{visit_id}/conversion-draft')
def get_conversion_draft(visit_id: int):
    conn = get_db()
    row = conn.execute('SELECT * FROM conversion_drafts WHERE visit_id = ?', (visit_id,)).fetchone()
    conn.close()
    if not row:
        return {"success": True, "data": None}
    d = dict(row)
    try:
        draft_obj = json.loads(d.get('draft_json') or '{}')
    except Exception:
        draft_obj = {}
    return {
        "success": True,
        "data": {
            "id": d["id"],
            "visit_id": d["visit_id"],
            "patient_id": d.get("patient_id"),
            "step_index": d.get("step_index", 0),
            "draft": draft_obj,
            "updated_at": d.get("updated_at"),
        },
    }


@app.put('/api/visits/{visit_id}/conversion-draft')
def save_conversion_draft(visit_id: int, data: dict = Body(...)):
    conn = get_db()
    existing_visit = conn.execute('SELECT id, patient_id FROM visits WHERE id = ?', (visit_id,)).fetchone()
    if not existing_visit:
        conn.close()
        raise HTTPException(status_code=404, detail="Appointment not found")

    draft_payload = data.get('draft') if isinstance(data.get('draft'), dict) else {}
    step_index = int(data.get('step_index') or 0)
    patient_id = data.get('patient_id') or existing_visit['patient_id']
    draft_json = json.dumps(draft_payload)

    conn.execute(
        '''
        INSERT INTO conversion_drafts (visit_id, patient_id, step_index, draft_json, updated_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(visit_id) DO UPDATE SET
            patient_id = excluded.patient_id,
            step_index = excluded.step_index,
            draft_json = excluded.draft_json,
            updated_at = CURRENT_TIMESTAMP
        ''',
        (visit_id, patient_id, step_index, draft_json),
    )
    conn.commit()
    row = conn.execute('SELECT * FROM conversion_drafts WHERE visit_id = ?', (visit_id,)).fetchone()
    conn.close()
    return {
        "success": True,
        "data": {
            "visit_id": visit_id,
            "patient_id": row["patient_id"],
            "step_index": row["step_index"],
            "draft": draft_payload,
            "updated_at": row["updated_at"],
        },
    }


@app.delete('/api/visits/{visit_id}/conversion-draft')
def delete_conversion_draft(visit_id: int):
    conn = get_db()
    conn.execute('DELETE FROM conversion_drafts WHERE visit_id = ?', (visit_id,))
    conn.commit()
    conn.close()
    return {"success": True}


@app.post('/api/patients/{patient_id}/convert-to-registered')
def convert_to_registered_patient(patient_id: str, data: Optional[dict] = Body(None)):
    conn = get_db()
    cursor = conn.cursor()
    placeholder_ids = {'', '#', 'AUTO', 'PENDING', '01', '001'}
    payload = data if isinstance(data, dict) else {}

    try:
        conn.execute('BEGIN IMMEDIATE')
        if str(patient_id).isdigit():
            existing = conn.execute(
                'SELECT * FROM patients WHERE id = ? OR patient_id = ?',
                (int(patient_id), str(patient_id)),
            ).fetchone()
        else:
            existing = conn.execute(
                'SELECT * FROM patients WHERE patient_id = ?',
                (str(patient_id),),
            ).fetchone()

        if not existing:
            conn.rollback()
            conn.close()
            raise HTTPException(status_code=404, detail="Patient record not found")

        existing_dict = dict(existing)
        current_pid = str(existing_dict.get('patient_id') or '').strip()
        existing_status = str(existing_dict.get('registration_status') or '').strip().lower()
        if existing_status != 'pending' and current_pid.upper() not in placeholder_ids:
            conn.rollback()
            conn.close()
            raise HTTPException(
                status_code=409,
                detail=f"Patient is already registered with ID {current_pid}",
            )

        new_patient_id, seq_num, _, prefix, _ = _compute_next_patient_id(conn)
        requested_pid = str(payload.get('patient_id') or '').strip()
        if requested_pid and requested_pid.upper() not in placeholder_ids:
            conflict = conn.execute(
                'SELECT 1 FROM patients WHERE UPPER(patient_id) = UPPER(?) AND id != ?',
                (requested_pid, existing_dict['id']),
            ).fetchone()
            if not conflict:
                new_patient_id = requested_pid

        # Merge optional registration fields while preserving existing values if omitted
        def pick(key, fallback_key=None):
            val = payload.get(key)
            if val is None and fallback_key:
                val = payload.get(fallback_key)
            if val is not None:
                return val
            return existing_dict.get(key)

        cursor.execute(
            '''
            UPDATE patients SET
                patient_id = ?,
                registration_status = 'registered',
                converted_from_pending = 1,
                salutation = ?,
                first_name = ?,
                last_name = ?,
                gender = ?,
                dob = ?,
                age = ?,
                age_unit = ?,
                blood_group = ?,
                marital_status = ?,
                ethnic_origin = ?,
                occupation = ?,
                mobile = ?,
                phone1 = ?,
                phone2 = ?,
                email = ?,
                emergency_contact_relation = ?,
                emergency_contact_phone = ?,
                relationship_contact_number = ?,
                street = ?,
                address = ?,
                address_line_2 = ?,
                area = ?,
                taluk = ?,
                city = ?,
                district_city = ?,
                state = ?,
                pincode = ?,
                zip_code = ?,
                country = ?,
                allergies = ?,
                current_medicines = ?,
                chronic_conditions = ?,
                notes = ?,
                family_doctor = ?,
                referred_by = ?,
                insurance_provider = ?,
                policy_number = ?,
                policy_start_date = ?,
                policy_expiry_date = ?,
                policy_validity = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            ''',
            (
                new_patient_id,
                pick('salutation'),
                pick('first_name'),
                pick('last_name'),
                pick('gender'),
                pick('dob'),
                pick('age'),
                pick('age_unit') or 'Years',
                pick('blood_group'),
                pick('marital_status'),
                pick('ethnic_origin'),
                pick('occupation'),
                pick('mobile', 'phone1'),
                pick('phone1', 'mobile'),
                pick('phone2'),
                pick('email'),
                pick('emergency_contact_relation'),
                pick('emergency_contact_phone'),
                pick('relationship_contact_number'),
                pick('street', 'address'),
                pick('address', 'street'),
                pick('address_line_2', 'area'),
                pick('area', 'address_line_2'),
                pick('taluk'),
                pick('city', 'district_city'),
                pick('district_city', 'city'),
                pick('state'),
                pick('pincode', 'zip_code'),
                pick('zip_code', 'pincode'),
                pick('country') or 'India',
                pick('allergies'),
                pick('current_medicines'),
                pick('chronic_conditions'),
                pick('notes'),
                pick('family_doctor', 'referred_by'),
                pick('referred_by', 'family_doctor'),
                pick('insurance_provider'),
                pick('policy_number'),
                pick('policy_start_date'),
                pick('policy_expiry_date'),
                pick('policy_validity'),
                existing_dict['id'],
            ),
        )

        # Update consultation & billing fields on the linked visit if provided, without altering S.No or appointment details
        visit_id = payload.get('visit_id')
        if visit_id is not None and str(visit_id).strip().isdigit():
            v_updates = []
            v_params = []
            for b_key in ('total_fee', 'final_fee', 'payment_method', 'invoice_number', 'consultant_doctor', 'referral_doctor'):
                if b_key in payload and payload.get(b_key) is not None and payload.get(b_key) != '':
                    v_updates.append(f'{b_key} = ?')
                    v_params.append(payload.get(b_key))
            if payload.get('visit_notes') is not None and str(payload.get('visit_notes')).strip() != '':
                v_updates.append('notes = ?')
                v_params.append(str(payload.get('visit_notes')).strip())
            if not str(payload.get('invoice_number') or '').strip() and (
                payload.get('total_fee') not in (None, '')
                or payload.get('final_fee') not in (None, '')
                or payload.get('payment_method')
            ):
                auto_inv = f"INV-{datetime.now().strftime('%Y')}-{str(int(visit_id)).zfill(6)}"
                v_updates.append('invoice_number = ?')
                v_params.append(auto_inv)
            if v_updates:
                v_updates.append('updated_at = CURRENT_TIMESTAMP')
                v_params.extend([int(visit_id), existing_dict['id']])
                cursor.execute(
                    f"UPDATE visits SET {', '.join(v_updates)} WHERE id = ? AND patient_id = ?",
                    v_params,
                )
            cursor.execute('DELETE FROM conversion_drafts WHERE visit_id = ?', (int(visit_id),))

        cursor.execute(
            '''
            INSERT INTO audit_logs (
                entity_type, entity_id, action, field_name, old_value, new_value, performed_by, role
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ''',
            ('patient', str(existing_dict['id']), 'convert_to_registered', 'patient_id', current_pid or '#', new_patient_id, payload.get('performed_by') or 'Front Desk / Staff', payload.get('role') or 'front_desk'),
        )
        cursor.execute(
            "UPDATE scans SET patient_display_id = ? WHERE patient_id = ? AND (patient_display_id IS NULL OR UPPER(TRIM(patient_display_id)) IN ('', '#', 'AUTO', 'PENDING', '01', '001'))",
            (new_patient_id, existing_dict['id']),
        )

        setting = conn.execute('SELECT next_number FROM settings WHERE id = 1').fetchone()
        if setting:
            m = re.match(rf'^{re.escape(prefix)}(\d+)$', str(new_patient_id).strip(), re.IGNORECASE)
            if m:
                assigned_seq = int(m.group(1))
                conn.execute('UPDATE settings SET next_number = ? WHERE id = 1', (assigned_seq + 1,))
            else:
                next_val = max(int(setting['next_number'] or 1) + 1, seq_num + 1)
                conn.execute('UPDATE settings SET next_number = ? WHERE id = 1', (next_val,))

        conn.commit()
        updated = conn.execute('SELECT * FROM patients WHERE id = ?', (existing_dict['id'],)).fetchone()
        return {"success": True, "data": _map_patient_row(updated)}
    except HTTPException:
        conn.rollback()
        raise
    except sqlite3.IntegrityError:
        conn.rollback()
        raise HTTPException(status_code=409, detail="Unable to assign unique Patient ID; please retry")
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Unable to convert patient record: {e}")
    finally:
        conn.close()


@app.post('/api/patients/{patient_id}/revert-to-unregistered')
def revert_to_unregistered_patient(patient_id: str, request: Request = None):
    conn = get_db()
    cursor = conn.cursor()

    try:
        conn.execute('BEGIN IMMEDIATE')
        if str(patient_id).isdigit():
            existing = conn.execute(
                'SELECT * FROM patients WHERE id = ? OR patient_id = ?',
                (int(patient_id), str(patient_id)),
            ).fetchone()
        else:
            existing = conn.execute(
                'SELECT * FROM patients WHERE patient_id = ?',
                (str(patient_id),),
            ).fetchone()

        if not existing:
            conn.rollback()
            conn.close()
            raise HTTPException(status_code=404, detail="Patient record not found")

        existing_status = str(existing['registration_status'] or 'registered').strip().lower()
        old_pid = str(existing['patient_id'] or '').strip()

        if existing_status == 'pending' or not old_pid:
            conn.rollback()
            conn.close()
            raise HTTPException(status_code=409, detail="Patient is already unregistered.")

        # Safety checks for dependent clinical/appointment records
        report_count = conn.execute(
            'SELECT COUNT(*) FROM clinical_reports WHERE patient_id = ? OR patient_id = ?',
            (str(existing['id']), old_pid),
        ).fetchone()[0]
        if report_count > 0:
            conn.rollback()
            conn.close()
            raise HTTPException(
                status_code=400,
                detail="Cannot revert: clinical reports have already been created for this patient.",
            )

        active_scan_count = conn.execute(
            "SELECT COUNT(*) FROM scans WHERE patient_id = ? AND LOWER(COALESCE(status, 'draft')) != 'draft'",
            (existing['id'],),
        ).fetchone()[0]
        if active_scan_count > 0:
            conn.rollback()
            conn.close()
            raise HTTPException(
                status_code=400,
                detail="Cannot revert: active or completed echo scans are linked to this patient.",
            )

        media_count = conn.execute(
            'SELECT COUNT(*) FROM media_records WHERE patient_id = ?',
            (str(existing['id']),),
        ).fetchone()[0]
        if media_count > 0:
            conn.rollback()
            conn.close()
            raise HTTPException(
                status_code=400,
                detail="Cannot revert: uploaded clinical media files are linked to this patient.",
            )

        visit_count = conn.execute(
            'SELECT COUNT(*) FROM visits WHERE patient_id = ?',
            (existing['id'],),
        ).fetchone()[0]
        if visit_count > 1:
            conn.rollback()
            conn.close()
            raise HTTPException(
                status_code=400,
                detail="Cannot revert: multiple appointments are linked to this registered patient ID.",
            )

        # Revert status and clear patient_id, then sync settings.next_number to the actual next available sequence
        cursor.execute(
            "UPDATE patients SET patient_id = NULL, registration_status = 'pending', converted_from_pending = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (existing['id'],),
        )
        cursor.execute(
            'UPDATE scans SET patient_display_id = NULL WHERE patient_id = ?',
            (existing['id'],),
        )
        _, next_seq_after_revert, _, _, _ = _compute_next_patient_id(conn)
        cursor.execute('UPDATE settings SET next_number = ? WHERE id = 1', (next_seq_after_revert,))

        caller_role = (request.headers.get('x-user-role') if request else '') or 'front_desk'
        caller_name = (request.headers.get('x-user-name') if request else '') or 'Front Desk / Staff'
        cursor.execute(
            '''
            INSERT INTO audit_logs (
                entity_type, entity_id, action, field_name, old_value, new_value, performed_by, role
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ''',
            ('patient', str(existing['id']), 'revert_to_unregistered', 'patient_id', old_pid, '#', caller_name, caller_role),
        )

        conn.commit()
        updated = conn.execute('SELECT * FROM patients WHERE id = ?', (existing['id'],)).fetchone()
        conn.close()
        return {"success": True, "data": _map_patient_row(updated)}
    except HTTPException:
        raise
    except sqlite3.IntegrityError:
        conn.rollback()
        conn.close()
        raise HTTPException(status_code=409, detail="Unable to revert patient registration; please retry")

# Visits Endpoints
@app.get('/api/visits')
def get_all_visits(registered_only: bool = Query(False), unregistered_only: bool = Query(False)):
    conn = get_db()
    if registered_only:
        visits = conn.execute(
            f'''
            SELECT v.* FROM visits v
            INNER JOIN patients p ON v.patient_id = p.id
            WHERE {_REGISTERED_PATIENT_SQL_FILTER}
            ORDER BY v.id DESC
            '''
        ).fetchall()
    elif unregistered_only:
        visits = conn.execute(
            f'''
            SELECT v.* FROM visits v
            INNER JOIN patients p ON v.patient_id = p.id
            WHERE {_UNREGISTERED_PATIENT_SQL_FILTER}
            ORDER BY v.id DESC
            '''
        ).fetchall()
    else:
        visits = conn.execute('SELECT * FROM visits ORDER BY id DESC').fetchall()
    conn.close()
    return {"success": True, "data": [_map_visit_row(v) for v in visits]}

@app.get('/api/visits/next-serial')
def get_next_visit_serial():
    conn = get_db()
    row = conn.execute(
        '''
        SELECT COUNT(*) AS active_count FROM visits
        WHERE id NOT IN (
            SELECT source_visit_id FROM visits WHERE source_visit_id IS NOT NULL
        )
        '''
    ).fetchone()
    conn.close()
    next_s_no = int((row['active_count'] if row else 0) or 0) + 1
    return {"success": True, "data": {"next_s_no": next_s_no}}


@app.get('/api/patients/{patient_id}/visits')
def get_visits(patient_id: int, registered_only: bool = Query(False), unregistered_only: bool = Query(False)):
    conn = get_db()
    if registered_only:
        visits = conn.execute(
            f'''
            SELECT v.* FROM visits v
            INNER JOIN patients p ON v.patient_id = p.id
            WHERE v.patient_id = ? AND {_REGISTERED_PATIENT_SQL_FILTER}
            ORDER BY v.id DESC
            ''',
            (patient_id,),
        ).fetchall()
    elif unregistered_only:
        visits = conn.execute(
            f'''
            SELECT v.* FROM visits v
            INNER JOIN patients p ON v.patient_id = p.id
            WHERE v.patient_id = ? AND {_UNREGISTERED_PATIENT_SQL_FILTER}
            ORDER BY v.id DESC
            ''',
            (patient_id,),
        ).fetchall()
    else:
        visits = conn.execute('SELECT * FROM visits WHERE patient_id = ? ORDER BY id DESC', (patient_id,)).fetchall()
    conn.close()
    return {"success": True, "data": [_map_visit_row(v) for v in visits]}

@app.post('/api/patients/{patient_id}/visits')
def add_visit(patient_id: int, data: dict):
    conn = get_db()
    cursor = conn.cursor()

    try:
        existing_patient = conn.execute('SELECT id FROM patients WHERE id = ?', (patient_id,)).fetchone()
        if not existing_patient:
            raise HTTPException(status_code=404, detail="Patient not found")
    
        visit_date = data.get('visit_date') or datetime.now(IST_TZ).isoformat()
        source_visit_id = data.get('source_visit_id')
        if not source_visit_id:
            _validate_not_past_ist_date(visit_date)
        scan_type = data.get('scan_type') or data.get('visit_type', 'Adult Echo')
        visit_type = scan_type
        report_template = data.get('report_template', 'Standard Echo Report')
        doctor_id = data.get('doctor_id')
        diagnosis = data.get('diagnosis', '')
        notes = data.get('notes', '')
        referral_doctor = data.get('referral_doctor', '')
        image_count = int(data.get('image_count', 0)) if str(data.get('image_count', 0)).isdigit() else 0
        avi = int(data.get('avi', 0)) if str(data.get('avi', 0)).isdigit() else 0
        pregnancy = int(data.get('pregnancy', 0)) if str(data.get('pregnancy', 0)).isdigit() else 0
        ob = data.get('ob', '')
        consultation_type = data.get('consultation_type', '')
        consultant_doctor = data.get('consultant_doctor', '')
        appointment_type = data.get('appointment_type') or scan_type
        appointment_status = data.get('appointment_status') or ('Draft' if data.get('is_draft') else 'Scheduled')
        raw_total_fee = data.get('total_fee')
        total_fee = float(raw_total_fee) if raw_total_fee not in (None, '') else None
        raw_final_fee = data.get('final_fee')
        final_fee = float(raw_final_fee) if raw_final_fee not in (None, '') else None
        payment_method = data.get('payment_method', '')
        invoice_number = str(data.get('invoice_number') or '').strip()
        is_draft = 1 if data.get('is_draft') else 0

        client_request_id = str(data.get('client_request_id') or '').strip() or None
        if client_request_id:
            existing_req = conn.execute(
                'SELECT * FROM visits WHERE client_request_id = ?',
                (client_request_id,),
            ).fetchone()
            if existing_req:
                return {"success": True, "data": _map_visit_row(existing_req)}

        if source_visit_id is not None and str(source_visit_id).strip().isdigit():
            existing_src = conn.execute(
                'SELECT * FROM visits WHERE source_visit_id = ?',
                (int(source_visit_id),),
            ).fetchone()
            if existing_src:
                return {"success": True, "data": _map_visit_row(existing_src)}

        # Prevent accidental duplicate submission within 30 seconds for the same patient/slot
        if not source_visit_id:
            recent_dup = conn.execute(
                '''
                SELECT * FROM visits
                WHERE patient_id = ?
                  AND COALESCE(visit_date, '') = COALESCE(?, '')
                  AND COALESCE(scan_type, '') = COALESCE(?, '')
                  AND COALESCE(appointment_type, '') = COALESCE(?, '')
                  AND COALESCE(is_draft, 0) = ?
                  AND created_at >= datetime('now', '-30 seconds')
                ORDER BY id DESC LIMIT 1
                ''',
                (patient_id, visit_date, scan_type, appointment_type, is_draft),
            ).fetchone()
            if recent_dup:
                return {"success": True, "data": _map_visit_row(recent_dup)}

            # Enforce one active appointment/visit per day per patient
            visit_day = str(visit_date or '').strip()[:10]
            if re.match(r'^\d{4}-\d{2}-\d{2}$', visit_day):
                same_day_existing = conn.execute(
                    '''
                    SELECT id, s_no, visit_date FROM visits
                    WHERE patient_id = ?
                      AND substr(COALESCE(visit_date, ''), 1, 10) = ?
                      AND LOWER(COALESCE(appointment_status, '')) NOT IN ('cancelled', 'canceled')
                      AND id NOT IN (
                          SELECT source_visit_id FROM visits WHERE source_visit_id IS NOT NULL
                      )
                    LIMIT 1
                    ''',
                    (patient_id, visit_day),
                ).fetchone()
                if same_day_existing:
                    raise HTTPException(
                        status_code=409,
                        detail=f"This patient already has an appointment/visit scheduled on {visit_day}. Only one appointment per day per patient is allowed."
                    )

        visit_id = None
        for attempt in range(5):
            try:
                conn.execute('BEGIN IMMEDIATE')
                max_row = conn.execute('SELECT COALESCE(MAX(s_no), 0) AS max_s_no FROM visits').fetchone()
                next_s_no = int((max_row['max_s_no'] if max_row else 0) or 0) + 1
                requested_s_no = data.get('s_no')
                if attempt == 0 and requested_s_no is not None and str(requested_s_no).isdigit() and int(requested_s_no) > 0:
                    cand_s_no = int(requested_s_no)
                    exists_s_no = conn.execute('SELECT 1 FROM visits WHERE s_no = ?', (cand_s_no,)).fetchone()
                    s_no = next_s_no if exists_s_no else cand_s_no
                else:
                    s_no = next_s_no

                max_vno_row = conn.execute(
                    'SELECT COALESCE(MAX(visit_number), 0) AS max_vno FROM visits WHERE patient_id = ?',
                    (patient_id,),
                ).fetchone()
                next_visit_number = int((max_vno_row['max_vno'] if max_vno_row else 0) or 0) + 1

                cursor.execute('''
                    INSERT INTO visits (
                        patient_id, visit_date, visit_type, doctor_id, diagnosis, notes, referral_doctor,
                        scan_type, report_template, image_count, avi, pregnancy, ob,
                        consultation_type, consultant_doctor, appointment_type, appointment_status,
                        total_fee, final_fee, payment_method, invoice_number, is_draft, s_no, visit_number, source_visit_id, client_request_id
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ''', (
                    patient_id, visit_date, visit_type, doctor_id, diagnosis, notes, referral_doctor,
                    scan_type, report_template, image_count, avi, pregnancy, ob,
                    consultation_type, consultant_doctor, appointment_type, appointment_status,
                    total_fee, final_fee, payment_method, invoice_number, is_draft, s_no, next_visit_number, source_visit_id, client_request_id
                ))
                visit_id = cursor.lastrowid
                break
            except sqlite3.IntegrityError:
                conn.rollback()
                if attempt == 4:
                    raise HTTPException(status_code=500, detail="Unable to assign unique appointment S.No")

        if not invoice_number and (total_fee is not None or final_fee is not None or payment_method):
            auto_inv = f"INV-{datetime.now().strftime('%Y')}-{str(visit_id).zfill(6)}"
            cursor.execute('UPDATE visits SET invoice_number = ? WHERE id = ?', (auto_inv, visit_id))
        if source_visit_id is not None and str(source_visit_id).strip().isdigit():
            cursor.execute(
                "UPDATE visits SET appointment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (appointment_status or 'Not Started', int(source_visit_id)),
            )

        # Ensure linked scan row(s) exist for non-draft, non-cancelled Echo Scan visits
        # so Today's Scans and Priority updates work immediately without relying solely on a second client call.
        if not is_draft and str(appointment_status or '').strip().lower() not in ('cancelled', 'canceled'):
            raw_scan_types = [s.strip() for s in str(scan_type or '').split(',') if s.strip()]
            echo_scan_types = [
                st for st in raw_scan_types
                if st.lower() not in ('consultation', 'doctor consultation')
            ]
            if echo_scan_types:
                p_disp_row = conn.execute('SELECT patient_id FROM patients WHERE id = ?', (patient_id,)).fetchone()
                p_disp_id = (p_disp_row['patient_id'] if p_disp_row and p_disp_row['patient_id'] else '') or ''
                scan_dt_val = visit_date or datetime.now().isoformat()
                raw_appt_st = str(appointment_status or '').strip()
                scan_status_val = 'Scan not started' if raw_appt_st.lower() in ('', 'scheduled', 'not started', 'scan not started') else raw_appt_st
                for st in echo_scan_types:
                    existing_scan = conn.execute(
                        '''
                        SELECT id FROM scans
                        WHERE visit_id = ? AND LOWER(COALESCE(scan_type, '')) = LOWER(?)
                        LIMIT 1
                        ''',
                        (visit_id, st),
                    ).fetchone()
                    if existing_scan:
                        continue

                    if source_visit_id is not None and str(source_visit_id).strip().isdigit():
                        source_scan = conn.execute(
                            '''
                            SELECT id, status FROM scans
                            WHERE visit_id = ? AND LOWER(COALESCE(scan_type, '')) = LOWER(?)
                            ORDER BY id ASC LIMIT 1
                            ''',
                            (int(source_visit_id), st),
                        ).fetchone()
                        if source_scan:
                            current_scan_status = str(source_scan['status'] or '').strip()
                            next_scan_status = (
                                scan_status_val
                                if current_scan_status.lower() in ('', 'pending', 'scheduled', 'not started', 'scan not started', 'draft')
                                else current_scan_status
                            )
                            cursor.execute(
                                '''
                                UPDATE scans
                                SET visit_id = ?,
                                    patient_display_id = CASE WHEN COALESCE(TRIM(?), '') != '' THEN ? ELSE patient_display_id END,
                                    scan_date = ?,
                                    status = ?,
                                    referralDoctor = CASE WHEN COALESCE(TRIM(?), '') != '' THEN ? ELSE referralDoctor END,
                                    primaryConsultant = CASE WHEN COALESCE(TRIM(?), '') != '' THEN ? ELSE primaryConsultant END,
                                    updated_at = CURRENT_TIMESTAMP
                                WHERE id = ?
                                ''',
                                (
                                    visit_id,
                                    p_disp_id, p_disp_id,
                                    scan_dt_val,
                                    next_scan_status,
                                    referral_doctor or '', referral_doctor or '',
                                    consultant_doctor or '', consultant_doctor or '',
                                    source_scan['id'],
                                ),
                            )
                            continue

                    cursor.execute('''
                        INSERT INTO scans (
                            patient_id, patient_display_id, visit_id, scan_type, scan_date,
                            findings, conclusion, status, abnormal, ambiguity, growthAbnormality, normal, normalVariant,
                            indication, diagnosis, referralDoctor, primaryConsultant,
                            signedByLeft, signedByRight, typedBy, reviewedBy, icdCode,
                            priority, priority_set_by
                        )
                        VALUES (?, ?, ?, ?, ?, '', '', ?, 0, 0, 0, 1, 0, '', '', ?, ?, '', '', '', '', '', 'normal', 'frontdesk')
                    ''', (
                        patient_id, p_disp_id, visit_id, st, scan_dt_val,
                        scan_status_val, referral_doctor or '', consultant_doctor or '',
                    ))

        pname = _patient_display_name(conn, patient_id)
        _create_notification(
            conn,
            target_role='front_desk',
            category='Appointment',
            title='New Appointment Booked',
            message=f"{pname} scheduled for {scan_type} on {str(visit_date).replace('T', ' ')[:16]}.",
            priority='normal',
            patient_id=str(patient_id),
            visit_id=str(visit_id),
            link=f"/visits?patient={patient_id}",
            event_key=f"visit_created:{visit_id}",
        )
        conn.commit()
        inserted = conn.execute('SELECT * FROM visits WHERE id = ?', (visit_id,)).fetchone()
        return {"success": True, "data": _map_visit_row(inserted)}
    except HTTPException:
        conn.rollback()
        raise
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Unable to add visit: {e}")
    finally:
        conn.close()

@app.post('/api/visits/{visit_id}/cancel')
def cancel_visit(visit_id: int):
    conn = get_db()
    existing = conn.execute('SELECT * FROM visits WHERE id = ?', (visit_id,)).fetchone()
    if not existing:
        conn.close()
        raise HTTPException(status_code=404, detail="Appointment not found")

    current_status = str(existing['appointment_status'] or '').strip().lower()
    if current_status == 'cancelled':
        conn.close()
        raise HTTPException(status_code=409, detail="Appointment is already cancelled")

    conn.execute(
        "UPDATE visits SET appointment_status = 'Cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (visit_id,),
    )
    patient_id = existing['patient_id']
    if existing['source_visit_id']:
        conn.execute(
            "UPDATE visits SET appointment_status = 'Cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (existing['source_visit_id'],),
        )
    conn.execute(
        "UPDATE visits SET appointment_status = 'Cancelled', updated_at = CURRENT_TIMESTAMP WHERE source_visit_id = ?",
        (visit_id,),
    )

    pname = _patient_display_name(conn, patient_id)
    scan_type = existing['scan_type'] or existing['visit_type'] or 'Appointment'
    _create_notification(
        conn,
        target_role='front_desk',
        category='Appointment',
        title='Patient Appointment Cancelled',
        message=f"{pname}'s {scan_type} appointment was cancelled.",
        priority='urgent',
        patient_id=str(patient_id),
        visit_id=str(visit_id),
        link=f"/appointments?patient={patient_id}",
        event_key=f"visit_cancelled:{visit_id}",
    )
    conn.commit()
    updated = conn.execute('SELECT * FROM visits WHERE id = ?', (visit_id,)).fetchone()
    conn.close()
    return {"success": True, "data": _map_visit_row(updated)}

@app.put('/api/patients/{patient_id}/visits/{visit_id}')
def update_visit(patient_id: int, visit_id: int, data: dict):
    conn = get_db()
    cursor = conn.cursor()
    
    if data.get('visit_date'):
        _validate_not_past_ist_date(data.get('visit_date'))

    existing_visit = conn.execute('SELECT * FROM visits WHERE id = ? AND patient_id = ?', (visit_id, patient_id)).fetchone()
    scan_type = data.get('scan_type') or data.get('visit_type') or (existing_visit['scan_type'] if existing_visit else 'Adult Echo')
    report_template = data.get('report_template') if 'report_template' in data else (existing_visit['report_template'] if existing_visit else 'Standard Echo Report')
    raw_total_fee = data.get('total_fee') if 'total_fee' in data else (existing_visit['total_fee'] if existing_visit else None)
    total_fee = float(raw_total_fee) if raw_total_fee not in (None, '') else None
    raw_final_fee = data.get('final_fee') if 'final_fee' in data else (existing_visit['final_fee'] if existing_visit else None)
    final_fee = float(raw_final_fee) if raw_final_fee not in (None, '') else None
    payment_method = data.get('payment_method') if 'payment_method' in data else (existing_visit['payment_method'] if existing_visit else '')
    invoice_number = str(data.get('invoice_number') if 'invoice_number' in data else (existing_visit['invoice_number'] if existing_visit else '') or '').strip()
    appointment_status = data.get('appointment_status') if 'appointment_status' in data else (existing_visit['appointment_status'] if existing_visit else None)

    cursor.execute('''
        UPDATE visits SET
            visit_date = COALESCE(?, visit_date),
            visit_type = ?, doctor_id = COALESCE(?, doctor_id), diagnosis = COALESCE(?, diagnosis), notes = COALESCE(?, notes),
            referral_doctor = COALESCE(?, referral_doctor), scan_type = ?, report_template = ?,
            image_count = COALESCE(?, image_count), avi = COALESCE(?, avi), pregnancy = COALESCE(?, pregnancy), ob = COALESCE(?, ob),
            appointment_status = COALESCE(?, appointment_status),
            total_fee = ?, final_fee = ?, payment_method = ?, invoice_number = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND patient_id = ?
    ''', (
        data.get('visit_date'), scan_type, data.get('doctor_id'),
        data.get('diagnosis'), data.get('notes'), data.get('referral_doctor'),
        scan_type, report_template,
        data.get('image_count'), data.get('avi'), data.get('pregnancy'),
        data.get('ob'), appointment_status, total_fee, final_fee, payment_method, invoice_number, visit_id, patient_id
    ))

    if appointment_status is not None:
        if existing_visit and existing_visit['source_visit_id']:
            cursor.execute(
                'UPDATE visits SET appointment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
                (appointment_status, existing_visit['source_visit_id']),
            )
        cursor.execute(
            'UPDATE visits SET appointment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE source_visit_id = ?',
            (appointment_status, visit_id),
        )

    pname = _patient_display_name(conn, patient_id)
    status_str = str(data.get('status') or '').strip().lower()
    new_date = str(data.get('visit_date') or '')
    old_date = str(existing_visit['visit_date'] or '') if existing_visit else ''
    if status_str in ('cancelled', 'canceled'):
        _create_notification(
            conn, target_role='front_desk', category='Appointment',
            title='Patient Appointment Cancelled',
            message=f"{pname}'s {scan_type} appointment was cancelled.",
            priority='urgent', patient_id=str(patient_id), visit_id=str(visit_id),
            link=f"/visits?patient={patient_id}", event_key=f"visit_cancelled:{visit_id}:{new_date}",
        )
    elif status_str in ('no-show', 'no_show', 'noshow', 'did not arrive'):
        _create_notification(
            conn, target_role='front_desk', category='Appointment',
            title='Patient Did Not Arrive (No-Show)',
            message=f"{pname} did not arrive for {scan_type} appointment.",
            priority='urgent', patient_id=str(patient_id), visit_id=str(visit_id),
            link=f"/visits?patient={patient_id}", event_key=f"visit_noshow:{visit_id}",
        )
    elif status_str in ('modification_requested', 'cancellation_requested'):
        _create_notification(
            conn, target_role='front_desk', category='Appointment',
            title='Appointment Modification Request',
            message=f"Modification or cancellation requested for {pname}'s {scan_type} visit.",
            priority='normal', patient_id=str(patient_id), visit_id=str(visit_id),
            link=f"/visits?patient={patient_id}", event_key=f"visit_modreq:{visit_id}:{status_str}",
        )
    elif (old_date and new_date and old_date != new_date) or status_str == 'rescheduled':
        _create_notification(
            conn, target_role='front_desk', category='Appointment',
            title='Patient Appointment Rescheduled',
            message=f"{pname}'s {scan_type} appointment rescheduled to {new_date.replace('T', ' ')[:16]}.",
            priority='normal', patient_id=str(patient_id), visit_id=str(visit_id),
            link=f"/visits?patient={patient_id}", event_key=f"visit_rescheduled:{visit_id}:{new_date}",
        )
    
    conn.commit()
    updated = conn.execute('SELECT * FROM visits WHERE id = ?', (visit_id,)).fetchone()
    conn.close()
    return {"success": True, "data": dict(updated)}

@app.delete('/api/patients/{patient_id}/visits/{visit_id}')
def delete_visit(patient_id: int, visit_id: int):
    conn = get_db()
    cursor = conn.cursor()

    try:
        existing_visit = conn.execute(
            'SELECT * FROM visits WHERE id = ? AND patient_id = ?',
            (visit_id, patient_id),
        ).fetchone()
        if not existing_visit:
            raise HTTPException(status_code=404, detail="Appointment not found")

        cursor.execute(
            'UPDATE visits SET source_visit_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE source_visit_id = ?',
            (visit_id,),
        )
        cursor.execute(
            'DELETE FROM clinical_reports WHERE scan_id IN (SELECT id FROM scans WHERE visit_id = ?)',
            (visit_id,),
        )
        cursor.execute('DELETE FROM scans WHERE visit_id = ?', (visit_id,))
        cursor.execute('DELETE FROM media_records WHERE visit_id = ?', (str(visit_id),))
        _ensure_notifications_table(conn)
        cursor.execute('DELETE FROM notifications WHERE visit_id = ?', (str(visit_id),))
        cursor.execute('DELETE FROM visits WHERE id = ? AND patient_id = ?', (visit_id, patient_id))
        conn.commit()
        return {"success": True, "message": "Appointment deleted successfully", "deleted_visit_id": visit_id}
    except HTTPException:
        conn.rollback()
        raise
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Unable to delete appointment: {e}")
    finally:
        conn.close()

def _map_scan_row(scan_row):
    if not scan_row:
        return None
    d = dict(scan_row)
    findings = d.get('findings') or ''
    if findings.strip().startswith('{') and findings.strip().endswith('}'):
        try:
            parsed = json.loads(findings)
            if 'adult_echo_report' in parsed:
                d['adult_echo_report'] = parsed['adult_echo_report']
            elif parsed.get('scan_type') == 'Adult Echo' or d.get('scan_type') == 'Adult Echo':
                d['adult_echo_report'] = parsed

            if 'pediatric_echo_report' in parsed:
                d['pediatric_echo_report'] = parsed['pediatric_echo_report']
            elif parsed.get('scan_type') == 'Pediatric Echo' or d.get('scan_type') == 'Pediatric Echo':
                d['pediatric_echo_report'] = parsed

            if 'fetal_echo_report' in parsed:
                d['fetal_echo_report'] = parsed['fetal_echo_report']
            elif parsed.get('scan_type') == 'Fetal Echo' or d.get('scan_type') == 'Fetal Echo':
                d['fetal_echo_report'] = parsed
        except Exception:
            pass
    raw_po = d.get('print_options_json')
    if isinstance(raw_po, str) and raw_po.strip().startswith('{'):
        try:
            d['print_options'] = json.loads(raw_po)
        except Exception:
            d['print_options'] = None
    else:
        d['print_options'] = None
    d['print_options_confirmed'] = bool(d.get('print_options_confirmed'))
    return d

# Scans Endpoints
@app.get('/api/scans')
def get_scans(registered_only: bool = Query(False)):
    conn = get_db()
    superseded_filter = '''
        (s.visit_id IS NULL OR s.visit_id NOT IN (
            SELECT source_visit_id FROM visits WHERE source_visit_id IS NOT NULL
        ))
    '''
    if registered_only:
        scans = conn.execute(
            f'''
            SELECT s.* FROM scans s
            INNER JOIN patients p ON s.patient_id = p.id
            WHERE {_REGISTERED_PATIENT_SQL_FILTER}
              AND {superseded_filter}
            ORDER BY s.id DESC
            '''
        ).fetchall()
    else:
        scans = conn.execute(
            f'''
            SELECT s.* FROM scans s
            WHERE {superseded_filter}
            ORDER BY s.id DESC
            '''
        ).fetchall()
    conn.close()
    return {"success": True, "data": [_map_scan_row(s) for s in scans]}

@app.get('/api/scans/{scan_id}')
def get_scan(scan_id: int):
    conn = get_db()
    scan = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
    conn.close()
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")
    return {"success": True, "data": _map_scan_row(scan)}

@app.get('/api/scans/patient/{patient_id}')
def get_scans_by_patient(patient_id: int):
    conn = get_db()
    scans = conn.execute('SELECT * FROM scans WHERE patient_id = ? ORDER BY id DESC', (patient_id,)).fetchall()
    conn.close()
    return {"success": True, "data": [_map_scan_row(s) for s in scans]}

@app.post('/api/scans')
def create_scan(data: dict):
    conn = get_db()
    cursor = conn.cursor()

    try:
        patient_id = data.get('patient_id')
        patient_display_id = data.get('patient_display_id', '')
        raw_visit_id = data.get('visit_id')
        if raw_visit_id is not None and str(raw_visit_id).strip() != '':
            visit_id = int(raw_visit_id) if str(raw_visit_id).strip().isdigit() else raw_visit_id
        else:
            visit_id = None
        scan_type = data.get('scan_type', 'Adult Echo')
        scan_date = data.get('scan_date') or datetime.now().isoformat()
        findings = data.get('findings', '')
        if 'adult_echo_report' in data:
            findings = json.dumps(data['adult_echo_report'])
        elif 'pediatric_echo_report' in data:
            findings = json.dumps(data['pediatric_echo_report'])
        elif 'fetal_echo_report' in data:
            findings = json.dumps(data['fetal_echo_report'])

        conclusion = data.get('conclusion', '')
        status = data.get('status') or 'Scan not started'
        abnormal = 1 if data.get('abnormal') else 0
        ambiguity = 1 if data.get('ambiguity') else 0
        growthAbnormality = 1 if data.get('growthAbnormality') else 0
        normal = 1 if data.get('normal', True) else 0
        normalVariant = 1 if data.get('normalVariant') else 0
        indication = data.get('indication', '')
        diagnosis = data.get('diagnosis', '')
        referralDoctor = data.get('referralDoctor', '')
        primaryConsultant = data.get('primaryConsultant', '')
        signedByLeft = data.get('signedByLeft', '')
        signedByRight = data.get('signedByRight', '')
        typedBy = data.get('typedBy', '')
        reviewedBy = data.get('reviewedBy', '')
        icdCode = data.get('icdCode', '')

        conn.execute('BEGIN IMMEDIATE')

        if visit_id is not None:
            existing_for_visit = conn.execute(
                '''
                SELECT * FROM scans
                WHERE visit_id = ? AND LOWER(COALESCE(scan_type, '')) = LOWER(COALESCE(?, ''))
                ORDER BY id DESC LIMIT 1
                ''',
                (visit_id, scan_type),
            ).fetchone()
            if existing_for_visit:
                conn.rollback()
                return {"success": True, "data": _map_scan_row(existing_for_visit)}

            # Check if this visit was converted from a source appointment that already has a matching scan
            visit_row = conn.execute(
                'SELECT id, source_visit_id FROM visits WHERE id = ?',
                (visit_id,),
            ).fetchone()
            if visit_row and visit_row['source_visit_id'] is not None:
                source_scan = conn.execute(
                    '''
                    SELECT * FROM scans
                    WHERE visit_id = ? AND LOWER(COALESCE(scan_type, '')) = LOWER(COALESCE(?, ''))
                    ORDER BY id ASC LIMIT 1
                    ''',
                    (visit_row['source_visit_id'], scan_type),
                ).fetchone()
                if source_scan:
                    cursor.execute(
                        'UPDATE scans SET visit_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
                        (visit_id, source_scan['id']),
                    )
                    conn.commit()
                    relinked = conn.execute('SELECT * FROM scans WHERE id = ?', (source_scan['id'],)).fetchone()
                    return {"success": True, "data": _map_scan_row(relinked)}

            # Check if this visit_id was already superseded by a converted visit that has a matching scan
            converted_visit = conn.execute(
                'SELECT id FROM visits WHERE source_visit_id = ? LIMIT 1',
                (visit_id,),
            ).fetchone()
            if converted_visit:
                converted_scan = conn.execute(
                    '''
                    SELECT * FROM scans
                    WHERE visit_id = ? AND LOWER(COALESCE(scan_type, '')) = LOWER(COALESCE(?, ''))
                    ORDER BY id ASC LIMIT 1
                    ''',
                    (converted_visit['id'], scan_type),
                ).fetchone()
                if converted_scan:
                    conn.rollback()
                    return {"success": True, "data": _map_scan_row(converted_scan)}
        else:
            recent_dup_scan = conn.execute(
                '''
                SELECT * FROM scans
                WHERE patient_id = ?
                  AND LOWER(COALESCE(scan_type, '')) = LOWER(COALESCE(?, ''))
                  AND COALESCE(scan_date, '') = COALESCE(?, '')
                  AND created_at >= datetime('now', '-30 seconds')
                ORDER BY id DESC LIMIT 1
                ''',
                (patient_id, scan_type, scan_date),
            ).fetchone()
            if recent_dup_scan:
                conn.rollback()
                return {"success": True, "data": _map_scan_row(recent_dup_scan)}

        try:
            cursor.execute('''
                INSERT INTO scans (
                    patient_id, patient_display_id, visit_id, scan_type, scan_date, findings, conclusion, status,
                    abnormal, ambiguity, growthAbnormality, normal, normalVariant, indication, diagnosis,
                    referralDoctor, primaryConsultant, signedByLeft, signedByRight, typedBy, reviewedBy, icdCode
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                patient_id, patient_display_id, visit_id, scan_type, scan_date, findings, conclusion, status,
                abnormal, ambiguity, growthAbnormality, normal, normalVariant, indication, diagnosis,
                referralDoctor, primaryConsultant, signedByLeft, signedByRight, typedBy, reviewedBy, icdCode
            ))
        except sqlite3.IntegrityError:
            conn.rollback()
            if visit_id is not None:
                existing_for_visit = conn.execute(
                    '''
                    SELECT * FROM scans
                    WHERE visit_id = ? AND LOWER(COALESCE(scan_type, '')) = LOWER(COALESCE(?, ''))
                    ORDER BY id DESC LIMIT 1
                    ''',
                    (visit_id, scan_type),
                ).fetchone()
                if existing_for_visit:
                    return {"success": True, "data": _map_scan_row(existing_for_visit)}
            raise

        scan_id = cursor.lastrowid
        icd_entries_from_payload = data.get('icdComments')
        if icd_entries_from_payload is None:
            icd_entries_from_payload = _extract_icd_entries_from_findings(findings)
        if isinstance(icd_entries_from_payload, list) and icd_entries_from_payload:
            _sync_scan_icd_codes(conn, scan_id, icd_entries_from_payload, update_findings_json=True)
        _emit_clinical_study_notifications(
            conn, patient_id=patient_id, visit_id=visit_id, scan_id=scan_id,
            scan_type=scan_type, status=status, abnormal=bool(abnormal), is_new=True,
        )
        conn.commit()
        inserted = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
        return {"success": True, "data": _map_scan_row(inserted)}
    except HTTPException:
        conn.rollback()
        raise
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Unable to create scan: {e}")
    finally:
        conn.close()

def _sync_visit_status_for_scan(conn, visit_id, scan_status):
    if not visit_id or not scan_status:
        return
    # For combined (Echo Scan + Doctor Consultation) visits, keep scan and
    # consultation statuses independent by not overwriting visits.appointment_status.
    visit_row = conn.execute(
        'SELECT appointment_type, scan_type, visit_type FROM visits WHERE id = ?',
        (visit_id,),
    ).fetchone()
    if visit_row:
        type_str = f"{visit_row['appointment_type'] or ''} {visit_row['scan_type'] or ''} {visit_row['visit_type'] or ''}".lower()
        if 'both' in type_str or 'consultation' in type_str:
            return
    norm = str(scan_status).strip().lower()
    if norm in ('completed', 'scan completed', 'report in progress', 'report completed', 'report finalized', 'report dispatch'):
        conn.execute(
            '''
            UPDATE visits
            SET appointment_status = 'Completed', updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
              AND LOWER(COALESCE(appointment_status, '')) NOT IN ('cancelled', 'canceled', 'no show', 'no-show', 'draft')
            ''',
            (visit_id,),
        )
    elif norm in ('in progress', 'scan in progress', 'scan not started', 'scan pending', 'pending', 'draft'):
        conn.execute(
            '''
            UPDATE visits
            SET appointment_status = 'Scheduled', updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
              AND LOWER(COALESCE(appointment_status, '')) = 'completed'
            ''',
            (visit_id,),
        )


def _is_report_finalized(row) -> bool:
    if not row:
        return False
    row_dict = dict(row) if not isinstance(row, dict) else row
    if row_dict.get('is_finalized') in (True, 1):
        return True
    raw_findings = row_dict.get('findings') or ''
    if isinstance(raw_findings, str) and raw_findings.strip().startswith('{'):
        try:
            parsed = json.loads(raw_findings)
            if isinstance(parsed, dict) and (
                parsed.get('isFinalized') is True
                or parsed.get('finalized') is True
                or parsed.get('is_finalized') is True
            ):
                return True
        except Exception:
            pass
    return False

def _extract_caller_role(request: Request = None, data: dict = None) -> str:
    headers = getattr(request, 'headers', {}) if request else {}
    header_role = (
        headers.get('x-user-role') or headers.get('X-User-Role') or headers.get('role')
        if hasattr(headers, 'get') else ''
    )
    body_role = data.get('role') if isinstance(data, dict) else ''
    nested_role = (
        data.get('data', {}).get('role')
        if isinstance(data, dict) and isinstance(data.get('data'), dict) else ''
    )
    return str(body_role or header_role or nested_role or '').strip()


def _is_visit_report_finalized(conn, visit_id) -> bool:
    vid_str = str(visit_id or '').strip()
    if not vid_str or not vid_str.isdigit():
        return False
    vid = int(vid_str)
    for s in conn.execute('SELECT * FROM scans WHERE visit_id = ?', (vid,)).fetchall():
        if _is_report_finalized(s):
            return True
        linked = conn.execute('SELECT * FROM clinical_reports WHERE scan_id = ? ORDER BY id DESC LIMIT 1', (s['id'],)).fetchone()
        if _is_report_finalized(linked):
            return True
    return False


@app.put('/api/scans/{scan_id}')
def update_scan(scan_id: int, data: dict, request: Request = None):
    caller_role = _extract_caller_role(request, data)
    if is_frontdesk_role(caller_role):
        raise HTTPException(status_code=403, detail="Unauthorized: Front Desk cannot edit clinical scans or reports.")

    conn = get_db()
    cursor = conn.cursor()

    existing_scan = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
    linked_report = conn.execute('SELECT * FROM clinical_reports WHERE scan_id = ? ORDER BY id DESC LIMIT 1', (scan_id,)).fetchone()
    if _is_report_finalized(existing_scan) or _is_report_finalized(linked_report):
        conn.close()
        raise HTTPException(
            status_code=403,
            detail="This report has been finalized and is permanently read-only."
        )
    
    findings = data.get('findings')
    if 'adult_echo_report' in data:
        findings = json.dumps(data['adult_echo_report'])
    elif 'pediatric_echo_report' in data:
        findings = json.dumps(data['pediatric_echo_report'])
    elif 'fetal_echo_report' in data:
        findings = json.dumps(data['fetal_echo_report'])

    cursor.execute('''
        UPDATE scans SET
            patient_id = ?, patient_display_id = ?, visit_id = ?, scan_type = ?, scan_date = ?,
            findings = COALESCE(?, findings), conclusion = ?, status = ?, abnormal = ?, ambiguity = ?,
            growthAbnormality = ?, normal = ?, normalVariant = ?, indication = ?, diagnosis = ?,
            referralDoctor = ?, primaryConsultant = ?, signedByLeft = ?, signedByRight = ?,
            typedBy = ?, reviewedBy = ?, icdCode = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    ''', (
        data.get('patient_id'), data.get('patient_display_id'), data.get('visit_id'),
        data.get('scan_type'), data.get('scan_date'), findings, data.get('conclusion'),
        data.get('status'), 1 if data.get('abnormal') else 0, 1 if data.get('ambiguity') else 0,
        1 if data.get('growthAbnormality') else 0, 1 if data.get('normal') else 0,
        1 if data.get('normalVariant') else 0, data.get('indication'), data.get('diagnosis'),
        data.get('referralDoctor'), data.get('primaryConsultant'), data.get('signedByLeft'),
        data.get('signedByRight'), data.get('typedBy'), data.get('reviewedBy'), data.get('icdCode'), scan_id
    ))
    
    icd_entries_from_payload = data.get('icdComments')
    if icd_entries_from_payload is None:
        icd_entries_from_payload = _extract_icd_entries_from_findings(findings)
    if isinstance(icd_entries_from_payload, list):
        _sync_scan_icd_codes(conn, scan_id, icd_entries_from_payload, update_findings_json=True)
    _sync_visit_status_for_scan(conn, data.get('visit_id') or dict(existing_scan or {}).get('visit_id'), data.get('status'))
    _emit_clinical_study_notifications(
        conn, patient_id=data.get('patient_id'), visit_id=data.get('visit_id'), scan_id=scan_id,
        scan_type=data.get('scan_type') or 'Echo', status=data.get('status') or '',
        abnormal=bool(data.get('abnormal')), is_new=False,
    )
    conn.commit()
    updated = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
    conn.close()
    return {"success": True, "data": _map_scan_row(updated)}


@app.patch('/api/scans/{scan_id}/status')
def update_scan_status(scan_id: int, data: dict, request: Request):
    caller_role = (
        data.get('role')
        or request.headers.get('x-user-role')
        or ''
    )
    raw_status = str(data.get('status') or '').strip().lower()
    status_map = {
        'scan not started': 'Scan not started',
        'not started': 'Scan not started',
        'scheduled': 'Scan not started',
        'scan in progress': 'Scan In Progress',
        'in progress': 'Scan In Progress',
        'in_progress': 'Scan In Progress',
        'inprogress': 'Scan In Progress',
        'scan pending': 'Scan pending',
        'pending': 'Scan pending',
        'draft': 'Scan pending',
        'scan completed': 'Scan completed',
        'completed': 'Scan completed',
        'report in progress': 'Report in progress',
        'report completed': 'Report completed',
        'report finalized': 'Report finalized',
        'report dispatch': 'Report dispatch',
        'report dispatched': 'Report dispatch',
    }
    normalized_status = status_map.get(raw_status)
    if not normalized_status:
        raise HTTPException(status_code=400, detail="Invalid scan status.")

    if not (has_clinical_access(caller_role) or is_frontdesk_role(caller_role)):
        raise HTTPException(status_code=403, detail="Only doctors and front desk can update scan status.")

    conn = get_db()
    scan = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
    if not scan:
        conn.close()
        raise HTTPException(status_code=404, detail="Scan not found")

    if normalized_status in ('Scan not started', 'Scan In Progress', 'Scan pending'):
        linked_report = conn.execute(
            'SELECT * FROM clinical_reports WHERE scan_id = ? ORDER BY id DESC LIMIT 1',
            (scan_id,),
        ).fetchone()
        if _is_report_finalized(scan) or _is_report_finalized(linked_report):
            conn.close()
            raise HTTPException(
                status_code=403,
                detail="This report has been finalized and cannot be reopened.",
            )

    current_raw = str(dict(scan).get('status') or '').strip().lower()
    current_norm = status_map.get(current_raw, 'Scan not started')
    completed_stages = {
        'Scan completed',
        'Report in progress',
        'Report completed',
        'Report finalized',
        'Report dispatch',
    }
    if current_norm in completed_stages and normalized_status in (
        'Scan not started',
        'Scan In Progress',
        'Scan pending',
    ):
        conn.close()
        raise HTTPException(
            status_code=403,
            detail="Once a scan is completed, its status cannot be changed back.",
        )

    # Enforce only one scan in progress at a time across the clinic
    if normalized_status == 'Scan In Progress' and current_norm != 'Scan In Progress':
        active_other = conn.execute(
            '''
            SELECT id, patient_display_id FROM scans
            WHERE id != ?
              AND LOWER(COALESCE(status, '')) IN ('scan in progress', 'in progress', 'in_progress', 'inprogress')
            LIMIT 1
            ''',
            (scan_id,),
        ).fetchone()
        if active_other:
            conn.close()
            raise HTTPException(
                status_code=409,
                detail="Another scan is already in progress. Complete or pause it before starting a new scan.",
            )

    existing_completed_at = dict(scan).get('completed_at')
    completed_at_to_save = existing_completed_at
    if normalized_status == 'Scan completed' and not existing_completed_at:
        completed_at_to_save = _utc_now_iso()

    if current_norm != normalized_status or dict(scan).get('status') != normalized_status or (
        completed_at_to_save and completed_at_to_save != existing_completed_at
    ):
        conn.execute(
            'UPDATE scans SET status = ?, completed_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            (normalized_status, completed_at_to_save, scan_id),
        )
        _sync_visit_status_for_scan(conn, dict(scan).get('visit_id'), normalized_status)
        _emit_clinical_study_notifications(
            conn,
            patient_id=dict(scan).get('patient_id'),
            visit_id=dict(scan).get('visit_id'),
            scan_id=scan_id,
            scan_type=dict(scan).get('scan_type') or 'Echo',
            status=normalized_status,
            abnormal=bool(dict(scan).get('abnormal')),
            is_new=False,
        )
        conn.commit()

    updated = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
    conn.close()
    return {"success": True, "data": _map_scan_row(updated)}


@app.patch('/api/scans/{scan_id}/priority')
def update_scan_priority(scan_id: int, data: dict, request: Request):
    caller_role = (
        data.get('role')
        or request.headers.get('x-user-role')
        or ''
    )
    priority = str(data.get('priority') or '').strip().lower()
    if priority not in ('normal', 'urgent'):
        raise HTTPException(status_code=400, detail="Priority must be 'normal' or 'urgent'.")

    if has_clinical_access(caller_role):
        set_by = 'doctor'
    elif is_frontdesk_role(caller_role):
        set_by = 'frontdesk'
    else:
        raise HTTPException(status_code=403, detail="Only doctors and front desk can change priority.")

    conn = get_db()
    scan = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
    if not scan:
        conn.close()
        raise HTTPException(status_code=404, detail="Scan not found")
    if set_by == 'frontdesk' and (dict(scan).get('priority_set_by') or '') == 'doctor':
        conn.close()
        raise HTTPException(status_code=403, detail="Priority was set by a doctor and can no longer be changed by front desk.")

    conn.execute(
        'UPDATE scans SET priority = ?, priority_set_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        (priority, set_by, scan_id),
    )
    conn.commit()
    updated = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
    conn.close()
    return {"success": True, "data": _map_scan_row(updated)}


@app.patch('/api/visits/{visit_id}/priority')
def update_visit_priority(visit_id: int, data: dict, request: Request):
    caller_role = (
        data.get('role')
        or request.headers.get('x-user-role')
        or ''
    )
    priority = str(data.get('priority') or '').strip().lower()
    if priority not in ('normal', 'urgent'):
        raise HTTPException(status_code=400, detail="Priority must be 'normal' or 'urgent'.")

    if has_clinical_access(caller_role):
        set_by = 'doctor'
    elif is_frontdesk_role(caller_role):
        set_by = 'frontdesk'
    else:
        raise HTTPException(status_code=403, detail="Only doctors and front desk can change priority.")

    conn = get_db()
    visit = conn.execute('SELECT * FROM visits WHERE id = ?', (visit_id,)).fetchone()
    if not visit:
        conn.close()
        raise HTTPException(status_code=404, detail="Visit not found")

    visit_dict = dict(visit)
    scans = conn.execute('SELECT * FROM scans WHERE visit_id = ? ORDER BY id ASC', (visit_id,)).fetchall()
    raw_types = [s.strip() for s in str(visit_dict.get('scan_type') or '').split(',') if s.strip()]
    echo_types = [st for st in raw_types if st.lower() not in ('consultation', 'doctor consultation')]
    is_consult_only = (not scans) and (not echo_types) and (
        'consult' in str(visit_dict.get('visit_type') or '').lower()
        or 'consult' in str(visit_dict.get('appointment_type') or '').lower()
        or any('consult' in st.lower() for st in raw_types)
    )
    if is_consult_only:
        if set_by == 'frontdesk' and (visit_dict.get('priority_set_by') or '') == 'doctor':
            conn.close()
            raise HTTPException(status_code=403, detail="Priority was set by a doctor and can no longer be changed by front desk.")
        conn.execute(
            'UPDATE visits SET priority = ?, priority_set_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            (priority, set_by, visit_id),
        )
        conn.commit()
        updated_visit = conn.execute('SELECT * FROM visits WHERE id = ?', (visit_id,)).fetchone()
        conn.close()
        return {"success": True, "data": dict(updated_visit)}
    if not scans:
        target_scan_type = echo_types[0] if echo_types else (raw_types[0] if raw_types else 'Adult Echo')
        p_disp_row = conn.execute('SELECT patient_id FROM patients WHERE id = ?', (visit_dict.get('patient_id'),)).fetchone()
        p_disp_id = (p_disp_row['patient_id'] if p_disp_row and p_disp_row['patient_id'] else '') or ''
        cursor = conn.cursor()
        cursor.execute('''
            INSERT INTO scans (
                patient_id, patient_display_id, visit_id, scan_type, scan_date,
                findings, conclusion, status, abnormal, ambiguity, growthAbnormality, normal, normalVariant,
                indication, diagnosis, referralDoctor, primaryConsultant,
                signedByLeft, signedByRight, typedBy, reviewedBy, icdCode,
                priority, priority_set_by
            )
            VALUES (?, ?, ?, ?, ?, '', '', ?, 0, 0, 0, 1, 0, '', '', ?, ?, '', '', '', '', '', ?, ?)
        ''', (
            visit_dict.get('patient_id'),
            p_disp_id,
            visit_id,
            target_scan_type,
            visit_dict.get('visit_date') or datetime.now().isoformat(),
            'Scan not started' if str(visit_dict.get('appointment_status') or '').strip().lower() in ('', 'scheduled', 'not started', 'scan not started') else visit_dict.get('appointment_status'),
            visit_dict.get('referral_doctor') or '',
            visit_dict.get('consultant_doctor') or '',
            priority,
            set_by,
        ))
        new_scan_id = cursor.lastrowid
        conn.commit()
        updated = conn.execute('SELECT * FROM scans WHERE id = ?', (new_scan_id,)).fetchone()
        conn.close()
        return {"success": True, "data": _map_scan_row(updated)}

    if set_by == 'frontdesk' and any((dict(s).get('priority_set_by') or '') == 'doctor' for s in scans):
        conn.close()
        raise HTTPException(status_code=403, detail="Priority was set by a doctor and can no longer be changed by front desk.")

    conn.execute(
        'UPDATE visits SET priority = ?, priority_set_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        (priority, set_by, visit_id),
    )
    conn.execute(
        'UPDATE scans SET priority = ?, priority_set_by = ?, updated_at = CURRENT_TIMESTAMP WHERE visit_id = ?',
        (priority, set_by, visit_id),
    )
    conn.commit()
    updated = conn.execute('SELECT * FROM scans WHERE visit_id = ? ORDER BY id ASC LIMIT 1', (visit_id,)).fetchone()
    conn.close()
    return {"success": True, "data": _map_scan_row(updated)}


@app.post('/api/scans/{scan_id}/confirm-print-options')
def confirm_scan_print_options(scan_id: int, data: dict = Body(...), request: Request = None):
    caller_role = _extract_caller_role(request, data)
    if not caller_role or not (is_doctor_role(caller_role) or is_clinician_role(caller_role)):
        raise HTTPException(
            status_code=403,
            detail="Unauthorized: Only a Doctor can confirm print options.",
        )

    conn = get_db()
    existing = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
    if not existing:
        conn.close()
        raise HTTPException(status_code=404, detail="Scan not found")

    raw_sections = data.get('print_sections') or data.get('printSections') or {}
    if not isinstance(raw_sections, dict):
        raw_sections = {}

    sanitized = {
        'gestation': True,
        'structural': True,
        'biometry': bool(raw_sections.get('biometry', True)),
        'doppler': bool(raw_sections.get('doppler', True)),
        'mMode': bool(raw_sections.get('mMode', True)),
        'images': bool(raw_sections.get('images', True)),
        'finalImpression': True,
    }
    confirmed_by = (
        data.get('confirmed_by')
        or (request.headers.get('x-user-name') or request.headers.get('X-User-Name') if request else '')
        or caller_role
    )
    confirmed_at = _utc_now_iso()

    conn.execute(
        '''
        UPDATE scans SET
            print_options_json = ?,
            print_options_confirmed = 1,
            print_options_confirmed_by = ?,
            print_options_confirmed_at = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
        ''',
        (json.dumps(sanitized), str(confirmed_by), confirmed_at, scan_id),
    )
    conn.commit()
    updated = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
    conn.close()
    return {"success": True, "data": _map_scan_row(updated)}


@app.delete('/api/scans/{scan_id}')
def delete_scan(scan_id: int, request: Request = None):
    caller_role = _extract_caller_role(request)
    if is_frontdesk_role(caller_role):
        raise HTTPException(status_code=403, detail="Unauthorized: Front Desk cannot delete clinical scans or reports.")
    conn = get_db()
    existing_scan = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
    linked_report = conn.execute('SELECT * FROM clinical_reports WHERE scan_id = ? ORDER BY id DESC LIMIT 1', (scan_id,)).fetchone()
    if _is_report_finalized(existing_scan) or _is_report_finalized(linked_report):
        conn.close()
        raise HTTPException(status_code=403, detail="This report has been finalized and is permanently read-only.")
    cursor = conn.cursor()
    cursor.execute('DELETE FROM scans WHERE id = ?', (scan_id,))
    conn.commit()
    conn.close()
    return {"success": True, "message": "Scan deleted successfully"}

# Referral Doctors Endpoints
@app.get('/api/referral-doctors')
def get_referral_doctors():
    conn = get_db()
    doctors = conn.execute('SELECT * FROM referral_doctors ORDER BY id DESC').fetchall()
    conn.close()
    return {"success": True, "data": [dict(d) for d in doctors]}

@app.get('/api/referral-doctors/{doctor_id}')
def get_referral_doctor(doctor_id: int):
    conn = get_db()
    doctor = conn.execute('SELECT * FROM referral_doctors WHERE id = ?', (doctor_id,)).fetchone()
    conn.close()
    if not doctor:
        raise HTTPException(status_code=404, detail="Referral doctor not found")
    return {"success": True, "data": dict(doctor)}

@app.post('/api/referral-doctors')
def create_referral_doctor(data: dict):
    conn = get_db()
    cursor = conn.cursor()
    name = (data.get('name') or '').strip()
    if not name:
        if data.get('doctor_type') == 'hospital' or data.get('institution_name'):
            name = (data.get('institution_name') or '').strip()
        else:
            parts = [data.get('salutation'), data.get('first_name'), data.get('middle_name'), data.get('last_name')]
            name = ' '.join(p.strip() for p in parts if p and str(p).strip())
    if not name:
        name = (data.get('hospital') or data.get('parent_institution') or 'Unknown Referral').strip()

    hospital = (data.get('hospital') or data.get('institution_name') or data.get('parent_institution') or '').strip()
    specialty = (data.get('specialty') or data.get('speciality') or '').strip()
    registration_number = (data.get('registration_number') or data.get('reg_no') or '').strip()
    clinic_address = (data.get('clinic_address') or data.get('district_city') or data.get('street') or '').strip()
    phone = (data.get('phone') or data.get('mobile') or data.get('phone1') or '').strip()
    email = (data.get('email') or '').strip()
    qualification = (data.get('qualification') or '').strip()

    cursor.execute('''
        INSERT INTO referral_doctors (name, qualification, specialty, hospital, clinic_address, phone, email, registration_number)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ''', (
        name, qualification, specialty, hospital, clinic_address, phone, email, registration_number
    ))
    doctor_id = cursor.lastrowid
    conn.commit()
    inserted = conn.execute('SELECT * FROM referral_doctors WHERE id = ?', (doctor_id,)).fetchone()
    conn.close()
    return {"success": True, "data": dict(inserted)}

@app.put('/api/referral-doctors/{doctor_id}')
def update_referral_doctor(doctor_id: int, data: dict):
    conn = get_db()
    cursor = conn.cursor()
    name = (data.get('name') or '').strip()
    if not name:
        if data.get('doctor_type') == 'hospital' or data.get('institution_name'):
            name = (data.get('institution_name') or '').strip()
        else:
            parts = [data.get('salutation'), data.get('first_name'), data.get('middle_name'), data.get('last_name')]
            name = ' '.join(p.strip() for p in parts if p and str(p).strip())
    if not name:
        name = (data.get('hospital') or data.get('parent_institution') or 'Unknown Referral').strip()

    hospital = (data.get('hospital') or data.get('institution_name') or data.get('parent_institution') or '').strip()
    specialty = (data.get('specialty') or data.get('speciality') or '').strip()
    registration_number = (data.get('registration_number') or data.get('reg_no') or '').strip()
    clinic_address = (data.get('clinic_address') or data.get('district_city') or data.get('street') or '').strip()
    phone = (data.get('phone') or data.get('mobile') or data.get('phone1') or '').strip()
    email = (data.get('email') or '').strip()
    qualification = (data.get('qualification') or '').strip()

    cursor.execute('''
        UPDATE referral_doctors SET
            name = ?, qualification = ?, specialty = ?, hospital = ?, clinic_address = ?,
            phone = ?, email = ?, registration_number = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    ''', (
        name, qualification, specialty, hospital, clinic_address, phone, email, registration_number, doctor_id
    ))
    conn.commit()
    updated = conn.execute('SELECT * FROM referral_doctors WHERE id = ?', (doctor_id,)).fetchone()
    conn.close()
    return {"success": True, "data": dict(updated)}

@app.delete('/api/referral-doctors/{doctor_id}')
def delete_referral_doctor(doctor_id: int):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('DELETE FROM referral_doctors WHERE id = ?', (doctor_id,))
    conn.commit()
    conn.close()
    return {"success": True, "message": "Referral doctor deleted successfully"}

# Custom & Lookup Options Endpoints
@app.get('/api/custom-options')
def get_custom_options(field: Optional[str] = None):
    conn = get_db()
    if field:
        options = conn.execute('SELECT * FROM custom_options WHERE field = ?', (field,)).fetchall()
    else:
        options = conn.execute('SELECT * FROM custom_options').fetchall()
    conn.close()
    return {"success": True, "data": [dict(o) for o in options]}

@app.post('/api/custom-options')
def create_custom_option(data: dict):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('INSERT INTO custom_options (field, value) VALUES (?, ?)', (data.get('field'), data.get('value')))
    option_id = cursor.lastrowid
    conn.commit()
    inserted = conn.execute('SELECT * FROM custom_options WHERE id = ?', (option_id,)).fetchone()
    conn.close()
    return {"success": True, "data": dict(inserted)}

@app.get('/api/lookup-options')
def get_lookup_options(category: Optional[str] = None):
    conn = get_db()
    if category:
        options = conn.execute('SELECT * FROM lookup_options WHERE category = ?', (category,)).fetchall()
    else:
        options = conn.execute('SELECT * FROM lookup_options').fetchall()
    conn.close()
    return {"success": True, "data": [dict(o) for o in options]}

@app.post('/api/lookup-options')
def create_lookup_option(data: dict):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('INSERT INTO lookup_options (category, value) VALUES (?, ?)', (data.get('category'), data.get('value')))
    option_id = cursor.lastrowid
    conn.commit()
    inserted = conn.execute('SELECT * FROM lookup_options WHERE id = ?', (option_id,)).fetchone()
    conn.close()
    return {"success": True, "data": dict(inserted)}

# Settings Endpoints
@app.get('/api/settings')
def get_settings():
    conn = get_db()
    settings = conn.execute('SELECT * FROM settings WHERE id = 1').fetchone()
    conn.close()
    if settings:
        res = dict(settings)
        if res.get('imageConfig') and isinstance(res['imageConfig'], str):
            try:
                res['imageConfig'] = json.loads(res['imageConfig'])
            except:
                pass
        return {"success": True, "data": res}
    return {
        "success": True,
        "data": {
            "id_mode": "Increase Serial No. one by one",
            "prefix": "TM",
            "next_number": 1,
            "pad_length": 6,
        },
    }

@app.get('/api/settings/next-patient-id')
def get_next_patient_id():
    conn = get_db()
    patient_id, next_seq, id_mode, prefix, pad_len = _compute_next_patient_id(conn)
    conn.close()
    return {
        "success": True,
        "data": {
            "patient_id": patient_id,
            "id_mode": id_mode,
            "prefix": prefix,
            "next_number": next_seq,
            "pad_length": pad_len,
        },
    }

@app.put('/api/settings')
def save_settings(data: dict):
    conn = get_db()
    cursor = conn.cursor()
    
    if 'imageConfig' in data and isinstance(data['imageConfig'], dict):
        data['imageConfig'] = json.dumps(data['imageConfig'])
        
    existing = conn.execute('SELECT id FROM settings WHERE id = 1').fetchone()
    
    # Filter keys matching settings columns
    cursor.execute("PRAGMA table_info(settings)")
    valid_cols = [c[1] for c in cursor.fetchall() if c[1] != 'id']
    filtered_data = {k: v for k, v in data.items() if k in valid_cols}
    
    if existing:
        if filtered_data:
            set_clause = ', '.join([f"{key} = ?" for key in filtered_data.keys()])
            values = list(filtered_data.values())
            cursor.execute(f'UPDATE settings SET {set_clause}, updated_at = CURRENT_TIMESTAMP WHERE id = 1', values)
    else:
        if filtered_data:
            keys = ', '.join(filtered_data.keys())
            placeholders = ', '.join(['?'] * len(filtered_data))
            values = list(filtered_data.values())
            cursor.execute(f'INSERT INTO settings (id, {keys}) VALUES (1, {placeholders})', values)
        else:
            cursor.execute('INSERT INTO settings (id) VALUES (1)')
    
    conn.commit()
    updated = conn.execute('SELECT * FROM settings WHERE id = 1').fetchone()
    conn.close()
    return {"success": True, "message": "Settings saved", "data": dict(updated) if updated else {}}

# Report Templates Endpoints
@app.get('/api/report-templates')
def get_templates():
    conn = get_db()
    templates = conn.execute('SELECT * FROM report_templates ORDER BY id DESC').fetchall()
    conn.close()
    res = []
    for t in templates:
        item = dict(t)
        if item.get('views') and isinstance(item['views'], str):
            try:
                item['views'] = json.loads(item['views'])
            except:
                pass
        res.append(item)
    return {"success": True, "data": res}

@app.post('/api/report-templates')
def create_template(data: dict):
    conn = get_db()
    cursor = conn.cursor()
    
    views_json = json.dumps(data.get('views', [])) if isinstance(data.get('views'), (list, dict)) else data.get('views', '[]')
    
    cursor.execute('''
        INSERT INTO report_templates (title, scan_type, layout, views, created_at)
        VALUES (?, ?, ?, ?, ?)
    ''', (data.get('title'), data.get('scan_type'), data.get('layout'), views_json, datetime.now().isoformat()))
    
    template_id = cursor.lastrowid
    conn.commit()
    inserted = conn.execute('SELECT * FROM report_templates WHERE id = ?', (template_id,)).fetchone()
    conn.close()
    res = dict(inserted)
    if res.get('views') and isinstance(res['views'], str):
        try:
            res['views'] = json.loads(res['views'])
        except:
            pass
    return {"success": True, "data": res}

@app.put('/api/report-templates/{template_id}')
def update_template(template_id: int, data: dict):
    conn = get_db()
    cursor = conn.cursor()
    
    views_json = json.dumps(data.get('views', [])) if isinstance(data.get('views'), (list, dict)) else data.get('views', '[]')
    
    cursor.execute('''
        UPDATE report_templates SET
            title = ?, scan_type = ?, layout = ?, views = ?, updated_at = ?
        WHERE id = ?
    ''', (data.get('title'), data.get('scan_type'), data.get('layout'), views_json, datetime.now().isoformat(), template_id))
    
    conn.commit()
    updated = conn.execute('SELECT * FROM report_templates WHERE id = ?', (template_id,)).fetchone()
    conn.close()
    return {"success": True, "data": dict(updated)}

@app.delete('/api/report-templates/{template_id}')
def delete_template(template_id: int):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('DELETE FROM report_templates WHERE id = ?', (template_id,))
    conn.commit()
    conn.close()
    return {"success": True, "message": "Template deleted"}

# Shared Narrative Templates Helpers (Disclaimer & Final Impression)
def _list_narrative_templates(table: str):
    conn = get_db()
    rows = conn.execute(
        f'SELECT * FROM {table} ORDER BY COALESCE(updated_at, created_at) DESC, id DESC'
    ).fetchall()
    conn.close()
    return {"success": True, "data": [dict(r) for r in rows]}

def _create_narrative_template(table: str, data: dict, label: str):
    name = (data.get('name') or '').strip()
    content = (data.get('content') or '').strip()
    if not name:
        raise HTTPException(status_code=400, detail="Template name is required")
    if not content:
        raise HTTPException(status_code=400, detail="Template content is required")

    conn = get_db()
    cursor = conn.cursor()
    existing = cursor.execute(
        f'SELECT id FROM {table} WHERE LOWER(TRIM(name)) = LOWER(?)',
        (name,),
    ).fetchone()
    if existing:
        conn.close()
        raise HTTPException(status_code=400, detail=f"A {label} template with this name already exists")

    now = datetime.now().isoformat()
    cursor.execute(f'''
        INSERT INTO {table} (name, content, created_at, updated_at)
        VALUES (?, ?, ?, ?)
    ''', (name, content, now, now))
    template_id = cursor.lastrowid
    conn.commit()
    inserted = conn.execute(f'SELECT * FROM {table} WHERE id = ?', (template_id,)).fetchone()
    conn.close()
    return {"success": True, "data": dict(inserted)}

def _update_narrative_template(table: str, template_id: int, data: dict, label: str):
    name = (data.get('name') or '').strip()
    content = (data.get('content') or '').strip()
    if not name:
        raise HTTPException(status_code=400, detail="Template name is required")
    if not content:
        raise HTTPException(status_code=400, detail="Template content is required")

    conn = get_db()
    cursor = conn.cursor()
    target = cursor.execute(f'SELECT id FROM {table} WHERE id = ?', (template_id,)).fetchone()
    if not target:
        conn.close()
        raise HTTPException(status_code=404, detail=f"{label.capitalize()} template not found")

    duplicate = cursor.execute(
        f'SELECT id FROM {table} WHERE LOWER(TRIM(name)) = LOWER(?) AND id != ?',
        (name, template_id),
    ).fetchone()
    if duplicate:
        conn.close()
        raise HTTPException(status_code=400, detail=f"A {label} template with this name already exists")

    now = datetime.now().isoformat()
    cursor.execute(f'''
        UPDATE {table} SET
            name = ?, content = ?, updated_at = ?
        WHERE id = ?
    ''', (name, content, now, template_id))
    conn.commit()
    updated = conn.execute(f'SELECT * FROM {table} WHERE id = ?', (template_id,)).fetchone()
    conn.close()
    return {"success": True, "data": dict(updated)}

def _delete_narrative_template(table: str, template_id: int, label: str):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(f'DELETE FROM {table} WHERE id = ?', (template_id,))
    conn.commit()
    conn.close()
    return {"success": True, "message": f"{label.capitalize()} template deleted"}

# Disclaimer Templates Endpoints
@app.get('/api/disclaimer-templates')
def get_disclaimer_templates():
    return _list_narrative_templates('disclaimer_templates')

@app.post('/api/disclaimer-templates')
def create_disclaimer_template(data: dict):
    return _create_narrative_template('disclaimer_templates', data, 'disclaimer')

@app.put('/api/disclaimer-templates/{template_id}')
def update_disclaimer_template(template_id: int, data: dict):
    return _update_narrative_template('disclaimer_templates', template_id, data, 'disclaimer')

@app.delete('/api/disclaimer-templates/{template_id}')
def delete_disclaimer_template(template_id: int):
    return _delete_narrative_template('disclaimer_templates', template_id, 'disclaimer')

# Final Impression Templates Endpoints
@app.get('/api/impression-templates')
def get_impression_templates():
    return _list_narrative_templates('impression_templates')

@app.post('/api/impression-templates')
def create_impression_template(data: dict):
    return _create_narrative_template('impression_templates', data, 'final impression')

@app.put('/api/impression-templates/{template_id}')
def update_impression_template(template_id: int, data: dict):
    return _update_narrative_template('impression_templates', template_id, data, 'final impression')

@app.delete('/api/impression-templates/{template_id}')
def delete_impression_template(template_id: int):
    return _delete_narrative_template('impression_templates', template_id, 'final impression')

# Clinical Reports Endpoints
# clinical_reports has no visit column; the visit comes from the linked scan (NULL when there is no scan).
_REPORT_VISIT_SQL = '(SELECT s.visit_id FROM scans s WHERE s.id = cr.scan_id) AS visit_id'

@app.get('/api/clinical-reports')
def get_reports(
    patient_id: Optional[int] = Query(None),
    scan_type: Optional[str] = Query(None),
    registered_only: bool = Query(False),
):
    conn = get_db()
    if registered_only:
        query = f'''
            SELECT cr.*, {_REPORT_VISIT_SQL} FROM clinical_reports cr
            INNER JOIN patients p ON cr.patient_id = p.id
            WHERE {_REGISTERED_PATIENT_SQL_FILTER}
        '''
        prefix = 'cr.'
    else:
        query = f'SELECT cr.*, {_REPORT_VISIT_SQL} FROM clinical_reports cr WHERE 1=1'
        prefix = 'cr.'
    params_list = []

    if patient_id is not None:
        query += f' AND {prefix}patient_id = ?'
        params_list.append(patient_id)
    if scan_type is not None:
        query += f' AND {prefix}scan_type = ?'
        params_list.append(scan_type)

    reports = conn.execute(query, params_list).fetchall()
    conn.close()
    return {"success": True, "data": [dict(r) for r in reports]}

@app.get('/api/clinical-reports/{report_id}')
def get_report(report_id: int):
    conn = get_db()
    report = conn.execute('SELECT * FROM clinical_reports WHERE id = ?', (report_id,)).fetchone()
    conn.close()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    return {"success": True, "data": dict(report)}

@app.get('/api/settings/zscore-references')
def get_zscore_references():
    conn = get_db()
    rows = conn.execute('SELECT * FROM zscore_references ORDER BY id ASC').fetchall()
    conn.close()
    return {"success": True, "data": [dict(r) for r in rows]}

@app.put('/api/settings/zscore-references')
def save_zscore_references(data: dict, request: Request = None):
    headers = getattr(request, 'headers', {}) if request else {}
    caller_role = (
        data.get('role')
        or (headers.get('x-user-role') or headers.get('X-User-Role') or headers.get('role') if hasattr(headers, 'get') else '')
        or ''
    )
    if not has_clinical_access(caller_role) and 'admin' not in str(caller_role).lower():
        raise HTTPException(
            status_code=403,
            detail="Unauthorized: Only Doctor, Clinician, or Admin role can configure Z-score references."
        )

    items = data.get('references') or data.get('items')
    if not isinstance(items, list):
        raise HTTPException(status_code=400, detail="Invalid data: expected a list of reference parameters.")

    conn = get_db()
    cursor = conn.cursor()
    for item in items:
        param_key = item.get('parameter_key')
        if not param_key:
            continue
        raw_mean = item.get('mean')
        raw_sd = item.get('standard_deviation')

        # Allow leaving/clearing a parameter as pending (both None or empty string)
        if (raw_mean is None or str(raw_mean).strip() == '') and (raw_sd is None or str(raw_sd).strip() == ''):
            mean = None
            sd = None
        else:
            if raw_mean is None or str(raw_mean).strip() == '' or raw_sd is None or str(raw_sd).strip() == '':
                conn.close()
                raise HTTPException(status_code=400, detail=f"Both Mean and Standard Deviation are required when configuring '{param_key}'.")
            try:
                mean = float(raw_mean)
                sd = float(raw_sd)
            except (ValueError, TypeError):
                conn.close()
                raise HTTPException(status_code=400, detail=f"Mean and Standard Deviation must be valid numbers for '{param_key}'.")

            if sd <= 0:
                conn.close()
                raise HTTPException(status_code=400, detail=f"Standard Deviation must be greater than zero for '{param_key}'.")

        cursor.execute('''
            UPDATE zscore_references
            SET mean = ?, standard_deviation = ?, unit = COALESCE(?, unit), updated_at = CURRENT_TIMESTAMP
            WHERE parameter_key = ?
        ''', (mean, sd, item.get('unit'), param_key))

    conn.commit()
    updated_rows = conn.execute('SELECT * FROM zscore_references ORDER BY id ASC').fetchall()
    conn.close()
    return {"success": True, "message": "Z-score references updated successfully.", "data": [dict(r) for r in updated_rows]}

@app.post('/api/clinical-reports')
def create_report(data: dict, request: Request = None):
    headers = getattr(request, 'headers', {}) if request else {}
    caller_role = _extract_caller_role(request, data)
    if is_frontdesk_role(caller_role):
        raise HTTPException(status_code=403, detail="Unauthorized: Front Desk cannot create or edit clinical reports.")
    report_done = data.get('data', {}).get('reportDone') if isinstance(data.get('data'), dict) else ''
    findings_dict = {}
    if isinstance(data.get('findings'), str) and data.get('findings', '').strip().startswith('{'):
        try:
            findings_dict = json.loads(data.get('findings'))
        except Exception:
            findings_dict = {}
    is_finalized = bool(
        data.get('is_finalized')
        or data.get('finalized')
        or (data.get('data', {}).get('isFinalized') if isinstance(data.get('data'), dict) else False)
        or (data.get('data', {}).get('finalized') if isinstance(data.get('data'), dict) else False)
        or findings_dict.get('isFinalized')
        or findings_dict.get('finalized')
    )
    raw_status = data.get('status') or (data.get('data', {}).get('investigationStatus') if isinstance(data.get('data'), dict) else '')
    if is_finalized:
        status = 'Completed'
    elif str(raw_status or '').strip().lower() == 'completed':
        status = 'In Progress'
    else:
        status = raw_status or ('In Progress' if str(report_done).strip().lower() in ('in progress', 'completed') else 'draft')

    if is_finalized and not is_doctor_role(caller_role):
        raise HTTPException(
            status_code=403,
            detail="Unauthorized: Only users with Doctor role can finalize a report."
        )

    conn = get_db()
    if data.get('scan_id'):
        existing_for_scan = conn.execute('SELECT * FROM clinical_reports WHERE scan_id = ? ORDER BY id DESC LIMIT 1', (data.get('scan_id'),)).fetchone()
        if _is_report_finalized(existing_for_scan):
            conn.close()
            raise HTTPException(
                status_code=403,
                detail="This report has been finalized and is permanently read-only."
            )
    cursor = conn.cursor()
    
    cursor.execute('''
        INSERT INTO clinical_reports (patient_id, scan_id, scan_type, report_title, findings, conclusion, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ''', (
        data.get('patient_id'), data.get('scan_id'), data.get('scan_type'),
        data.get('report_title'), data.get('findings'), data.get('conclusion'),
        status, datetime.now().isoformat()
    ))
    
    report_id = cursor.lastrowid
    target_scan_id = data.get('scan_id')
    if target_scan_id:
        cursor.execute('UPDATE scans SET status = ? WHERE id = ?', (status, target_scan_id))
    elif data.get('patient_id') and data.get('scan_type'):
        cursor.execute(
            'UPDATE scans SET status = ? WHERE id = (SELECT id FROM scans WHERE patient_id = ? AND scan_type = ? ORDER BY id DESC LIMIT 1)',
            (status, data.get('patient_id'), data.get('scan_type'))
        )
    _emit_clinical_study_notifications(
        conn, patient_id=data.get('patient_id'), visit_id=data.get('visit_id'), scan_id=data.get('scan_id'),
        scan_type=data.get('scan_type') or 'Echo', status=status,
        abnormal=bool(data.get('data', {}).get('abnormal') if isinstance(data.get('data'), dict) else False),
        is_new=False, report_id=report_id,
    )
    conn.commit()
    inserted = conn.execute('SELECT * FROM clinical_reports WHERE id = ?', (report_id,)).fetchone()
    conn.close()
    return {"success": True, "data": dict(inserted)}

@app.put('/api/clinical-reports/{report_id}')
def update_report(report_id: int, data: dict, request: Request = None):
    headers = getattr(request, 'headers', {}) if request else {}
    caller_role = _extract_caller_role(request, data)
    if is_frontdesk_role(caller_role):
        raise HTTPException(status_code=403, detail="Unauthorized: Front Desk cannot create or edit clinical reports.")
    status = data.get('status') or (data.get('data', {}).get('investigationStatus') if isinstance(data.get('data'), dict) else '')
    report_done = data.get('data', {}).get('reportDone') if isinstance(data.get('data'), dict) else ''
    findings_dict = {}
    if isinstance(data.get('findings'), str) and data.get('findings', '').strip().startswith('{'):
        try:
            findings_dict = json.loads(data.get('findings'))
        except Exception:
            findings_dict = {}
    is_finalized = bool(
        data.get('is_finalized')
        or data.get('finalized')
        or (data.get('data', {}).get('isFinalized') if isinstance(data.get('data'), dict) else False)
        or (data.get('data', {}).get('finalized') if isinstance(data.get('data'), dict) else False)
        or findings_dict.get('isFinalized')
        or findings_dict.get('finalized')
    )
    if is_finalized:
        status = 'Completed'
    elif str(status or '').strip().lower() == 'completed':
        status = 'In Progress'

    if is_finalized and not is_doctor_role(caller_role):
        raise HTTPException(
            status_code=403,
            detail="Unauthorized: Only users with Doctor role can finalize a report."
        )

    conn = get_db()
    existing_report_row = conn.execute('SELECT * FROM clinical_reports WHERE id = ?', (report_id,)).fetchone()
    if not existing_report_row:
        conn.close()
        raise HTTPException(status_code=404, detail="Report not found")
    if _is_report_finalized(existing_report_row):
        conn.close()
        raise HTTPException(
            status_code=403,
            detail="This report has been finalized and is permanently read-only."
        )
    cursor = conn.cursor()
    
    cursor.execute('''
        UPDATE clinical_reports SET
            scan_type = ?, report_title = ?, findings = ?, conclusion = ?, status = ?, updated_at = ?
        WHERE id = ?
    ''', (
        data.get('scan_type'), data.get('report_title'), data.get('findings'),
        data.get('conclusion'), status or data.get('status'), datetime.now().isoformat(), report_id
    ))
    synced_status = status or data.get('status')
    existing_report = conn.execute('SELECT scan_id, patient_id, scan_type FROM clinical_reports WHERE id = ?', (report_id,)).fetchone()
    target_scan_id = data.get('scan_id') or (existing_report['scan_id'] if existing_report else None)
    if target_scan_id and synced_status:
        cursor.execute('UPDATE scans SET status = ? WHERE id = ?', (synced_status, target_scan_id))
    elif synced_status:
        p_id = data.get('patient_id') or (existing_report['patient_id'] if existing_report else None)
        s_type = data.get('scan_type') or (existing_report['scan_type'] if existing_report else None)
        if p_id and s_type:
            cursor.execute(
                'UPDATE scans SET status = ? WHERE id = (SELECT id FROM scans WHERE patient_id = ? AND scan_type = ? ORDER BY id DESC LIMIT 1)',
                (synced_status, p_id, s_type)
            )
    
    _emit_clinical_study_notifications(
        conn, patient_id=data.get('patient_id'), visit_id=data.get('visit_id'), scan_id=data.get('scan_id'),
        scan_type=data.get('scan_type') or 'Echo', status=status or data.get('status') or '',
        abnormal=bool(data.get('data', {}).get('abnormal') if isinstance(data.get('data'), dict) else False),
        is_new=False, report_id=report_id,
    )
    conn.commit()
    updated = conn.execute('SELECT * FROM clinical_reports WHERE id = ?', (report_id,)).fetchone()
    conn.close()
    return {"success": True, "data": dict(updated)}

@app.delete('/api/clinical-reports/{report_id}')
def delete_report(report_id: int, request: Request = None):
    caller_role = _extract_caller_role(request)
    if is_frontdesk_role(caller_role):
        raise HTTPException(status_code=403, detail="Unauthorized: Front Desk cannot delete clinical reports.")
    conn = get_db()
    existing_report = conn.execute('SELECT * FROM clinical_reports WHERE id = ?', (report_id,)).fetchone()
    if _is_report_finalized(existing_report):
        conn.close()
        raise HTTPException(status_code=403, detail="This report has been finalized and is permanently read-only.")
    cursor = conn.cursor()
    cursor.execute('DELETE FROM clinical_reports WHERE id = ?', (report_id,))
    conn.commit()
    conn.close()
    return {"success": True, "message": "Report deleted"}

# Dynamic Generic Resources Endpoints (Media records, saved queries, users, etc.)
def _normalize_table_name(resource: str) -> str:
    table_map = {
        'users': 'users',
        'referral-doctors': 'referral_doctors',
        'scans': 'scans',
        'patients': 'patients',
        'visits': 'visits',
        'media-records': 'media_records',
        'media_records': 'media_records',
        'saved-queries': 'saved_queries',
        'saved_queries': 'saved_queries',
        'report-templates': 'report_templates',
        'clinical-reports': 'clinical_reports',
    }
    return table_map.get(resource, resource.replace('-', '_'))

@app.get('/api/resources/{resource}')
def list_resources(resource: str):
    conn = get_db()
    table = _normalize_table_name(resource)
    
    # Check if table exists
    check = conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
    if not check:
        conn.close()
        return {"success": True, "data": []}
    
    items = conn.execute(f'SELECT * FROM {table} ORDER BY id DESC').fetchall()
    conn.close()
    res = []
    for item in items:
        d = dict(item)
        if 'query' in d and isinstance(d['query'], str):
            try:
                d['query'] = json.loads(d['query'])
            except:
                pass
        res.append(d)
    return {"success": True, "data": res}

@app.post('/api/resources/{resource}')
def create_resource(resource: str, data: dict):
    conn = get_db()
    table = _normalize_table_name(resource)
    
    cursor = conn.cursor()
    # Check if table exists, create if saved_queries / media_records
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name=?", (table,))
    if not cursor.fetchone():
        if table == 'saved_queries':
            cursor.execute('CREATE TABLE saved_queries (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, query TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)')
        elif table == 'media_records':
            cursor.execute('CREATE TABLE media_records (id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id TEXT, visit_id TEXT, name TEXT, type TEXT, size INTEGER, status TEXT, url TEXT, data_url TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)')
        else:
            conn.close()
            raise HTTPException(status_code=404, detail=f"Resource {resource} not supported")
            
    processed_data = {}
    for k, v in data.items():
        if isinstance(v, (dict, list)):
            processed_data[k] = json.dumps(v)
        else:
            processed_data[k] = v
            
    cursor.execute(f"PRAGMA table_info({table})")
    valid_cols = [c[1] for c in cursor.fetchall() if c[1] != 'id']
    insert_data = {k: v for k, v in processed_data.items() if k in valid_cols}
    
    if not insert_data:
        conn.close()
        raise HTTPException(status_code=400, detail="No valid fields provided")
        
    keys = ', '.join(insert_data.keys())
    placeholders = ', '.join(['?'] * len(insert_data))
    values = list(insert_data.values())
    
    cursor.execute(f'INSERT INTO {table} ({keys}) VALUES ({placeholders})', values)
    item_id = cursor.lastrowid
    conn.commit()
    inserted = conn.execute(f'SELECT * FROM {table} WHERE id = ?', (item_id,)).fetchone()
    conn.close()
    
    res = dict(inserted)
    if 'query' in res and isinstance(res['query'], str):
        try:
            res['query'] = json.loads(res['query'])
        except:
            pass
    return {"success": True, "data": res}

@app.put('/api/resources/{resource}/{item_id}')
def update_resource(resource: str, item_id: int, data: dict):
    conn = get_db()
    table = _normalize_table_name(resource)
    cursor = conn.cursor()
    
    processed_data = {}
    for k, v in data.items():
        if isinstance(v, (dict, list)):
            processed_data[k] = json.dumps(v)
        else:
            processed_data[k] = v
            
    cursor.execute(f"PRAGMA table_info({table})")
    valid_cols = [c[1] for c in cursor.fetchall() if c[1] != 'id']
    update_data = {k: v for k, v in processed_data.items() if k in valid_cols}
    
    if update_data:
        set_clause = ', '.join([f"{key} = ?" for key in update_data.keys()])
        values = list(update_data.values()) + [item_id]
        cursor.execute(f'UPDATE {table} SET {set_clause} WHERE id = ?', values)
        conn.commit()
        
    updated = conn.execute(f'SELECT * FROM {table} WHERE id = ?', (item_id,)).fetchone()
    conn.close()
    return {"success": True, "data": dict(updated) if updated else {}}

@app.delete('/api/resources/{resource}/{item_id}')
def delete_resource(resource: str, item_id: int):
    conn = get_db()
    table = _normalize_table_name(resource)
    cursor = conn.cursor()
    cursor.execute(f'DELETE FROM {table} WHERE id = ?', (item_id,))
    conn.commit()
    conn.close()
    return {"success": True, "message": "Resource deleted successfully"}

ALLOWED_IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif'}
ALLOWED_IMAGE_MIME_TYPES = {'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/bmp', 'image/gif'}
MAX_IMAGE_FILE_SIZE = 1024 * 1024 * 1024  # 1 GB (1024 MB)
UPLOAD_CHUNK_SIZE = 1024 * 1024  # 1 MB streaming chunks


def _require_clinical_media_role(request: Request):
    role = (
        request.headers.get('x-user-role')
        or request.headers.get('X-User-Role')
        or ''
    ).strip()
    if role and not (is_doctor_role(role) or is_clinician_role(role)):
        raise HTTPException(status_code=403, detail="Unauthorized: Clinical role required to manage report images")


def _is_valid_image_bytes(ext: str, content: bytes) -> bool:
    if not content:
        return False
    if ext in ('.jpg', '.jpeg'):
        return content.startswith(b'\xff\xd8\xff')
    if ext == '.png':
        return content.startswith(b'\x89PNG\r\n\x1a\n')
    if ext == '.gif':
        return content.startswith(b'GIF87a') or content.startswith(b'GIF89a')
    if ext == '.bmp':
        return content.startswith(b'BM')
    if ext == '.webp':
        return len(content) >= 12 and content[:4] == b'RIFF' and content[8:12] == b'WEBP'
    return False


def _ensure_media_records_table(conn):
    conn.execute('''
        CREATE TABLE IF NOT EXISTS media_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id TEXT,
            visit_id TEXT,
            name TEXT,
            type TEXT,
            size INTEGER,
            status TEXT,
            url TEXT,
            data_url TEXT,
            source_type TEXT DEFAULT 'local',
            caption TEXT DEFAULT '',
            stored_filename TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    existing_cols = {row[1] for row in conn.execute('PRAGMA table_info(media_records)').fetchall()}
    for col_name, col_def in {
        'source_type': "TEXT DEFAULT 'local'",
        'caption': "TEXT DEFAULT ''",
        'stored_filename': "TEXT DEFAULT ''",
    }.items():
        if col_name not in existing_cols:
            conn.execute(f'ALTER TABLE media_records ADD COLUMN {col_name} {col_def}')


# Media Upload Endpoints
@app.post('/api/media-upload')
@app.post('/api/report-images')
async def upload_media(
    request: Request,
    file: UploadFile = File(...),
    patient_id: str = Form(''),
    visit_id: str = Form(''),
    source_type: str = Form('local'),
    caption: str = Form(''),
):
    _require_clinical_media_role(request)
    if visit_id:
        check_conn = get_db()
        is_locked = _is_visit_report_finalized(check_conn, visit_id)
        check_conn.close()
        if is_locked:
            raise HTTPException(status_code=403, detail="This report has been finalized and is permanently read-only.")

    original_name = os.path.basename(file.filename or 'image').strip() or 'image'
    _, ext = os.path.splitext(original_name.lower())
    content_type = (file.content_type or '').lower().strip()

    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file format. Allowed formats: JPG, JPEG, PNG, WEBP, BMP, GIF.",
        )
    if content_type and content_type not in ALLOWED_IMAGE_MIME_TYPES and not content_type.startswith('image/'):
        raise HTTPException(status_code=400, detail="Unsupported image MIME type.")

    file_path = None
    total_size = 0
    try:
        os.makedirs(UPLOADS_DIR, exist_ok=True)
        stored_name = f"img_{uuid.uuid4().hex}{ext}"
        file_path = os.path.join(UPLOADS_DIR, stored_name)

        first_chunk = await file.read(UPLOAD_CHUNK_SIZE)
        if not first_chunk:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
        if not _is_valid_image_bytes(ext, first_chunk):
            raise HTTPException(status_code=400, detail="Invalid or corrupted image file.")

        total_size = len(first_chunk)
        if total_size > MAX_IMAGE_FILE_SIZE:
            raise HTTPException(status_code=400, detail="File size exceeds the 1 GB (1024 MB) limit.")

        with open(file_path, "wb") as buffer:
            buffer.write(first_chunk)
            while True:
                chunk = await file.read(UPLOAD_CHUNK_SIZE)
                if not chunk:
                    break
                total_size += len(chunk)
                if total_size > MAX_IMAGE_FILE_SIZE:
                    raise HTTPException(status_code=400, detail="File size exceeds the 1 GB (1024 MB) limit.")
                buffer.write(chunk)

        url_path = f"/api/media-files/{stored_name}"
        resolved_mime = content_type if content_type.startswith('image/') else f"image/{ext.lstrip('.')}"

        conn = get_db()
        _ensure_media_records_table(conn)
        cursor = conn.cursor()
        cursor.execute(
            '''
            INSERT INTO media_records (
                patient_id, visit_id, name, type, size, status, url, data_url, source_type, caption, stored_filename
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''',
            (
                str(patient_id or '').strip(),
                str(visit_id or '').strip(),
                original_name,
                resolved_mime,
                total_size,
                'Uploaded',
                url_path,
                '',
                str(source_type or 'local').strip() or 'local',
                str(caption or '').strip(),
                stored_name,
            ),
        )
        new_id = cursor.lastrowid
        conn.commit()
        row = conn.execute('SELECT * FROM media_records WHERE id = ?', (new_id,)).fetchone()
        conn.close()
        return {"success": True, "data": dict(row) if row else {
            "id": new_id,
            "patient_id": str(patient_id or ''),
            "visit_id": str(visit_id or ''),
            "name": original_name,
            "type": resolved_mime,
            "size": total_size,
            "status": "Uploaded",
            "url": url_path,
            "source_type": str(source_type or 'local'),
            "caption": str(caption or ''),
            "stored_filename": stored_name,
        }}
    except HTTPException:
        if file_path and os.path.isfile(file_path):
            try:
                os.remove(file_path)
            except OSError:
                pass
        raise
    except Exception as e:
        if file_path and os.path.isfile(file_path):
            try:
                os.remove(file_path)
            except OSError:
                pass
        raise HTTPException(status_code=500, detail=f"Upload failed: {str(e)}")


@app.get('/api/report-images')
def get_report_images(
    request: Request,
    patient_id: str = Query(...),
    visit_id: Optional[str] = Query(None),
):
    role = (
        request.headers.get('x-user-role')
        or request.headers.get('X-User-Role')
        or ''
    ).strip()
    if role and not (is_doctor_role(role) or is_clinician_role(role) or is_frontdesk_role(role)):
        raise HTTPException(status_code=403, detail="Unauthorized: Valid user role required to view report images")
    pid = str(patient_id or '').strip()
    if not pid:
        return {"success": True, "data": []}

    conn = get_db()
    _ensure_media_records_table(conn)
    if visit_id is not None and str(visit_id).strip() != '':
        rows = conn.execute(
            'SELECT * FROM media_records WHERE patient_id = ? AND visit_id = ? ORDER BY id ASC',
            (pid, str(visit_id).strip()),
        ).fetchall()
    else:
        rows = conn.execute(
            'SELECT * FROM media_records WHERE patient_id = ? ORDER BY id ASC',
            (pid,),
        ).fetchall()
    conn.close()
    return {"success": True, "data": [dict(r) for r in rows]}


@app.delete('/api/report-images/{image_id}')
def delete_report_image(image_id: int, request: Request):
    _require_clinical_media_role(request)
    conn = get_db()
    _ensure_media_records_table(conn)
    row = conn.execute('SELECT * FROM media_records WHERE id = ?', (image_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Image not found")
    if _is_visit_report_finalized(conn, row['visit_id']):
        conn.close()
        raise HTTPException(status_code=403, detail="This report has been finalized and is permanently read-only.")

    stored_name = (row['stored_filename'] or '').strip() if 'stored_filename' in row.keys() else ''
    if stored_name and re.fullmatch(r'[A-Za-z0-9._-]+', stored_name):
        uploads_root = os.path.realpath(UPLOADS_DIR)
        target_path = os.path.realpath(os.path.join(uploads_root, stored_name))
        if target_path.startswith(f'{uploads_root}{os.sep}') and os.path.isfile(target_path):
            try:
                os.remove(target_path)
            except OSError:
                pass

    conn.execute('DELETE FROM media_records WHERE id = ?', (image_id,))
    conn.commit()
    conn.close()
    return {"success": True, "message": "Image deleted"}


@app.get('/api/media-files/{stored_name}')
def serve_media_file(stored_name: str):
    safe_name = os.path.basename(stored_name or '').strip()
    if not safe_name or not re.fullmatch(r'[A-Za-z0-9._-]+', safe_name):
        raise HTTPException(status_code=400, detail="Invalid filename")
    uploads_root = os.path.realpath(UPLOADS_DIR)
    file_path = os.path.realpath(os.path.join(uploads_root, safe_name))
    if not file_path.startswith(f'{uploads_root}{os.sep}') or not os.path.isfile(file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(file_path)


# ==============================================================================
# Role-Based Notifications & Reminders
# ==============================================================================
def _ensure_notifications_table(conn):
    conn.execute('''
        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_key TEXT,
            target_role TEXT NOT NULL,
            category TEXT DEFAULT 'General',
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            priority TEXT DEFAULT 'normal',
            patient_id TEXT DEFAULT '',
            visit_id TEXT DEFAULT '',
            scan_id TEXT DEFAULT '',
            link TEXT DEFAULT '',
            is_read BOOLEAN DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')


def _normalize_notif_role(role: Optional[str]) -> str:
    if not role:
        return 'doctor'
    r = str(role).strip().lower()
    if is_frontdesk_role(role):
        return 'front_desk'
    if is_clinician_role(role):
        return 'clinician'
    if 'admin' in r:
        return 'admin'
    return 'doctor'


def _patient_display_name(conn, patient_id) -> str:
    if patient_id is None or str(patient_id).strip() == '':
        return 'Patient'
    row = None
    if str(patient_id).isdigit():
        row = conn.execute('SELECT salutation, first_name, last_name, patient_id FROM patients WHERE id = ?', (int(patient_id),)).fetchone()
    if not row:
        row = conn.execute('SELECT salutation, first_name, last_name, patient_id FROM patients WHERE patient_id = ?', (str(patient_id),)).fetchone()
    if not row:
        return f'Patient #{patient_id}'
    name = ' '.join(filter(None, [row['salutation'], row['first_name'], row['last_name']])).strip()
    return name or row['patient_id'] or f'Patient #{patient_id}'


def _create_notification(
    conn,
    target_role: str,
    title: str,
    message: str,
    category: str = 'General',
    priority: str = 'normal',
    patient_id: Optional[str] = '',
    visit_id: Optional[str] = '',
    scan_id: Optional[str] = '',
    link: str = '',
    event_key: Optional[str] = None,
):
    _ensure_notifications_table(conn)
    if event_key:
        existing = conn.execute(
            'SELECT id FROM notifications WHERE event_key = ? AND target_role = ?',
            (event_key, target_role),
        ).fetchone()
        if existing:
            return existing['id']
    cursor = conn.cursor()
    cursor.execute(
        '''
        INSERT INTO notifications (
            event_key, target_role, category, title, message, priority,
            patient_id, visit_id, scan_id, link, is_read
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        ''',
        (
            event_key or '',
            target_role,
            category,
            title,
            message,
            priority,
            str(patient_id or ''),
            str(visit_id or ''),
            str(scan_id or ''),
            link or '',
        ),
    )
    return cursor.lastrowid


def _emit_clinical_study_notifications(
    conn,
    patient_id,
    visit_id,
    scan_id,
    scan_type: str,
    status: str,
    abnormal: bool = False,
    is_new: bool = False,
    report_id=None,
):
    pname = _patient_display_name(conn, patient_id)
    pid_str = str(patient_id or '')
    vid_str = str(visit_id or '')
    sid_str = str(scan_id or '')
    encoded_type = scan_type.replace(' ', '%20') if scan_type else 'Adult%20Echo'
    study_link = f"/echo-studies?patient={pid_str}&visit={vid_str}&type={encoded_type}" if pid_str else '/reports'
    report_link = '/reports?status=Pending'
    st = str(status or '').strip().lower()

    for role in ('doctor', 'clinician'):
        if is_new:
            _create_notification(
                conn, target_role=role, category='Study',
                title='New Echo Study Assigned',
                message=f"{pname} ({scan_type}) assigned and pending evaluation.",
                priority='normal', patient_id=pid_str, visit_id=vid_str, scan_id=sid_str,
                link=study_link, event_key=f"study_assigned:{sid_str or report_id}",
            )
        if abnormal:
            _create_notification(
                conn, target_role=role, category='Urgent',
                title='Urgent Study Requires Attention',
                message=f"{pname} ({scan_type}) flagged as abnormal/urgent for immediate review.",
                priority='urgent', patient_id=pid_str, visit_id=vid_str, scan_id=sid_str,
                link=study_link, event_key=f"study_urgent:{sid_str or report_id}",
            )
        if st == 'draft':
            _create_notification(
                conn, target_role=role, category='Report',
                title='Report Saved as Draft',
                message=f"{pname} ({scan_type}) report saved as Draft.",
                priority='normal', patient_id=pid_str, visit_id=vid_str, scan_id=sid_str,
                link=study_link, event_key=f"report_draft:{sid_str or report_id}:{vid_str}",
            )
        elif st in ('in progress', 'in-progress'):
            _create_notification(
                conn, target_role=role, category='Signature',
                title='Report Awaiting Doctor Signature',
                message=f"{pname} ({scan_type}) is In Progress and awaiting final sign-off.",
                priority='normal', patient_id=pid_str, visit_id=vid_str, scan_id=sid_str,
                link=report_link, event_key=f"report_signoff:{sid_str or report_id}:{vid_str}",
            )
        elif st == 'completed':
            _create_notification(
                conn, target_role=role, category='Report',
                title='Report Signed Successfully',
                message=f"{pname} ({scan_type}) report completed and signed.",
                priority='normal', patient_id=pid_str, visit_id=vid_str, scan_id=sid_str,
                link='/reports', event_key=f"report_signed:{sid_str or report_id}:{vid_str}",
            )


def _sync_role_notifications(conn, target_role: str):
    _ensure_notifications_table(conn)
    today_str = date.today().isoformat()

    if target_role == 'front_desk':
        # 1. Upcoming appointment reminders (today / next 48 hours)
        upcoming = conn.execute(
            "SELECT * FROM visits WHERE visit_date IS NOT NULL AND date(visit_date) >= date(?) AND date(visit_date) <= date(?, '+2 days') AND LOWER(COALESCE(appointment_status, '')) NOT IN ('cancelled', 'canceled', 'draft') ORDER BY visit_date ASC LIMIT 20",
            (today_str, today_str),
        ).fetchall()
        for v in upcoming:
            pname = _patient_display_name(conn, v['patient_id'])
            stype = v['scan_type'] or v['visit_type'] or 'Echo'
            vdate = str(v['visit_date'] or '').replace('T', ' ')[:16]
            _create_notification(
                conn, target_role='front_desk', category='Reminder',
                title='Upcoming Appointment Reminder',
                message=f"{pname} has a {stype} appointment on {vdate}.",
                priority='normal', patient_id=str(v['patient_id'] or ''), visit_id=str(v['id']),
                link=f"/visits?patient={v['patient_id']}",
                event_key=f"upcoming_visit:{v['id']}:{today_str}",
            )

        # 2. Incomplete patient registration details
        incomplete_patients = conn.execute(
            "SELECT id, patient_id, salutation, first_name, last_name, dob, mobile, phone1, street FROM patients WHERE COALESCE(TRIM(dob), '') = '' OR (COALESCE(TRIM(mobile), '') = '' AND COALESCE(TRIM(phone1), '') = '') OR COALESCE(TRIM(street), '') = '' ORDER BY id DESC LIMIT 15"
        ).fetchall()
        for p in incomplete_patients:
            pname = ' '.join(filter(None, [p['salutation'], p['first_name'], p['last_name']])).strip() or p['patient_id']
            missing = []
            if not (p['dob'] or '').strip():
                missing.append('DOB')
            if not (p['mobile'] or '').strip() and not (p['phone1'] or '').strip():
                missing.append('Phone')
            if not (p['street'] or '').strip():
                missing.append('Street')
            _create_notification(
                conn, target_role='front_desk', category='Registration',
                title='Incomplete Patient Registration',
                message=f"{pname} ({p['patient_id'] or p['id']}) is missing: {', '.join(missing)}.",
                priority='normal', patient_id=str(p['id']),
                link=f"/patients/{p['id']}/edit",
                event_key=f"incomplete_patient:{p['id']}",
            )
    elif target_role in ('doctor', 'clinician'):
        pending_scans = conn.execute(
            "SELECT * FROM scans WHERE LOWER(COALESCE(status, 'draft')) != 'completed' ORDER BY id DESC LIMIT 25"
        ).fetchall()
        for s in pending_scans:
            st = str(s['status'] or 'draft').strip().lower()
            pname = _patient_display_name(conn, s['patient_id'])
            stype = s['scan_type'] or 'Echo'
            encoded_type = stype.replace(' ', '%20')
            study_link = f"/echo-studies?patient={s['patient_id']}&visit={s['visit_id'] or ''}&type={encoded_type}"
            if s['abnormal']:
                _create_notification(
                    conn, target_role=target_role, category='Urgent',
                    title='Urgent Study Requires Attention',
                    message=f"{pname} ({stype}) marked abnormal and pending review.",
                    priority='urgent', patient_id=str(s['patient_id'] or ''), visit_id=str(s['visit_id'] or ''), scan_id=str(s['id']),
                    link=study_link, event_key=f"sync_urgent_scan:{s['id']}",
                )
            elif st in ('in progress', 'in-progress'):
                _create_notification(
                    conn, target_role=target_role, category='Signature',
                    title='Pending Report Awaiting Sign-off',
                    message=f"{pname} ({stype}) is In Progress and awaiting doctor signature.",
                    priority='normal', patient_id=str(s['patient_id'] or ''), visit_id=str(s['visit_id'] or ''), scan_id=str(s['id']),
                    link='/reports?status=Pending', event_key=f"sync_inprogress_scan:{s['id']}",
                )
            else:
                _create_notification(
                    conn, target_role=target_role, category='Study',
                    title='Assigned Echo Study Pending',
                    message=f"{pname} ({stype}) is saved as Draft and pending completion.",
                    priority='normal', patient_id=str(s['patient_id'] or ''), visit_id=str(s['visit_id'] or ''), scan_id=str(s['id']),
                    link=study_link, event_key=f"sync_draft_scan:{s['id']}",
                )

    conn.commit()


@app.get('/api/notifications')
def list_notifications(
    request: Request,
    role: Optional[str] = Query(None),
    unread_only: bool = Query(False),
    limit: int = Query(100),
):
    caller_role = (
        role
        or request.headers.get('x-user-role')
        or request.headers.get('X-User-Role')
        or 'Doctor'
    )
    target_role = _normalize_notif_role(caller_role)
    conn = get_db()
    _sync_role_notifications(conn, target_role)

    query = 'SELECT * FROM notifications WHERE target_role = ?'
    params: list = [target_role]
    if unread_only:
        query += ' AND is_read = 0'
    query += ' ORDER BY is_read ASC, id DESC LIMIT ?'
    params.append(max(1, min(limit, 500)))

    rows = conn.execute(query, params).fetchall()
    unread_count = conn.execute(
        'SELECT COUNT(*) FROM notifications WHERE target_role = ? AND is_read = 0',
        (target_role,),
    ).fetchone()[0]
    conn.close()
    return {
        "success": True,
        "data": [dict(r) for r in rows],
        "unread_count": unread_count,
        "role": target_role,
    }


@app.patch('/api/notifications/{notif_id}/read')
def mark_notification_read(notif_id: int, request: Request):
    caller_role = request.headers.get('x-user-role') or request.headers.get('X-User-Role') or 'Doctor'
    target_role = _normalize_notif_role(caller_role)
    conn = get_db()
    _ensure_notifications_table(conn)
    conn.execute(
        'UPDATE notifications SET is_read = 1 WHERE id = ? AND target_role = ?',
        (notif_id, target_role),
    )
    conn.commit()
    conn.close()
    return {"success": True}


@app.post('/api/notifications/mark-all-read')
def mark_all_notifications_read(request: Request):
    caller_role = request.headers.get('x-user-role') or request.headers.get('X-User-Role') or 'Doctor'
    target_role = _normalize_notif_role(caller_role)
    conn = get_db()
    _ensure_notifications_table(conn)
    conn.execute(
        'UPDATE notifications SET is_read = 1 WHERE target_role = ? AND is_read = 0',
        (target_role,),
    )
    conn.commit()
    conn.close()
    return {"success": True}


@app.delete('/api/notifications/{notif_id}')
def delete_notification(notif_id: int, request: Request):
    caller_role = request.headers.get('x-user-role') or request.headers.get('X-User-Role') or 'Doctor'
    target_role = _normalize_notif_role(caller_role)
    conn = get_db()
    _ensure_notifications_table(conn)
    conn.execute(
        'DELETE FROM notifications WHERE id = ? AND target_role = ?',
        (notif_id, target_role),
    )
    conn.commit()
    conn.close()
    return {"success": True}

# ==============================================================================
# Versioned ICD-10-CM Master Dataset & Report ICD Synchronization
# ==============================================================================
def _get_active_icd_fiscal_year(conn) -> str:
    row = conn.execute(
        'SELECT fiscal_year FROM icd10_datasets WHERE is_active = 1 ORDER BY imported_at DESC LIMIT 1'
    ).fetchone()
    if row and row['fiscal_year']:
        return str(row['fiscal_year']).strip().upper()
    fallback = conn.execute(
        'SELECT fiscal_year FROM icd10_datasets ORDER BY fiscal_year DESC LIMIT 1'
    ).fetchone()
    return str(fallback['fiscal_year']).strip().upper() if fallback else 'FY2027'


def _has_icd_fts5(conn) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'icd10_codes_fts'"
    ).fetchone()
    return bool(row)


def _build_fts_query(raw_query: str) -> str:
    tokens = re.findall(r'[A-Za-z0-9]+', raw_query or '')
    if not tokens:
        return ''
    return ' AND '.join(f'"{tok}"*' for tok in tokens[:8])


def _serialize_icd_code_row(row) -> dict:
    d = dict(row)
    d['is_billable'] = bool(d.get('is_billable'))
    return d


def _normalize_report_icd_entries(entries, conn, default_fy: str) -> list:
    """Normalize incoming ICD entries into master vs custom items without converting custom comments."""
    if not isinstance(entries, list):
        return []
    normalized = []
    seen_master_codes = set()
    for idx, item in enumerate(entries):
        if not isinstance(item, dict):
            continue
        raw_code = str(item.get('code') or '').strip().upper()
        raw_desc = str(item.get('description') or item.get('short_description') or item.get('title') or '').strip()
        raw_source = str(item.get('source_type') or '').strip().lower()
        coding_system = str(item.get('coding_system') or 'ICD-10-CM').strip().upper()
        if coding_system in ('ICD11', 'ICD-11', 'ICD-11 MMS', 'ICD-11-MMS'):
            coding_system = 'ICD-11-MMS'
        else:
            coding_system = 'ICD-10-CM'

        # Explicit custom entry or empty code -> always keep as custom
        if raw_source == 'custom' or not raw_code:
            if not raw_desc and not raw_code:
                continue
            normalized.append({
                'code': raw_code,
                'fiscal_year': str(item.get('fiscal_year') or item.get('release_id') or default_fy).strip().upper(),
                'short_description': raw_desc or raw_code,
                'long_description': str(item.get('long_description') or raw_desc or raw_code).strip(),
                'is_billable': 0,
                'source_type': 'custom',
                'coding_system': coding_system,
                'sort_order': idx,
            })
            continue

        # Prevent duplicate master-code selections (case-insensitive per coding_system)
        dup_key = (coding_system, raw_code)
        if dup_key in seen_master_codes:
            continue

        # ICD-11 MMS master code lookup (separate from ICD-10-CM)
        if coding_system == 'ICD-11-MMS':
            item_rel = str(item.get('fiscal_year') or item.get('release_id') or '').strip().upper()
            active_rel = _get_active_icd11_release_id(conn)
            lookup_rel = item_rel or active_rel
            has_i11_snap = bool(item_rel and (item.get('short_description') or item.get('description') or item.get('title')))
            if has_i11_snap:
                seen_master_codes.add(dup_key)
                normalized.append({
                    'code': raw_code,
                    'fiscal_year': item_rel,
                    'short_description': raw_desc or raw_code,
                    'long_description': str(item.get('long_description') or raw_desc or raw_code).strip(),
                    'is_billable': 1 if item.get('is_billable', item.get('is_leaf')) else 0,
                    'source_type': 'master',
                    'coding_system': 'ICD-11-MMS',
                    'sort_order': idx,
                })
                continue
            i11_row = conn.execute(
                '''
                SELECT code, release_id, title, is_leaf, coding_note
                FROM icd11_entities
                WHERE UPPER(release_id) = ? AND UPPER(code) = ?
                LIMIT 1
                ''',
                (lookup_rel, raw_code),
            ).fetchone()
            if i11_row:
                seen_master_codes.add(dup_key)
                normalized.append({
                    'code': i11_row['code'],
                    'fiscal_year': i11_row['release_id'],
                    'short_description': i11_row['title'],
                    'long_description': i11_row['coding_note'] or i11_row['title'],
                    'is_billable': 1 if i11_row['is_leaf'] else 0,
                    'source_type': 'master',
                    'coding_system': 'ICD-11-MMS',
                    'sort_order': idx,
                })
                continue
            normalized.append({
                'code': raw_code,
                'fiscal_year': lookup_rel,
                'short_description': raw_desc or raw_code,
                'long_description': str(item.get('long_description') or raw_desc or raw_code).strip(),
                'is_billable': 0,
                'source_type': 'custom',
                'coding_system': 'ICD-11-MMS',
                'sort_order': idx,
            })
            continue

        # Look up snapshot in requested/active fiscal year unless item already carries a historical snapshot
        item_fy = str(item.get('fiscal_year') or '').strip().upper()
        has_snapshot = bool(
            item_fy
            and (item.get('short_description') or item.get('description'))
            and item.get('is_billable') is not None
        )
        master_row = None
        if not has_snapshot:
            lookup_fy = item_fy or default_fy
            master_row = conn.execute(
                '''
                SELECT code, fiscal_year, short_description, long_description, is_billable
                FROM icd10_codes
                WHERE fiscal_year = ? AND UPPER(code) = ?
                LIMIT 1
                ''',
                (lookup_fy, raw_code),
            ).fetchone()
            if not master_row and item_fy and item_fy != default_fy:
                master_row = conn.execute(
                    '''
                    SELECT code, fiscal_year, short_description, long_description, is_billable
                    FROM icd10_codes
                    WHERE fiscal_year = ? AND UPPER(code) = ?
                    LIMIT 1
                    ''',
                    (default_fy, raw_code),
                ).fetchone()

        if has_snapshot:
            seen_master_codes.add(dup_key)
            normalized.append({
                'code': raw_code,
                'fiscal_year': item_fy,
                'short_description': str(item.get('short_description') or item.get('description') or raw_code).strip(),
                'long_description': str(item.get('long_description') or item.get('short_description') or item.get('description') or raw_code).strip(),
                'is_billable': 1 if item.get('is_billable') else 0,
                'source_type': 'master',
                'coding_system': 'ICD-10-CM',
                'sort_order': idx,
            })
        elif master_row:
            seen_master_codes.add(dup_key)
            normalized.append({
                'code': master_row['code'],
                'fiscal_year': master_row['fiscal_year'],
                'short_description': master_row['short_description'],
                'long_description': master_row['long_description'] or master_row['short_description'],
                'is_billable': 1 if master_row['is_billable'] else 0,
                'source_type': 'master',
                'coding_system': 'ICD-10-CM',
                'sort_order': idx,
            })
        else:
            # Unknown code typed manually -> preserve safely as custom without converting to master
            normalized.append({
                'code': raw_code,
                'fiscal_year': item_fy or default_fy,
                'short_description': raw_desc or raw_code,
                'long_description': str(item.get('long_description') or raw_desc or raw_code).strip(),
                'is_billable': 0,
                'source_type': 'custom',
                'coding_system': 'ICD-10-CM',
                'sort_order': idx,
            })
    return normalized


def _format_icd_comments_json(normalized_entries: list) -> list:
    return [
        {
            'code': entry['code'],
            'description': entry['short_description'],
            'short_description': entry['short_description'],
            'long_description': entry['long_description'],
            'fiscal_year': entry['fiscal_year'],
            'is_billable': bool(entry['is_billable']),
            'source_type': entry['source_type'],
            'coding_system': entry.get('coding_system', 'ICD-10-CM'),
        }
        for entry in normalized_entries
    ]


def _sync_scan_icd_codes(conn, scan_id: int, raw_entries: list, update_findings_json: bool = True) -> list:
    """
    Synchronize report_icd_codes, scans.icdCode, and JSON icdComments within the caller's
    active SQLite transaction. Preserves historical snapshots and custom comments verbatim.
    """
    default_fy = _get_active_icd_fiscal_year(conn)
    existing_scan = conn.execute('SELECT findings, scan_type FROM scans WHERE id = ?', (scan_id,)).fetchone()
    if not existing_scan:
        raise HTTPException(status_code=404, detail='Scan not found')

    # Preserve existing snapshots for already-saved master codes if client omits fiscal_year/snapshot metadata
    existing_rows = conn.execute(
        'SELECT code, fiscal_year, short_description, long_description, is_billable, source_type FROM report_icd_codes WHERE scan_id = ?',
        (scan_id,),
    ).fetchall()
    existing_by_code = {
        str(r['code']).strip().upper(): dict(r)
        for r in existing_rows
        if r['source_type'] == 'master' and r['code']
    }

    enriched_entries = []
    for item in (raw_entries if isinstance(raw_entries, list) else []):
        if not isinstance(item, dict):
            continue
        code_u = str(item.get('code') or '').strip().upper()
        if code_u and code_u in existing_by_code and str(item.get('source_type') or '').strip().lower() != 'custom':
            prev = existing_by_code[code_u]
            merged = dict(prev)
            merged['source_type'] = 'master'
            if item.get('description'):
                merged['description'] = item['description']
            if item.get('fiscal_year'):
                merged['fiscal_year'] = item['fiscal_year']
            if item.get('short_description'):
                merged['short_description'] = item['short_description']
            if item.get('long_description'):
                merged['long_description'] = item['long_description']
            if item.get('is_billable') is not None:
                merged['is_billable'] = item['is_billable']
            enriched_entries.append(merged)
        else:
            enriched_entries.append(item)

    normalized = _normalize_report_icd_entries(enriched_entries, conn, default_fy)

    conn.execute('DELETE FROM report_icd_codes WHERE scan_id = ?', (scan_id,))
    for idx, entry in enumerate(normalized):
        conn.execute(
            '''
            INSERT INTO report_icd_codes (
                scan_id, report_id, code, fiscal_year, short_description,
                long_description, is_billable, source_type, coding_system, sort_order, updated_at
            ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ''',
            (
                scan_id,
                entry['code'],
                entry['fiscal_year'],
                entry['short_description'],
                entry['long_description'],
                entry['is_billable'],
                entry['source_type'],
                entry.get('coding_system', 'ICD-10-CM'),
                idx,
            ),
        )

    master_codes_csv = ', '.join(
        entry['code'] for entry in normalized if entry['source_type'] == 'master' and entry['code']
    )

    if update_findings_json:
        raw_findings = existing_scan['findings'] or ''
        icd_json_list = _format_icd_comments_json(normalized)
        updated_findings = raw_findings
        if isinstance(raw_findings, str) and raw_findings.strip().startswith('{'):
            try:
                parsed = json.loads(raw_findings)
                if isinstance(parsed, dict):
                    if 'impression' in parsed and isinstance(parsed['impression'], dict):
                        parsed['impression']['icd_comments'] = icd_json_list
                    parsed['icdComments'] = icd_json_list
                    parsed['icdCode'] = master_codes_csv
                    updated_findings = json.dumps(parsed)
            except Exception:
                pass
        elif not isinstance(raw_findings, str) or not raw_findings.strip():
            updated_findings = json.dumps({'icdComments': icd_json_list, 'icdCode': master_codes_csv})
        conn.execute(
            'UPDATE scans SET icdCode = ?, findings = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            (master_codes_csv, updated_findings, scan_id),
        )
    else:
        conn.execute(
            'UPDATE scans SET icdCode = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            (master_codes_csv, scan_id),
        )

    return _format_icd_comments_json(normalized)


def _extract_icd_entries_from_findings(findings_str):
    if not findings_str or not isinstance(findings_str, str):
        return None
    stripped = findings_str.strip()
    if not (stripped.startswith('{') and stripped.endswith('}')):
        return None
    try:
        parsed = json.loads(stripped)
        if not isinstance(parsed, dict):
            return None
        if 'icdComments' in parsed and isinstance(parsed['icdComments'], list):
            return parsed['icdComments']
        if isinstance(parsed.get('impression'), dict) and isinstance(parsed['impression'].get('icd_comments'), list):
            return parsed['impression']['icd_comments']
        for nested_key in ('adult_echo_report', 'pediatric_echo_report', 'fetal_echo_report'):
            nested = parsed.get(nested_key)
            if isinstance(nested, dict):
                if isinstance(nested.get('icdComments'), list):
                    return nested['icdComments']
                if isinstance(nested.get('impression'), dict) and isinstance(nested['impression'].get('icd_comments'), list):
                    return nested['impression']['icd_comments']
    except Exception:
        return None
    return None


@app.get('/api/icd10/datasets')
def list_icd10_datasets():
    conn = get_db()
    rows = conn.execute(
        'SELECT fiscal_year, is_active, record_count, source_filename, imported_at FROM icd10_datasets ORDER BY fiscal_year DESC'
    ).fetchall()
    conn.close()
    datasets = [
        {
            'fiscal_year': r['fiscal_year'],
            'is_active': bool(r['is_active']),
            'record_count': r['record_count'],
            'source_filename': r['source_filename'],
            'imported_at': r['imported_at'],
        }
        for r in rows
    ]
    active_fy = next((d['fiscal_year'] for d in datasets if d['is_active']), None)
    return {'success': True, 'active_fiscal_year': active_fy, 'data': datasets}


@app.get('/api/icd10/search')
def search_icd10_codes(
    q: str = Query('', description='ICD-10-CM code or diagnosis description query'),
    fiscal_year: Optional[str] = Query(None, description='Optional fiscal year (defaults to active)'),
    billable_only: bool = Query(False, description='Return only billable codes'),
    limit: int = Query(15, ge=1, le=50),
):
    term = str(q or '').strip()
    if not term:
        return {'success': True, 'fiscal_year': fiscal_year, 'query': '', 'data': []}

    conn = get_db()
    target_fy = str(fiscal_year).strip().upper() if fiscal_year else _get_active_icd_fiscal_year(conn)
    term_upper = term.upper()
    billable_clause = ' AND c.is_billable = 1' if billable_only else ''
    results = []
    seen_codes = set()

    # Tier 1: Exact code match
    exact_rows = conn.execute(
        f'''
        SELECT c.code, c.fiscal_year, c.order_number, c.is_billable, c.code_length,
               c.short_description, c.long_description, c.chapter_num, c.block_id,
               c.category, c.parent_code
        FROM icd10_codes c
        WHERE c.fiscal_year = ? AND UPPER(c.code) = ?{billable_clause}
        LIMIT 1
        ''',
        (target_fy, term_upper),
    ).fetchall()
    for r in exact_rows:
        item = _serialize_icd_code_row(r)
        item['match_type'] = 'exact'
        results.append(item)
        seen_codes.add(item['code'].upper())

    # Tier 2: Code prefix matches
    if len(results) < limit:
        remaining = limit - len(results)
        prefix_rows = conn.execute(
            f'''
            SELECT c.code, c.fiscal_year, c.order_number, c.is_billable, c.code_length,
                   c.short_description, c.long_description, c.chapter_num, c.block_id,
                   c.category, c.parent_code
            FROM icd10_codes c
            WHERE c.fiscal_year = ? AND c.code LIKE ? COLLATE NOCASE{billable_clause}
            ORDER BY c.code_length ASC, c.code ASC
            LIMIT ?
            ''',
            (target_fy, f'{term_upper}%', remaining + 5),
        ).fetchall()
        for r in prefix_rows:
            code_u = r['code'].upper()
            if code_u in seen_codes:
                continue
            item = _serialize_icd_code_row(r)
            item['match_type'] = 'prefix'
            results.append(item)
            seen_codes.add(code_u)
            if len(results) >= limit:
                break

    # Tier 3: Description matches (FTS5 preferred, indexed LIKE fallback)
    if len(results) < limit:
        remaining = limit - len(results)
        if _has_icd_fts5(conn):
            fts_query = _build_fts_query(term)
            if fts_query:
                try:
                    fts_rows = conn.execute(
                        f'''
                        SELECT c.code, c.fiscal_year, c.order_number, c.is_billable, c.code_length,
                               c.short_description, c.long_description, c.chapter_num, c.block_id,
                               c.category, c.parent_code,
                               bm25(icd10_codes_fts, 10.0, 5.0, 2.0) AS rank
                        FROM icd10_codes_fts
                        INNER JOIN icd10_codes c ON c.id = icd10_codes_fts.rowid
                        WHERE icd10_codes_fts MATCH ?
                          AND c.fiscal_year = ?{billable_clause}
                        ORDER BY rank ASC, c.is_billable DESC, c.code ASC
                        LIMIT ?
                        ''',
                        (fts_query, target_fy, remaining + 10),
                    ).fetchall()
                    for r in fts_rows:
                        code_u = r['code'].upper()
                        if code_u in seen_codes:
                            continue
                        item = _serialize_icd_code_row(r)
                        item.pop('rank', None)
                        item['match_type'] = 'description'
                        results.append(item)
                        seen_codes.add(code_u)
                        if len(results) >= limit:
                            break
                except sqlite3.OperationalError:
                    pass

        if len(results) < limit:
            remaining = limit - len(results)
            like_pat = f'%{term}%'
            like_rows = conn.execute(
                f'''
                SELECT c.code, c.fiscal_year, c.order_number, c.is_billable, c.code_length,
                       c.short_description, c.long_description, c.chapter_num, c.block_id,
                       c.category, c.parent_code
                FROM icd10_codes c
                WHERE c.fiscal_year = ?
                  AND (c.short_description LIKE ? OR c.long_description LIKE ?){billable_clause}
                ORDER BY
                    CASE WHEN LOWER(c.short_description) LIKE LOWER(?) THEN 0 ELSE 1 END,
                    c.is_billable DESC,
                    c.code ASC
                LIMIT ?
                ''',
                (target_fy, like_pat, like_pat, f'{term}%', remaining + 10),
            ).fetchall()
            for r in like_rows:
                code_u = r['code'].upper()
                if code_u in seen_codes:
                    continue
                item = _serialize_icd_code_row(r)
                item['match_type'] = 'description'
                results.append(item)
                seen_codes.add(code_u)
                if len(results) >= limit:
                    break

    conn.close()
    return {
        'success': True,
        'fiscal_year': target_fy,
        'query': term,
        'count': len(results),
        'data': results,
    }


@app.get('/api/icd10/codes/{code}')
def get_icd10_code_detail(
    code: str,
    fiscal_year: Optional[str] = Query(None),
):
    code_u = str(code or '').strip().upper()
    conn = get_db()
    target_fy = str(fiscal_year).strip().upper() if fiscal_year else _get_active_icd_fiscal_year(conn)
    row = conn.execute(
        '''
        SELECT code, fiscal_year, order_number, is_billable, code_length,
               short_description, long_description, chapter_num, block_id,
               category, parent_code
        FROM icd10_codes
        WHERE fiscal_year = ? AND UPPER(code) = ?
        LIMIT 1
        ''',
        (target_fy, code_u),
    ).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail=f'ICD-10-CM code {code_u} not found in {target_fy}')

    data = _serialize_icd_code_row(row)
    parent = None
    if data.get('parent_code'):
        p_row = conn.execute(
            '''
            SELECT code, fiscal_year, is_billable, short_description, long_description
            FROM icd10_codes
            WHERE fiscal_year = ? AND UPPER(code) = ?
            LIMIT 1
            ''',
            (target_fy, data['parent_code'].upper()),
        ).fetchone()
        if p_row:
            parent = _serialize_icd_code_row(p_row)

    children_rows = conn.execute(
        '''
        SELECT code, fiscal_year, is_billable, short_description, long_description
        FROM icd10_codes
        WHERE fiscal_year = ? AND UPPER(parent_code) = ?
        ORDER BY order_number ASC, code ASC
        LIMIT 200
        ''',
        (target_fy, code_u),
    ).fetchall()
    conn.close()
    return {
        'success': True,
        'data': {
            **data,
            'parent': parent,
            'children': [_serialize_icd_code_row(r) for r in children_rows],
        },
    }


@app.get('/api/scans/{scan_id}/icd-codes')
def get_scan_icd_codes(scan_id: int):
    conn = get_db()
    scan = conn.execute('SELECT id, icdCode, findings FROM scans WHERE id = ?', (scan_id,)).fetchone()
    if not scan:
        conn.close()
        raise HTTPException(status_code=404, detail='Scan not found')
    rows = conn.execute(
        '''
        SELECT id, scan_id, code, fiscal_year, short_description, long_description,
               is_billable, source_type, coding_system, sort_order
        FROM report_icd_codes
        WHERE scan_id = ?
        ORDER BY sort_order ASC, id ASC
        ''',
        (scan_id,),
    ).fetchall()
    conn.close()
    data = [
        {
            'id': r['id'],
            'scan_id': r['scan_id'],
            'code': r['code'],
            'description': r['short_description'],
            'short_description': r['short_description'],
            'long_description': r['long_description'] or r['short_description'],
            'fiscal_year': r['fiscal_year'],
            'is_billable': bool(r['is_billable']),
            'source_type': r['source_type'],
            'coding_system': r['coding_system'] or 'ICD-10-CM',
        }
        for r in rows
    ]
    return {'success': True, 'data': data, 'icdCode': scan['icdCode'] or ''}


@app.put('/api/scans/{scan_id}/icd-codes')
def save_scan_icd_codes(scan_id: int, data: dict, request: Request = None):
    caller_role = _extract_caller_role(request, data)
    if is_frontdesk_role(caller_role):
        raise HTTPException(status_code=403, detail='Unauthorized: Front Desk cannot edit clinical ICD codes.')

    entries = data.get('entries')
    if entries is None:
        entries = data.get('icdComments', [])
    if not isinstance(entries, list):
        raise HTTPException(status_code=400, detail='entries must be a list of ICD items.')

    conn = get_db()
    try:
        conn.execute('BEGIN IMMEDIATE')
        existing_scan = conn.execute('SELECT * FROM scans WHERE id = ?', (scan_id,)).fetchone()
        if not existing_scan:
            conn.rollback()
            raise HTTPException(status_code=404, detail='Scan not found')
        linked_report = conn.execute(
            'SELECT * FROM clinical_reports WHERE scan_id = ? ORDER BY id DESC LIMIT 1',
            (scan_id,),
        ).fetchone()
        if _is_report_finalized(existing_scan) or _is_report_finalized(linked_report):
            conn.rollback()
            raise HTTPException(
                status_code=403,
                detail='This report has been finalized and is permanently read-only.',
            )
        synced = _sync_scan_icd_codes(conn, scan_id, entries, update_findings_json=True)
        conn.commit()
        updated_scan = conn.execute('SELECT icdCode FROM scans WHERE id = ?', (scan_id,)).fetchone()
        return {
            'success': True,
            'data': synced,
            'icdCode': updated_scan['icdCode'] if updated_scan else '',
        }
    except HTTPException:
        conn.rollback()
        raise
    except Exception as exc:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f'Unable to save ICD codes: {exc}')
    finally:
        conn.close()


# ==============================================================================
# Versioned WHO ICD-11 MMS Dataset Endpoints (coexists alongside ICD-10-CM)
# ==============================================================================
def _get_active_icd11_release_id(conn) -> str:
    row = conn.execute(
        'SELECT release_id FROM icd11_datasets WHERE is_active = 1 ORDER BY imported_at DESC LIMIT 1'
    ).fetchone()
    if row and row['release_id']:
        return str(row['release_id']).strip().upper()
    fallback = conn.execute(
        'SELECT release_id FROM icd11_datasets ORDER BY release_id DESC LIMIT 1'
    ).fetchone()
    return str(fallback['release_id']).strip().upper() if fallback else 'MMS-2026-01'


def _has_icd11_fts5(conn) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'icd11_entities_fts'"
    ).fetchone()
    return bool(row)


def _serialize_icd11_row(row) -> dict:
    d = dict(row)
    d['is_leaf'] = bool(d.get('is_leaf'))
    d['is_residual'] = bool(d.get('is_residual'))
    d['primary_tabulation'] = None if d.get('primary_tabulation') is None else bool(d.get('primary_tabulation'))
    d['coding_system'] = 'ICD-11-MMS'
    return d


@app.get('/api/icd11/datasets')
def list_icd11_datasets():
    conn = get_db()
    rows = conn.execute(
        '''
        SELECT release_id, linearization, release_version, is_active, record_count,
               source_filename, imported_at
        FROM icd11_datasets
        ORDER BY release_id DESC
        '''
    ).fetchall()
    conn.close()
    datasets = [
        {
            'release_id': r['release_id'],
            'linearization': r['linearization'],
            'release_version': r['release_version'],
            'is_active': bool(r['is_active']),
            'record_count': r['record_count'],
            'source_filename': r['source_filename'],
            'imported_at': r['imported_at'],
        }
        for r in rows
    ]
    active_rel = next((d['release_id'] for d in datasets if d['is_active']), None)
    return {'success': True, 'active_release_id': active_rel, 'data': datasets}


@app.get('/api/icd11/search')
def search_icd11_entities(
    q: str = Query('', description='ICD-11 MMS code or title query'),
    release_id: Optional[str] = Query(None),
    categories_only: bool = Query(True),
    leaf_only: bool = Query(False),
    limit: int = Query(15, ge=1, le=50),
):
    term = str(q or '').strip()
    if not term:
        return {'success': True, 'release_id': release_id, 'query': '', 'count': 0, 'data': []}

    conn = get_db()
    target_rel = str(release_id).strip().upper() if release_id else _get_active_icd11_release_id(conn)
    term_upper = term.upper()
    filters = ["e.release_id = ?"]
    base_params = [target_rel]
    if categories_only:
        filters.append("e.class_kind = 'Category'")
    if leaf_only:
        filters.append("e.is_leaf = 1")
    where_base = ' AND '.join(filters)

    select_cols = '''
        e.release_id, e.foundation_uri, e.linearization_uri, e.code, e.block_id,
        e.title, e.raw_title, e.class_kind, e.depth_in_kind, e.is_residual,
        e.chapter_no, e.browser_url, e.is_leaf, e.primary_tabulation,
        e.grouping1, e.grouping2, e.grouping3, e.grouping4, e.grouping5,
        e.coding_note, e.parent_foundation_uri
    '''
    results = []
    seen_uris = set()

    # Tier 1: Exact code match
    exact_rows = conn.execute(
        f'SELECT {select_cols} FROM icd11_entities e WHERE {where_base} AND UPPER(e.code) = ? LIMIT 1',
        (*base_params, term_upper),
    ).fetchall()
    for r in exact_rows:
        item = _serialize_icd11_row(r)
        item['match_type'] = 'exact'
        results.append(item)
        seen_uris.add(item['linearization_uri'])

    # Tier 2: Code prefix matches
    if len(results) < limit:
        remaining = limit - len(results)
        prefix_rows = conn.execute(
            f'''
            SELECT {select_cols} FROM icd11_entities e
            WHERE {where_base} AND e.code IS NOT NULL AND e.code LIKE ? COLLATE NOCASE
            ORDER BY LENGTH(e.code) ASC, e.code ASC
            LIMIT ?
            ''',
            (*base_params, f'{term_upper}%', remaining + 5),
        ).fetchall()
        for r in prefix_rows:
            if r['linearization_uri'] in seen_uris:
                continue
            item = _serialize_icd11_row(r)
            item['match_type'] = 'prefix'
            results.append(item)
            seen_uris.add(item['linearization_uri'])
            if len(results) >= limit:
                break

    # Tier 3: Title / coding_note search (FTS5 preferred, LIKE fallback)
    if len(results) < limit:
        remaining = limit - len(results)
        if _has_icd11_fts5(conn):
            fts_q = _build_fts_query(term)
            if fts_q:
                try:
                    fts_rows = conn.execute(
                        f'''
                        SELECT {select_cols}, bm25(icd11_entities_fts, 10.0, 5.0, 2.0) AS rank
                        FROM icd11_entities_fts
                        INNER JOIN icd11_entities e ON e.id = icd11_entities_fts.rowid
                        WHERE icd11_entities_fts MATCH ? AND {where_base}
                        ORDER BY rank ASC, e.is_leaf DESC, COALESCE(e.code, '') ASC
                        LIMIT ?
                        ''',
                        (fts_q, *base_params, remaining + 10),
                    ).fetchall()
                    for r in fts_rows:
                        if r['linearization_uri'] in seen_uris:
                            continue
                        item = _serialize_icd11_row(r)
                        item.pop('rank', None)
                        item['match_type'] = 'description'
                        results.append(item)
                        seen_uris.add(item['linearization_uri'])
                        if len(results) >= limit:
                            break
                except sqlite3.OperationalError:
                    pass

        if len(results) < limit:
            remaining = limit - len(results)
            like_pat = f'%{term}%'
            like_rows = conn.execute(
                f'''
                SELECT {select_cols} FROM icd11_entities e
                WHERE {where_base} AND (e.title LIKE ? OR e.coding_note LIKE ?)
                ORDER BY
                    CASE WHEN LOWER(e.title) LIKE LOWER(?) THEN 0 ELSE 1 END,
                    e.is_leaf DESC,
                    COALESCE(e.code, '') ASC
                LIMIT ?
                ''',
                (*base_params, like_pat, like_pat, f'{term}%', remaining + 10),
            ).fetchall()
            for r in like_rows:
                if r['linearization_uri'] in seen_uris:
                    continue
                item = _serialize_icd11_row(r)
                item['match_type'] = 'description'
                results.append(item)
                seen_uris.add(item['linearization_uri'])
                if len(results) >= limit:
                    break

    conn.close()
    return {
        'success': True,
        'release_id': target_rel,
        'query': term,
        'count': len(results),
        'data': results,
    }


@app.get('/api/icd11/codes/{code}')
def get_icd11_code_detail(
    code: str,
    release_id: Optional[str] = Query(None),
):
    code_u = str(code or '').strip().upper()
    conn = get_db()
    target_rel = str(release_id).strip().upper() if release_id else _get_active_icd11_release_id(conn)
    row = conn.execute(
        '''
        SELECT release_id, foundation_uri, linearization_uri, code, block_id,
               title, raw_title, class_kind, depth_in_kind, is_residual,
               chapter_no, browser_url, is_leaf, primary_tabulation,
               grouping1, grouping2, grouping3, grouping4, grouping5,
               coding_note, parent_foundation_uri
        FROM icd11_entities
        WHERE release_id = ? AND UPPER(code) = ?
        LIMIT 1
        ''',
        (target_rel, code_u),
    ).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail=f'ICD-11 MMS code {code_u} not found in {target_rel}')

    data = _serialize_icd11_row(row)
    parent = None
    if data.get('parent_foundation_uri'):
        p_row = conn.execute(
            '''
            SELECT code, block_id, title, class_kind, chapter_no, browser_url
            FROM icd11_entities
            WHERE release_id = ? AND foundation_uri = ?
            LIMIT 1
            ''',
            (target_rel, data['parent_foundation_uri']),
        ).fetchone()
        if p_row:
            parent = dict(p_row)

    children = []
    if data.get('foundation_uri'):
        c_rows = conn.execute(
            '''
            SELECT code, block_id, title, class_kind, is_leaf, is_residual, browser_url
            FROM icd11_entities
            WHERE release_id = ? AND parent_foundation_uri = ?
            ORDER BY COALESCE(code, block_id, title) ASC
            LIMIT 200
            ''',
            (target_rel, data['foundation_uri']),
        ).fetchall()
        children = [_serialize_icd11_row(r) for r in c_rows]

    conn.close()
    return {
        'success': True,
        'data': {
            **data,
            'parent': parent,
            'children': children,
        },
    }


app.mount('/uploads', StaticFiles(directory=UPLOADS_DIR, check_dir=False), name='uploads')

@app.get('/{full_path:path}', include_in_schema=False)
def serve_frontend(full_path: str):
    if full_path.startswith('api/'):
        raise HTTPException(status_code=404, detail='API endpoint not found')

    dist_root = os.path.realpath(FRONTEND_DIST)
    requested_path = os.path.realpath(os.path.join(dist_root, full_path))
    if requested_path.startswith(f'{dist_root}{os.sep}') and os.path.isfile(requested_path):
        return FileResponse(requested_path)

    index_path = os.path.join(dist_root, 'index.html')
    if os.path.isfile(index_path):
        return FileResponse(index_path)

    if not full_path:
        return JSONResponse({
            "message": "Echo AI Cardiology API Server",
            "status": "online",
            "version": "1.0.0",
        })
    raise HTTPException(status_code=404, detail='Frontend build not found')

if __name__ == '__main__':
    import uvicorn
    uvicorn.run(app, host='0.0.0.0', port=int(os.environ.get('PORT', '8002')))
