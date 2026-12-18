# Echo AI

Echo AI is a web app for an echocardiography clinic. It handles patient registration, appointments, adult, pediatric and fetal echo studies, report writing and sign-off, report images, referral letters and role-based notifications.

| Part | Stack | Folder |
| --- | --- | --- |
| Frontend | React 18, Vite 5, Tailwind CSS, React Router 6 | [frontend/](frontend/) |
| Backend | FastAPI, SQLite | [backend/](backend/) |

> **Status:** in active development. Sign-in and role checks are not yet secure (see [Known limitations](#known-limitations)). Do not store real patient data yet.

## Contents

- [Features](#features)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Data and storage](#data-and-storage)
- [API overview](#api-overview)
- [Testing](#testing)
- [Deployment](#deployment)
- [Known limitations](#known-limitations)
- [Multi-tenant mode (in development)](#multi-tenant-mode-in-development)

## Features

### Roles

There are three roles. The sidebar and the pages a user can open depend on their role.

| Role | Access |
| --- | --- |
| Doctor / Founder | Everything, including Reports and Settings |
| Clinician | The same clinical access as Doctor |
| Front Desk Assistant | Home, Dashboard, New Patient, Patients and Appointments. Clinical pages show an "Access restricted" screen. |

### Modules

- **Home**: pending scans and scheduled appointments at a glance.
- **Dashboard**: patient, visit and scan counts, broken down by echo type.
- **Patients**: registration with full demographics: name, age or date of birth, address with country, state and city pickers, contact details and Aadhaar. You can also edit or delete patients and see their visit history. Only Doctor and Clinician can change a patient's first name, and every change is written to an audit log.
- **Appointments** (`/visits`): schedule visits and filter them by today, upcoming or echo type. The app suggests the echo type from the patient's age: fetal if unborn, pediatric up to 18 years, adult above that.
- **Echo study workspace**: tabs for Biometry, Cardiometry, Doppler, M-Mode, PISA, Aortic, Images, Impression and Preview. For fetal echo it calculates:
  - gestational age from LMP
  - cardiothoracic ratio
  - right/left chamber ratios
  - Doppler E/A ratios
  - z-scores, including the aortic valve annulus formula from Krishnan et al. (2016)
- **Reports**: studies listed by status (Draft, In Progress, Completed). Fetal, adult and pediatric reports have printable layouts, attached report images and ICD-10 codes. Only Doctor and Clinician can mark a report Completed.
- **Referral doctors and letters**: keep a list of referring doctors and hospitals, then generate, edit and print referral letters.
- **Notifications**: alerts sent to each role, for example new study assigned, urgent study, report awaiting signature, report signed, upcoming appointment and incomplete registration. They appear in the header bell and on `/notifications`.
- **Settings**: company preferences such as report header lines, impression, disclaimer, footer and report signatories. Also sonographer and user accounts, report, impression and disclaimer templates, and z-score reference values.

## Project structure

```
echo/
├── backend/
│   ├── main.py                          FastAPI app: every route, schema setup and seed data
│   ├── echo.db                          SQLite database, committed with sample data
│   ├── uploads/                         Uploaded report images (default UPLOADS_DIR)
│   ├── db.json                          Sample data read by import_data.py
│   ├── generate_samples.py              Writes a fresh sample db.json
│   ├── import_data.py                   Loads db.json into the database
│   ├── check_db.py                      Prints every table and its row count
│   ├── test_feedback_implementation.py  Script-style checks (see Testing)
│   ├── requirements.txt
│   └── Dockerfile                       Backend-only image
├── frontend/
│   ├── vite.config.js                   Dev server on port 3000; proxies /api to the backend
│   ├── public/                          Static images
│   └── src/
│       ├── App.jsx                      Routes and role guards
│       ├── api/                         Axios client and one service per resource
│       ├── components/                  Layout, sidebar, modals, report templates
│       ├── pages/                       One file per screen
│       ├── data/                        ICD-10 codes, clinical field definitions, location data
│       └── utils/                       Z-score calculations, scan-type suggestion
├── Dockerfile                           Single image: builds the frontend and serves it from FastAPI
└── render.yaml                          Render blueprint: separate backend and frontend services
```

## Getting started

### Prerequisites

- Python 3.11 (pinned in [.python-version](.python-version))
- Node.js 18 or newer

### 1. Start the backend

```bash
cd backend
python -m venv venv
venv\Scripts\activate          # Windows
# source venv/bin/activate     # macOS / Linux
pip install -r requirements.txt
python main.py
```

`python main.py` listens on **http://127.0.0.1:8002**. For auto-reload while you work, run `uvicorn main:app --reload --port 8002` instead.

On startup the backend creates any missing tables and columns, then seeds the demo accounts and the fetal z-score parameters if they are missing. To check it is running:

- Health check: http://127.0.0.1:8002/api/health
- Interactive API docs: http://127.0.0.1:8002/docs

### 2. Start the frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open **http://127.0.0.1:3000**.

In development the Vite server forwards `/api` requests to `VITE_API_TARGET`, or, if that is not set, to the address in [frontend/vite.config.js](frontend/vite.config.js). That address must match the backend port. If pages load but show no data, compare the two first. To override it for one session:

```bash
VITE_API_TARGET=http://127.0.0.1:8002 npm run dev            # bash
$env:VITE_API_TARGET="http://127.0.0.1:8002"; npm run dev    # PowerShell
```

### 3. Sign in

The backend seeds three demo accounts on startup. The login page also has quick-select buttons for each role.

| Role | Username | Email | Password |
| --- | --- | --- | --- |
| Doctor / Founder | `dr.shanthi` | `dr.shanthi@echoai.com` | `password123` |
| Clinician | `clinician` | `clinician@echoai.com` | `password123` |
| Front Desk Assistant | `frontdesk` | `frontdesk@echoai.com` | `password123` |

These accounts are for development only. Change or remove them before any real deployment.

## Configuration

### Backend environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `DB_PATH` | `backend/echo.db` | SQLite file. If the path does not exist yet, the bundled `echo.db` is copied there on first start. |
| `UPLOADS_DIR` | `backend/uploads` | Where uploaded report images are stored |
| `FRONTEND_DIST` | `frontend/dist` | Built frontend that the backend serves for non-API paths |
| `PORT` | `8002` | Port, used only by `python main.py` |

If `DB_PATH` or `UPLOADS_DIR` cannot be written to, the backend falls back to the `backend/` folder, then to `/tmp`.

### Frontend environment variables

Vite reads these from the shell or from a `.env` file in `frontend/`.

| Variable | Used | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | Build | Backend URL for production builds. `/api` is added if missing. Leave it empty to call `/api` on the same origin. |
| `VITE_API_TARGET` | Dev server | Where the Vite proxy sends `/api` requests |
| `VITE_GOOGLE_CLIENT_ID` | Optional | Turns on "Sign in with Google" |
| `VITE_GOOGLE_REDIRECT_URI` | Optional | OAuth redirect; defaults to the current origin |

## Data and storage

- **Database:** a single SQLite file at `DB_PATH`. There is no migration tool. `init_db()` in [backend/main.py](backend/main.py) runs at startup, creates missing tables and adds missing columns. To add a column, add it to the column list in `init_db()`.
- **Tables:** `patients`, `visits`, `scans`, `clinical_reports`, `referral_doctors`, `users`, `settings`, `report_templates`, `impression_templates`, `disclaimer_templates`, `zscore_references`, `media_records`, `notifications`, `audit_logs`, `custom_options`, `lookup_options`, `saved_queries`.
- **Report images:** JPG, PNG, WebP, BMP or GIF, up to 15 MB each. Files are saved in `UPLOADS_DIR` and served from `/api/media-files/{name}`. Only Doctor and Clinician can upload or delete images.
- **Sample data:** `python generate_samples.py` writes a new `db.json`. `python import_data.py` loads `db.json` into the database at `DB_PATH`. `python check_db.py` prints row counts. Run all three from `backend/`.

> `backend/echo.db` is committed, so running the app locally changes it. Don't commit those changes unless you mean to update the shared sample data (`git checkout -- backend/echo.db` discards them).

## API overview

All routes start with `/api`. The full list with request and response shapes is at `/docs` on a running backend.

| Area | Endpoints |
| --- | --- |
| Health | `GET /health` |
| Auth | `POST /auth/login`, `GET /auth/role-accounts` |
| Dashboard | `GET /dashboard/stats` |
| Patients | `GET, POST /patients` · `GET, PUT, DELETE /patients/{id}` · `PUT, PATCH /patients/{id}/first-name` · `GET /patients/{id}/audit-logs` |
| Visits | `GET /visits` · `GET, POST /patients/{id}/visits` · `PUT, DELETE /patients/{id}/visits/{visit_id}` |
| Scans | `GET, POST /scans` · `GET, PUT, DELETE /scans/{id}` · `GET /scans/patient/{patient_id}` |
| Clinical reports | `GET, POST /clinical-reports` · `GET, PUT, DELETE /clinical-reports/{id}` |
| Referral doctors | `GET, POST /referral-doctors` · `GET, PUT, DELETE /referral-doctors/{id}` |
| Templates | `GET, POST` and `PUT, DELETE /{id}` on `/report-templates`, `/impression-templates` and `/disclaimer-templates` |
| Settings | `GET, PUT /settings` · `GET /settings/next-patient-id` · `GET, PUT /settings/zscore-references` |
| Dropdown options | `GET, POST /custom-options` · `GET, POST /lookup-options` |
| Report images | `POST /report-images` (alias `/media-upload`) · `GET /report-images` · `DELETE /report-images/{id}` · `GET /media-files/{stored_name}` |
| Notifications | `GET /notifications` · `PATCH /notifications/{id}/read` · `POST /notifications/mark-all-read` · `DELETE /notifications/{id}` |
| Generic tables | `GET, POST /resources/{resource}` · `PUT, DELETE /resources/{resource}/{id}`, used for users, saved queries and media records |

Endpoints that check roles read the caller's role from the `X-User-Role` request header or a `role` field in the body. Any path outside `/api` returns the built frontend from `FRONTEND_DIST`, if it exists.

## Testing

There is no automated test suite or linter yet. [backend/test_feedback_implementation.py](backend/test_feedback_implementation.py) is a script that checks role rules for reports and z-score settings, plus the clinical calculations (gestational age, ratios, E/A, fractional shortening, z-score).

The script **writes test reports into the database at `DB_PATH`**, so run it against a copy:

```bash
cd backend
cp echo.db /tmp/echo-test.db
DB_PATH=/tmp/echo-test.db UPLOADS_DIR=/tmp/echo-test-uploads python test_feedback_implementation.py
```

```powershell
cd backend
Copy-Item echo.db $env:TEMP\echo-test.db
$env:DB_PATH="$env:TEMP\echo-test.db"; $env:UPLOADS_DIR="$env:TEMP\echo-test-uploads"; python test_feedback_implementation.py
```

It prints `ALL TESTS PASSED` on success.

## Deployment

### Render, as two services

[render.yaml](render.yaml) defines two services:

| Service | Type | Details |
| --- | --- | --- |
| `echoai-backend` | Python web service (Starter plan) | `uvicorn main:app`, health check `/api/health`, 1 GB disk at `/var/data` for `DB_PATH` and `UPLOADS_DIR` |
| `echoai-frontend` | Static site (Free plan) | `npm run build`, publishes `dist`, rewrites `/*` to `/index.html`, `VITE_API_URL` linked to the backend |

**Blueprint:** in Render choose **New + → Blueprint**, pick this repository and the `main` branch, then click **Apply**. Both services redeploy on every commit to `main`.

**Manual setup:**

1. **Backend:** create a **Web Service** with these settings:
   - Root directory `backend`
   - Build command `pip install -r requirements.txt`
   - Start command `uvicorn main:app --host 0.0.0.0 --port $PORT`
   - Health check path `/api/health`

   To keep data between deploys, add a disk at `/var/data` (paid plan) and set `DB_PATH=/var/data/echo.db` and `UPLOADS_DIR=/var/data/uploads`.
2. **Frontend:** create a **Static Site** with these settings:
   - Root directory `frontend`
   - Build command `npm install && npm run build`
   - Publish directory `dist`
   - `VITE_API_URL` set to the backend URL
   - A rewrite rule from `/*` to `/index.html`

### Docker, as one container

The root [Dockerfile](Dockerfile) builds the frontend and serves it from the FastAPI backend on port 10000:

```bash
docker build -t echo-ai .
docker run -p 10000:10000 -v echo-data:/var/data \
  -e DB_PATH=/var/data/echo.db -e UPLOADS_DIR=/var/data/uploads echo-ai
```

Then open http://localhost:10000. [backend/Dockerfile](backend/Dockerfile) builds the API on its own.

## Known limitations

These must be fixed before the app holds real patient data:

- **Passwords are stored and compared in plain text.** The backend issues no session or token. The signed-in user is kept only in browser storage.
- **The client sends its own role.** Role-restricted endpoints trust the `X-User-Role` header, so any caller can claim to be a Doctor.
- **Google sign-in is not verified.** The Google token is stored in the browser without a backend check, and the user is treated as Doctor / Founder.
- **CORS allows every origin.**
- **Demo accounts are re-created on every startup.** Their passwords are also in [frontend/src/api/authService.js](frontend/src/api/authService.js), so they ship in the browser bundle.

Some code is no longer reachable from the UI:

- `Landing.jsx`, `CRM.jsx`, `AIAssistant.jsx` and `SearchQuery.jsx` in `frontend/src/pages/` are not routed.
- `/crm` and `/ai-assistant` redirect to the dashboard.
- `/measurements` redirects to `/patients`, because measurements now live inside the patient view.

## Multi-tenant mode (in development)

The `feature/multi-tenant-saas` branch adds a second mode in which one deployment serves many hospitals from PostgreSQL. In this mode each hospital's data is isolated by row-level security, and users sign in with server-issued tokens and their own permissions. A Super Admin console at `/platform` onboards hospitals and manages their status, subscriptions, limits and audit log; it sees counts only, never patient records. The existing screens keep working through a tenant-aware compatibility layer.

- It switches on only when `DATABASE_URL` is set. Without it, everything in this README applies unchanged.
- It addresses the sign-in, role, CORS and public-upload limitations listed above; those fixes apply only in multi-tenant mode.
- It is not production-ready: billing, payments, PDF reports and the report sign-off workflow are not built, and the new screens have not been browser-tested.

Setup, architecture, the data-import procedure for the existing `echo.db`, test results and the full status are in [MULTI_TENANT_IMPLEMENTATION.md](MULTI_TENANT_IMPLEMENTATION.md).

## License

© 2024 EchoScan. All rights reserved.
