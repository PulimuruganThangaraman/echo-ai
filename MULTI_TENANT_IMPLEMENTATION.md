# Echo AI – Multi-Tenant Implementation

This document covers the multi-tenant (hospital SaaS) version of Echo AI that is being built on the `feature/multi-tenant-saas` branch. It explains what exists today, how it works, what has been tested, and what still has to happen before real hospitals use it.

> **Status as of 17 Dec 2026.** The foundation works and is tested: PostgreSQL with row-level security, sign-in, roles, the platform (Super Admin) portal, hospital onboarding, the existing screens running against PostgreSQL, and import of the existing SQLite data.
>
> It is **not** production-ready yet. Billing, payments, PDF reports, the report sign-off workflow, SMS/WhatsApp and S3 storage are not built. Nothing has been deployed. No security audit or compliance review has been done, and this document makes no compliance claims.

---

## 1. Status at a glance

| Area | State | Evidence |
|---|---|---|
| Single-tenant SQLite app (today's production) | **Unchanged** when `DATABASE_URL` is not set | Imported with only `requirements.txt` installed; SQLAlchemy is not loaded; legacy endpoints return 200; `test_feedback_implementation.py` passes; `echo.db` checksum unchanged |
| PostgreSQL schema: 77 tables, Alembic migrations 0001–0003 | Done, tested | upgrade → downgrade → upgrade run clean |
| Tenant isolation: RLS forced on 56 tables, 113 policies, non-owner app role | Done, tested | `test_tenant_isolation.py` (9), `test_db_roles.py` (2) |
| Sign-in: JWT access token, rotating HttpOnly refresh cookie, lockout, MFA (TOTP), sessions, password reset, invitations | Done, tested (API) | `test_auth.py` (8) |
| Roles and permissions: 9 hospital role templates, custom roles, 2 platform roles | Done, tested | `test_rbac_and_platform.py` (9) |
| Super Admin API: dashboard, hospitals, onboarding, suspend/activate/archive, plans, subscription changes, platform audit | Done, tested (API) | `test_rbac_and_platform.py` |
| Hospital admin API: profile, branches, departments, doctors, numbering, settings, users and roles | Done; partly tested | user/role paths tested; branch/department/doctor endpoints have no dedicated tests |
| Existing `/api/*` screens served from PostgreSQL per hospital (compat layer) | Done for patients, visits, scans, clinical reports, referral doctors, settings, templates, z-scores, media, users, notifications | `test_compat_api.py` (9) |
| Importing the existing `echo.db` into one hospital | Done, tested | `test_legacy_migration.py` (synthetic data) plus a dry run on a copy of the real `echo.db` (section 10) |
| Frontend: multi-tenant sign-in, hospital picker, MFA prompt, workspace/branch switcher, invitation and reset pages, Super Admin console | Built; main paths tested in a real (headless Chrome) browser | 37 scripted browser checks, a visual tour and a phone-width check (section 12); hospital picker, MFA prompt, branch switcher and reset page not yet exercised in a browser |
| Medical files: private local store, signed expiring links | Done, tested | `test_compat_api.py::test_media_upload_signed_urls` |
| S3-compatible storage | **Not built**; returns 503 if configured | – |
| Report workflow: review → approve → sign → release, versions, PDF, QR verification | **Schema only** (tables exist, no API) | – |
| Patient billing, invoices, refunds | **Schema only** | – |
| Razorpay subscriptions and webhooks | **Not built**; needs Razorpay keys | – |
| Email sending | Built (SMTP); **not tested against a real SMTP server** | Needs SMTP credentials |
| SMS / WhatsApp notifications | **Not built**; needs a provider account | – |
| Analytics dashboards (hospital) | **Not built** beyond `/hospital/dashboard` counts | – |
| Patient portal, referral-doctor portal | **Not built** (roles exist, no screens) | – |
| Support tickets, impersonation with consent | **Schema only** | – |
| Docker Compose, Render blueprint for multi-tenant | Written; **not run** (Docker not available here; not deployed to Render) | – |

Total automated tests: **39 passed** (`backend/tests`, PostgreSQL 16).

---

## 2. What existed before (Phase 1 analysis)

- **Backend:** a single FastAPI file (`backend/main.py`) on SQLite (`echo.db`), with patients, visits, scans (adult, pediatric, fetal echo), clinical reports, referral doctors, settings, options, report/disclaimer/impression templates, z-score references, images, saved queries, notifications, users and a small audit log.
- **Frontend:** React 18 + Vite + Tailwind. The signed-in user is kept in `localStorage`/`sessionStorage`. Demo accounts (`DEMO_USERS`) also allow an offline sign-in.
- **Authorization was decided by the client.** The role travelled in an `X-User-Role` header that the server trusted, and any caller could reach every record. Uploaded images were served from a public `/uploads` folder.
- **One hospital only:** no concept of tenant, branch or subscription.
- **Data in the local `echo.db`:** 111 patients, 164 visits, 157 scans, 145 clinical reports and 5 users.

---

## 3. Key decisions

1. **One codebase, two modes.**
   - Without `DATABASE_URL` the app is exactly today's SQLite app, which keeps production safe while this work continues.
   - With `DATABASE_URL` the same `main.py` serves the multi-tenant stack (`app/integration.py`).
2. **Shared schema with `tenant_id` and PostgreSQL row-level security**, not a database per hospital. Isolation is enforced by the database itself, so a missed `WHERE tenant_id = …` in application code cannot leak data.
3. **Keep the existing screens.**
   - The legacy `/api/*` paths are re-implemented on PostgreSQL behind the new authentication (the "compat layer") and return the same JSON shapes.
   - The new API lives under `/api/v1`.
   - Legacy endpoints that have not been ported answer `501 legacy_endpoint_not_migrated` rather than falling through to SQLite.
4. **The tenant is never taken from the request.**
   - It comes from the signed access token, and is checked against an active membership on every request.
   - A `tenant_id` in a body, query string, header or URL is ignored (tested).
5. **Deny by default.** Without tenant context, RLS returns no rows and rejects writes.
6. **Soft delete for clinical data.** "Delete" in the existing screens archives the record (`archived_at`); nothing clinical is erased.
7. **No invented clinical content.** Measurements, reference ranges and formulas come from the existing app or the hospital's own data. The removed fetal sections (MR, AR, PS, Aortic) were not brought back.

---

## 4. Architecture

```mermaid
flowchart LR
  B[Browser<br/>React app] -->|/api/v1/* + Bearer| V1[v1 API<br/>auth, users, platform,<br/>hospital, clinical]
  B -->|/api/* + Bearer| C[Compat layer<br/>existing screens]
  B -.->|HttpOnly refresh cookie<br/>path /api/v1/auth| V1
  subgraph Backend [FastAPI - backend/main.py]
    MW[Middleware: request id, security headers,<br/>rate limit, CORS, CSRF on cookie routes]
    V1
    C
  end
  V1 --> CTX[RequestContext<br/>user, tenant, branch, permissions]
  C --> CTX
  CTX --> DB[(PostgreSQL<br/>RLS on tenant tables)]
  C --> FS[(Private file store<br/>signed links)]
```

How a request is handled:
1. Middleware assigns a request id, adds security headers and applies rate limits.
2. The bearer token is verified. The session and membership are re-checked in the database: suspended or archived hospitals, revoked sessions and removed members are refused.
3. A `RequestContext` is built: user, tenant, branch, roles, permissions and read-only flag.
4. Each database transaction sets `app.tenant_id`, `app.user_id` and `app.platform` with `set_config(..., true)` (transaction-local), so pooled connections cannot carry one hospital's context into another request (tested).
5. The endpoint checks its permission. RLS then limits every query to the caller's hospital.

### Code layout (backend)

| Path | Purpose |
|---|---|
| `app/integration.py` | Switches `main.py` into multi-tenant mode when `DATABASE_URL` is set |
| `app/main.py` | `create_app()` and `install_platform_stack()` (v1 router, compat router, middleware, CORS) |
| `app/core/` | settings, security (argon2, JWT, AES-GCM, tokens), permissions and role templates, tenancy context, seed data |
| `app/database/session.py` | engine, `SET ROLE echoai_app`, transaction-local tenant context |
| `app/dependencies/auth.py` | token → `RequestContext`, permission checks, platform checks |
| `app/middleware/request_context.py` | request id, security headers, rate limiting, CSRF/Origin check |
| `app/modules/auth` | sign-in, refresh, logout, MFA, sessions, invitations, password reset, workspace/branch switch |
| `app/modules/users` | staff, invitations, custom roles |
| `app/modules/platform` | Super Admin API and `bootstrap.py` |
| `app/modules/tenants` | provisioning (onboarding), numbering sequences |
| `app/modules/hospital`, `app/modules/clinical` | hospital admin API; read-only paginated clinical API |
| `app/modules/subscriptions/entitlements.py` | plan limits, enabled scan types, read-only on suspension |
| `app/modules/audit` | append-only audit, security events, login history |
| `app/compat/` | the legacy `/api/*` endpoints on PostgreSQL |
| `app/migration/legacy_sqlite.py` | importer for the existing `echo.db` |
| `app/services/` | email (SMTP or in-memory outbox), private file storage |
| `alembic/versions/` | `0001` schema, `0002` RLS/roles/triggers, `0003` catalogs (permissions, roles, plans) |

---

## 5. Data model

77 tables. The core relationships:

```mermaid
erDiagram
  TENANTS ||--o{ BRANCHES : has
  TENANTS ||--o{ TENANT_MEMBERSHIPS : has
  USERS ||--o{ TENANT_MEMBERSHIPS : "belongs to hospitals via"
  TENANT_MEMBERSHIPS ||--o{ MEMBERSHIP_ROLES : has
  ROLES ||--o{ MEMBERSHIP_ROLES : grants
  ROLES ||--o{ ROLE_PERMISSIONS : has
  TENANTS ||--o{ TENANT_SUBSCRIPTIONS : has
  SUBSCRIPTION_PLANS ||--o{ TENANT_SUBSCRIPTIONS : "priced by"
  TENANTS ||--o{ PATIENTS : owns
  PATIENTS ||--o{ VISITS : has
  VISITS ||--o{ ECHO_SCANS : has
  ECHO_SCANS ||--o{ SCAN_MEASUREMENTS : has
  ECHO_SCANS ||--o{ MEDICAL_REPORTS : "reported in"
  MEDICAL_REPORTS ||--o{ REPORT_VERSIONS : versions
  TENANTS ||--o{ STORED_FILES : owns
  TENANTS ||--o{ REFERRAL_DOCTORS : owns
  TENANTS ||--o{ AUDIT_LOGS : "audited in"
```

Conventions:
- **Every tenant-owned table carries `tenant_id`.** Foreign keys between tenant tables are composite, `(tenant_id, x_id)`, so a row in hospital A cannot point at a row in hospital B (tested).
- **Keys:** UUID primary keys. `legacy_id` keeps the old SQLite integer id. Human codes (patient ID, visit no.) are unique per hospital, so two hospitals can both have `PAT-0001` (tested).
- **Aadhaar:**
  - stored encrypted with AES-GCM, with a keyed blind index for exact search and the last four digits for display;
  - shown masked unless the user holds `patients.view_sensitive`;
  - a masked value sent back by the UI does not overwrite the stored one.
- **`audit_logs`, `security_events` and `login_history` are append-only.** The app role has no UPDATE/DELETE grant, and triggers block changes (tested).

---

## 6. Tenant isolation

- **Database role.** Migration `0002` creates `echoai_app` (NOLOGIN, NOBYPASSRLS), grants it table rights, and the app runs `SET ROLE echoai_app` on every new connection. Row-level security is **enabled and forced** on all tenant tables.
- **Policies** compare `tenant_id` with `app_current_tenant()`. Platform-only tables use `app_is_platform()`. A user's own rows use `app_current_user()`.
- **Database roles in production (recommended).** Connect the app with a dedicated LOGIN role that is only a member of `echoai_app`, and use the owner account only for migrations (`MIGRATION_DATABASE_URL`):
  ```sql
  CREATE ROLE echoai_runtime LOGIN PASSWORD '<strong password>' NOSUPERUSER NOBYPASSRLS IN ROLE echoai_app;
  ```
  `test_db_roles.py` proves this layout:
  - such a role sees nothing without tenant context, and only its hospital with it;
  - it stays confined even after `RESET ROLE`;
  - it cannot disable RLS, drop policies or delete audit rows.

  With the default single-URL setup the session user is the table owner, so a SQL-injection bug could `RESET ROLE` and alter tables. The separate login role closes that gap.
- **Platform administrators do not see identifiable patient records.** The platform API returns counts only (tested). Support access to a hospital's data would need a time-limited grant; that table exists but the flow is not built.

---

## 7. Sign-in and sessions

- **Passwords:** argon2id. Lockout after `MAX_FAILED_LOGINS` failures for `LOCKOUT_MINUTES`. Unknown accounts get the same answer as wrong passwords (tested).
- **Access token:** a JWT valid for 15 minutes by default, held **in memory only** in the browser and never in localStorage.
- **Refresh token:**
  - kept in an HttpOnly cookie `echoai_refresh` with path `/api/v1/auth`;
  - rotated on every use; reusing an old one revokes the whole session (tested);
  - refresh and logout require the `X-CSRF-Protection: 1` header and an allowed `Origin` (tested).
- **Several hospitals per user:**
  - a user with one hospital goes straight in;
  - a user with several picks a hospital after sign-in;
  - switching hospital issues new tokens and revokes the old refresh family; switching branch issues a new access token for the same session.
- **MFA:** TOTP setup, enable and disable endpoints exist. The sign-in page asks for the code when the account requires it.
- **Invitations and password reset** are emailed one-time links (`/accept-invitation`, `/reset-password`). No password is ever created by an administrator or sent by email.
- **Legacy sign-in is closed.** In multi-tenant mode `/api/auth/login` and `/api/auth/role-accounts` return 410 (tested).

---

## 8. Roles and permissions

Hospital role templates (each hospital can also define custom roles; a user cannot grant permissions they do not hold, which is tested):

| Role | Scope (summary) | Shown in the existing UI as |
|---|---|---|
| Hospital Admin | everything in the hospital | Founder (doctor screens) |
| Branch Admin | staff, appointments, settings for assigned branches | Founder |
| Doctor / Cardiologist | clinical work, approve/sign reports, see Aadhaar | Doctor |
| Echo Technician | record scans and measurements, upload images | Clinician |
| Receptionist | patients, appointments, visits | Front desk assistant |
| Billing Executive | billing | Front desk assistant |
| Read-Only Auditor | read records and audit trail | Clinician (server refuses all writes) |
| Referral Doctor | released reports of their patients | – (blocked from the existing screens; portal not built) |
| Patient | own released reports | – (blocked from the existing screens; portal not built) |

Platform roles: `super_admin` (all platform permissions) and `support_admin` (read-only platform views and support). `support_admin` has no `platform.billing.view`, so `GET /api/v1/platform/dashboard` returns `revenue: null` for it (tested: `test_support_admin_sees_no_revenue`), and the console shows it no revenue figures.

The existing UI still hides clinical screens by role name. That is only a convenience: **every write is checked on the server** against the permission list (tested, e.g. a receptionist cannot record scans).

---

## 9. Existing screens on PostgreSQL (compat layer)

`app/compat/router.py` serves the paths the current React screens call, with the same JSON shapes:
- dashboard stats;
- patients (create, edit, list, search, audit log, first-name correction);
- visits;
- scans (adult, pediatric, fetal);
- clinical reports;
- referral doctors;
- options and lookups;
- settings and next patient ID;
- report, disclaimer and impression templates;
- z-score references;
- images (upload, list, delete);
- users (staff invitations from the existing settings page);
- saved queries and media records;
- notifications.

Behaviour that differs from the SQLite app, on purpose:

| Behaviour | Before | Now |
|---|---|---|
| Who can see a record | anyone | only users of that hospital (and branch) |
| Role | `X-User-Role` header | from the membership on the server; header ignored |
| Delete patient / visit / scan / report | row deleted | archived; patient delete needs `patients.archive` (admins) |
| Images | public `/uploads/...` | private store, links signed with an expiry (4 hours); `/uploads` returns 404 |
| Patient numbering | one global sequence | per hospital, with the hospital's prefix and format |
| Staff passwords | set by the admin | invitation email; user sets their own |
| Unported endpoints | worked | `501 legacy_endpoint_not_migrated` |

`LEGACY_API_MODE=blocked` turns all legacy paths off (410) once every client uses `/api/v1` (tested).

---

## 10. Moving the existing `echo.db` into a hospital

Script: `backend/scripts/migrate_legacy_sqlite.py`.

**Safety properties:**
- it never writes to the SQLite file: it opens `echo.db` read-only, and the source checksum is verified unchanged;
- it is a **dry run unless `--apply`** is given;
- it is **idempotent**: an id map prevents duplicates on rerun;
- rows it cannot place safely go to `migration_quarantine` with a reason instead of being guessed;
- nothing is invented: missing gender, nationality or country stay empty;
- legacy passwords are **not** imported. Each user with a valid email gets an invitation, and invitations are sent only after the import commits.

### Procedure

1. Back up: copy `echo.db` (and `uploads/`) somewhere safe, and take a PostgreSQL backup (`pg_dump`).
2. Create the hospital in the Super Admin console and note its tenant ID. The hospital's panel opens right after onboarding and shows the ID under **Hospital details → Tenant ID**, with a Copy button (later: Hospitals → open the hospital).
3. Dry run:
   ```bash
   python scripts/migrate_legacy_sqlite.py --sqlite /path/to/echo.db --tenant-id <uuid> --uploads-dir /path/to/uploads
   ```
   Check that every table balances (`all_rows_accounted_for: true`) and review the quarantine list.
4. Apply: run the same command with `--apply`. Add `--no-invite-users` if staff should be invited by hand.
5. Verify in the app: patient counts, a few patients end to end, images, the next patient ID.

**Rollback:**
- The SQLite app is untouched and can keep running throughout.
- To undo an import, restore the PostgreSQL backup taken in step 1, or archive the hospital and start again.
- Schema rollback (`alembic downgrade`) is for empty development databases only and must never be run against production data automatically.

### Dry run on a copy of the current `echo.db` (17 Dec 2026)

| Data | Result |
|---|---|
| Settings, numbering | imported; prefix `PAT`, next number 113 |
| Referral doctors, options, report/narrative templates | all imported |
| Z-score references | 18 / 18 (the hospital's own values) |
| Users | 5 / 5 → invitations |
| Patients | 111 / 111 |
| Visits | 164 / 164 (status `scheduled`; the old data has no visit status) |
| Scans | 157 / 157 |
| Clinical reports | 144 imported, **1 quarantined**: report 138 has no patient and its `scan_id` holds the literal text `patient_id`, so it cannot be attached to anyone |
| Audit log | 3 / 3 |
| Images, saved queries | 0 in the source |
| Totals | every source row imported or quarantined; `echo.db` checksum unchanged |

The dry run used a throwaway PostgreSQL database, which was dropped afterwards. Nothing has been applied to any real database.

---

## 11. Frontend changes

All changes are inactive in single-tenant mode. The app asks `GET /api/v1/health` at start-up and only switches behaviour when the backend reports `multi_tenant: true`.

| File | Change |
|---|---|
| `src/api/session.js` (new) | in-memory access token, refresh via cookie, sign-in, hospital/branch switch, logout, invitation and reset calls; clears cached patient lists when the hospital or user changes |
| `src/api/axios.js` | adds the Bearer token; on 401 renews once from the refresh cookie |
| `src/api/authService.js` | multi-tenant sign-in path (MFA, hospital choice, role check against the server role); role switching and demo accounts disabled in this mode |
| `src/main.jsx` | restores the session before the first render |
| `src/App.jsx` | session-aware route guards; `/platform/*` (the console's own pages), `/accept-invitation`, `/reset-password`; sign-out ends the server session; expired session returns to sign-in |
| `src/pages/Home.jsx` | same login page; shows the hospital picker or MFA prompt when needed; "Forgot password?" sends a reset link |
| `src/components/HeaderActions.jsx` | "Switch Role" is replaced by a hospital/branch switcher showing the real role |
| `src/components/AccessRestricted.jsx` | "Switch to Doctor View" hidden |
| `src/pages/PlatformAdmin.jsx` (new) | Super Admin console shell: sidebar navigation by permission, top bar with hospital search (Ctrl+K), phone menu, routes `/platform`, `/platform/hospitals`, `/platform/onboard`, `/platform/billing`, `/platform/audit` |
| `src/components/platform/*` (new) | console pages: **Overview** (totals, scan-volume and new-hospital charts with table views, items needing attention), **Hospitals** (status filter, search, paging; hospital panel with usage counts, details and limits editing, tenant ID, subscription and plan change, trial extension, administrators and branches, suspend/activate/archive/restore, resend invitation), **Onboard hospital**, **Plans & billing** (MRR/ARR, revenue by plan, plan catalogue, subscriptions), **Audit log**; shared UI, charts and formatting helpers. Counts only: no patient records are requested or shown |
| `src/pages/AccountLink.jsx` (new) | accept invitation, reset password |
| `src/components/login/WorkspacePicker.jsx`, `src/components/WorkspaceSwitcher.jsx` (new) | picker, MFA prompt, switcher |

The role cards on the login page stay. In multi-tenant mode they no longer pre-fill demo credentials. The chosen card must match the role the hospital assigned, as before.

---

## 12. Running it

### Single-tenant (unchanged)
See `README.md`. Leave `DATABASE_URL` unset.

### Multi-tenant on a development machine
`backend/scripts/dev_multitenant.py` does the setup: it starts an embedded PostgreSQL 16 (data in `backend/.pgdata`), applies the migrations and handles the Windows driver settings.

```bash
cd backend
venv\Scripts\python -m pip install -r requirements-dev.txt          # once

# 1. Create the platform Super Admin (asks for a password; run again to reset it)
venv\Scripts\python scripts\dev_multitenant.py admin --email you@example.com --name "Your Name"

# 2. Start the API in multi-tenant mode on http://127.0.0.1:8002
venv\Scripts\python scripts\dev_multitenant.py serve

# 3. In another terminal
cd frontend && npm run dev                                         # http://127.0.0.1:3000
```

Sign in on the usual login page with the Super Admin email and password: the app opens the Super Admin portal at `/platform`. A role card must still be selected first; any card works for a platform admin.

The API port (8002) also serves the built copy of the frontend from `frontend/dist`. That copy only has the multi-tenant sign-in once it has been rebuilt with `npm run build`; an older copy fails with "This page is out of date for this server". `serve` prints a warning when `frontend/dist` is older than `frontend/src`. During development, use the dev server on port 3000.

Other commands:
- `dev_multitenant.py invite-link --email <address>` prints the invitation link for a hospital admin or staff member, because no email is sent in development. It re-issues the newest open invitation for that address.
- `dev_multitenant.py stop` stops the embedded PostgreSQL. Data is kept.
- `dev_multitenant.py url` prints `DATABASE_URL` for a database client.

To go back to the single-tenant app, stop `serve` and start uvicorn the usual way, without `DATABASE_URL`. The two modes use separate databases (`echo.db` and `backend/.pgdata`), and multi-tenant mode does not open `echo.db`.

### Tests
```bash
cd backend
pip install -r requirements-dev.txt
pytest                      # creates and drops a throwaway database per run
```
Set `TEST_DATABASE_ADMIN_URL` to use an existing PostgreSQL server (e.g. in CI) instead of the embedded one.

What the 39 tests cover:
- **Isolation:** cross-hospital reads and writes, request-supplied tenant ids, RLS without context, composite keys, pooled connections, multi-hospital users, and the separate login role.
- **Sign-in:** lockout, refresh rotation and reuse, CSRF origin, logout, tampered tokens, legacy login closed.
- **Roles:** receptionist vs doctor, privilege escalation, self-lockout, platform vs hospital separation, suspended and archived hospitals, idempotent onboarding.
- **Compat layer:** legacy JSON shapes, numbering, the visit → scan → report flow with notifications, signed images, settings and templates, staff invitations, blocked mode.
- **Import:** a synthetic legacy database end to end.

### Smoke test done for this document
- The backend ran in multi-tenant mode behind the Vite dev proxy, using a throwaway database with synthetic Tenant A.
- Results:
  - health reports multi-tenant;
  - `/api/patients` without a token returns 401;
  - sign-in sets the HttpOnly refresh cookie scoped to `/api/v1/auth`;
  - refresh without the CSRF header returns 403, and with it 200;
  - a patient created through the legacy path is numbered `SEC-000001`;
  - after logout the refresh returns 401;
  - all new frontend modules compile in the dev server.
- The screens themselves were **not** clicked through in a browser.

### Browser test (headless Chrome, 18 Dec 2026)
A scripted run against a throwaway database and server, with a 1-minute access-token lifetime, passed all 37 checks with no console errors. The only error responses were the expected ones: one 422 from the onboarding validation check, and two 401s that the expired-token check renews and retries. The checks covered:
- login page;
- role card still required;
- Super Admin sign-in to `/platform`;
- onboarding validation (short name rejected in the form; the server's error names the field);
- onboarding success; the new hospital's panel opens and shows its tenant ID;
- keyboard: Shift+Tab stays inside the hospital panel; arrow keys and Home move between its tabs; the status filter is a radio group driven by arrow keys; Ctrl+K focuses the hospital search and a bare "/" does not;
- hospital panel opened from the list (`?hospital=` in the address);
- hospital details edit, and limits edit (the new limit is shown and focus returns to Edit);
- trial extension; plan change that clears customised limits so they follow the new plan (offered unticked, because the limits had been customised);
- administrators and branches tab;
- suspend with a reason, then activate, each from a confirmation dialog;
- Escape closes the panel; browser Back with a confirmation open over the panel closes both and leaves page scrolling unlocked;
- a `?hospital=` value that is not a hospital ID is ignored (no panel, no crash);
- plans & billing; audit log entries with details; chart table view;
- phone layout menu (opens as a dialog, closes with Escape);
- reload and deep link keep the session;
- **expired access token renewed and the request repeated**;
- sign-out, then `/platform` and `/platform/hospitals` refused;
- invitation link opened, token removed from the address bar, invitation accepted, landing on the existing dashboard with the hospital shown in the header;
- the existing Patients screen;
- wrong role card refused, right card accepted;
- hospital admin refused from `/platform` and `/platform/billing`.

A second run (visual tour, synthetic usage counters for Tenant A "Shanthi Echo Centre" and Tenant B "Chennai Heart Centre") took screenshots of every console page at desktop, tablet and phone widths, with no console or API errors. At 390 px wide no page scrolls sideways; wide tables scroll inside their own frame.

The test script is not part of the repository yet.

### Deployment
- **`render.yaml` still deploys the single-tenant app; it is not changed.**
- `render.multitenant.yaml` is a separate blueprint: a PostgreSQL database, a backend running `alembic upgrade head` before deploy, a 5 GB disk for files, and a static frontend that rewrites `/api/*` to the backend.
  - The same-origin rewrite matters: two `*.onrender.com` hosts are different sites, so the refresh cookie would not be sent cross-site.
  - **This blueprint has not been deployed or validated on Render.**
- `docker-compose.multitenant.yml` and `backend/Dockerfile.multitenant` exist for local use. **They have not been run** (no Docker on the development machine used).
- Production settings that are required (the app refuses to start without them when `ENVIRONMENT=production`):
  - `JWT_SECRET_KEY`;
  - `DATA_ENCRYPTION_KEY` (32 random bytes, base64);
  - `COOKIE_SECURE=true`;
  - `ALLOWED_ORIGINS` listing real origins (`*` is refused).

  See `backend/.env.example`. No secret is read from `VITE_*` variables.

---

## 13. Known limitations and risks

1. **Browser testing is partial.** The Super Admin and hospital-admin paths pass a scripted headless-Chrome run (section 12). Still untested in a browser:
   - the hospital picker (users in several hospitals);
   - the MFA prompt;
   - the branch switcher;
   - the password-reset page;
   - the clinical screens (scans, reports, images) used end to end in multi-tenant mode.
2. **Patient data in browser storage.** The existing screens cache patient lists in `localStorage`. The cache is cleared on sign-in, logout and hospital/branch switch, but it still sits on the device while a user is signed in. Removing that cache is a change to existing screens and was not made.
3. **Offline demo sign-in.** If `/api/v1/health` cannot be reached at start-up, the frontend assumes single-tenant mode and the old offline demo sign-in still works. It exposes no data, because every API call needs a token, but it shows empty screens.
4. **`users` update policy** at the database level allows members of the same hospital to update each other's user row. The application only allows it through permission-checked endpoints, but the database rule should be narrowed.
5. **Visit status** is not present in the old data, so imported visits are `scheduled`.
6. **No malware scanning** of uploads (`malware_status = skipped`). Files are type- and size-checked only.
7. **Rate limiting is in memory, per process.** Behind several workers or instances it needs Redis (`REDIS_URL` is reserved, not used). The client IP behind a proxy should be verified on the target host.
8. **Plan changes and limits.** At onboarding a hospital gets its plan's limits copied onto it, and the server's plan change (`POST /platform/tenants/{id}/subscription`) does not touch them, nor the hospital's `trial` status. The console offers to clear the limits so they follow the new plan, and the limits can be edited in the hospital panel. `PUT /platform/tenants/{id}` does not validate the values of `max_*`; the console checks them (whole numbers from 0 to 1,00,00,000, or blank), but the API should too.
9. **Plan prices** in the seed data (`free_trial`, `basic` ₹2,999, `professional` ₹7,999, `enterprise` ₹19,999 per month) are placeholders and need a business decision.
10. **Report sign-off.** The existing report screens still use their own "Completed" status (mapped to `approved`, still editable). The formal review → approve → sign → lock workflow is not built.
11. **Compliance.** No penetration test, security audit or compliance review (DPDP Act, ABDM, ISO 27001, HIPAA or any other) has been carried out. Nothing here should be described as compliant or certified until an independent review says so.

---

## 14. Remaining work, in suggested order

1. **Browser QA** of all multi-tenant screens, with Tenant A and Tenant B synthetic data.
2. **Staging deployment** with the separate login role, real SMTP and backups; then validate the Render blueprint.
3. **Report workflow:** review/approve/sign/release, version history, PDF generation, QR verification link, signed downloads.
4. **Remaining legacy endpoints** that answer 501, if any screen still needs them (check with the browser pass).
5. **Subscriptions:** Razorpay orders, webhooks (signature-verified, idempotent via `payment_webhook_events`), invoices, grace periods. Needs Razorpay keys.
6. **Patient billing** (schema exists).
7. **Notifications:** email templates; SMS/WhatsApp provider (needs an account).
8. **Hospital analytics** and the Super Admin revenue views.
9. **S3-compatible storage** for files (needs a bucket), malware scanning, and file retention rules.
10. **Referral-doctor and patient portals.**
11. **Support access with hospital consent, and audited impersonation.**
12. **Operations:** central logging, metrics and alerting, Redis-backed rate limiting, backup and restore drills, an independent security review.

---

## 15. New and changed files

**Backend (new):**
- `app/` (whole package);
- `alembic/`, `alembic.ini`;
- `scripts/dev_multitenant.py`, `scripts/dev_postgres.py`, `scripts/create_super_admin.py`, `scripts/migrate_legacy_sqlite.py`;
- `tests/`, `pytest.ini`;
- `requirements-multitenant.txt`, `requirements-dev.txt`;
- `.env.example`;
- `Dockerfile.multitenant`.

**Backend (changed):** `main.py`, which calls `install_multitenant(app)`, keeps the `*` CORS rule only in single-tenant mode, and skips the SQLite start-up work (`init_db`) in multi-tenant mode.

**Frontend:** see section 11; also `frontend/.env.example`.

**Root:**
- `MULTI_TENANT_IMPLEMENTATION.md`;
- `render.multitenant.yaml`;
- `docker-compose.multitenant.yml`;
- `.gitignore` (adds `backend/storage/`, `backend/.pgdata/`, `backend/.env` and SQLite WAL files).

**Not changed by this work:** `render.yaml`, `backend/requirements.txt`, `backend/Dockerfile`, all clinical calculation code. `backend/echo.db` is only ever opened read-only (its local copy differs from the committed one because it is the working database).
