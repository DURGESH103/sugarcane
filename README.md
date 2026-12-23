# SugarCane Connect

Farmer, cane procurement and payment management for a sugar factory.
React web app (staff, admin and farmer portals) with a Django REST API on MySQL.

> **Status: Phase 6, farmer self-service portal.** A phone-first farmer portal (Home · Cane ·
> Payments · Help · Me): one-call dashboard, delivery detail with the weighment slip, statement
> download (PDF/CSV), complaints with replies, attachments and reopening, profile change requests
> reviewed by staff, factory contact and help questions, and an offline copy of what was last seen.
> Staff get a complaints inbox, change-request review and help-content admin.
>
> Phase 5: farmer finance. Cane rates with two-person approval, cane credits from accepted
> weights, advances, deductions and adjustments, payments (prepare → approve → paid/failed, reversals),
> an append-only farmer ledger, outstanding balances, bank file export, reconciliation, receipts, and
> each farmer's own account in the portal. No real bank transfers are made.
>
> Phase 4: weighbridge. Phases 1–3 plus two-weighing weighments (gross in, tare out),
> automatic capture through a local weighbridge agent (simulator until the real protocol is known),
> manual fallback, approved corrections, weighment slips and weighbridge reports.
>
> Phase 3: land, crops and cane procurement. Phase 1 (sign-in for all three portals,
> roles and permissions, user administration, audit trail, notifications, app shell), Phase 2 (grower
> registration, verification, approval, import/export) and Phase 3: factory seasons, land records,
> crop registration and history, cane varieties and area units, vehicles and transporters, cane
> deliveries (registration, arrival, rejection, cancellation, receipts), delivery dashboards and
> reports, and the farmer's own land and deliveries in the portal. Weighbridge, rates and payments
> arrive in later phases.

## Stack

| Layer    | Technology |
|----------|------------|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, React Router, TanStack Query, React Hook Form + Zod, Lucide icons |
| Backend  | Django 5.2, Django REST Framework, SimpleJWT, django-filter, drf-spectacular (OpenAPI), Celery |
| Data     | MySQL 8, Redis (cache, rate limits, Celery broker) |
| Tests    | Pytest (backend), Vitest + Testing Library (frontend), Playwright (end-to-end) |

## Repository layout

```
backend/
  config/            settings (base, dev, test, prod), root URLs, Celery app
  apps/core/         API envelope, errors, pagination, request IDs, logging, health check
  apps/accounts/     users, roles, permissions, JWT sessions, OTP, passwords, admin APIs
  apps/audit/        append-only audit log
  apps/notifications/ in-app notifications and SMS adapters
  apps/locations/    states, districts, talukas, villages
  apps/farmers/      farmer registration, verification, documents, bank details
  apps/seasons/      factory (crushing) seasons
  apps/land/         land records, cane varieties, area units, crop registrations
  apps/procurement/  vehicles, transporters, cane deliveries, delivery reports
  apps/weighbridge/  weighbridge devices, agent API, weighments, corrections, reports
weighbridge-agent/   local service for the weighbridge PC (reads the indicator, sends readings)
frontend/
  src/components/ui  design-system components (Button, DataTable, Dialog, Toast, …)
  src/components/layout  staff/admin shell, farmer shell, sign-in layout
  src/features/      auth, dashboard, users, roles, audit, notifications, profile, farmers,
                     registration, locations, seasons, land, procurement, weighbridge
  src/lib/           API client (token refresh, errors), formatting, hooks
  e2e/               Playwright end-to-end tests
docs/setup_mysql.sql one-time database and user setup
```

## Prerequisites

- Python 3.12+ (developed on 3.13)
- Node.js 22+
- MySQL 8.0 or 8.4
- Redis 5+ recommended (a Redis 3 Windows port works for development; see *Troubleshooting*)

## 1. Database

Create the database and an application user with its own password (never the root account):

1. Choose a strong password and put it in `backend/.env` as `DB_PASSWORD` (step 2).
2. Edit a copy of `docs/setup_mysql.sql`, replacing `CHANGE_ME_APP_PASSWORD` with that password.
3. Run it as an administrator: `mysql -u root -p < setup_mysql.sql`

The app user gets rights on `sugarcane_connect` and on `test_sugarcane_connect` (used by the test suite) only.

## 2. Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate            # macOS/Linux: source .venv/bin/activate
pip install -r requirements/dev.txt
copy .env.example .env            # macOS/Linux: cp .env.example .env
```

Edit `backend/.env`:

- `DJANGO_SECRET_KEY` and `JWT_SIGNING_KEY`: two different long random strings, for example
  `python -c "import secrets; print(secrets.token_urlsafe(50))"`
- `DB_PASSWORD`, `DB_PORT` (3306 by default; MySQL 8.4 installers sometimes use 3307)
- `REDIS_URL` if Redis is not on `127.0.0.1:6379`
- `FIELD_ENCRYPTION_KEYS`: encrypts bank account numbers. Generate with
  `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`
- `FIELD_HASH_KEY`: a separate long random string, used to find duplicate bank accounts
- `PRIVATE_MEDIA_DIR` (optional): where uploaded farmer documents are stored, default `backend/private-media/`

> **Back up `FIELD_ENCRYPTION_KEYS` and `FIELD_HASH_KEY` with the database.** Without them, stored bank
> account numbers cannot be read and duplicate checks stop matching. To rotate the encryption key, put the
> new key first: `FIELD_ENCRYPTION_KEYS=<new>,<old>`. Old values stay readable. Never change `FIELD_HASH_KEY`
> once data exists. Back up `private-media/` too: it holds the documents and is not served publicly.

Then:

```bash
python manage.py migrate                    # creates tables and seeds the 7 roles + permissions
python manage.py create_superadmin --username admin --full-name "Your Name" --email you@example.com
python manage.py runserver                  # http://127.0.0.1:8000
```

`create_superadmin` prompts for the password (or reads `SUPERADMIN_PASSWORD` for scripted setups).

**Optional demo accounts (development only).** This creates one user per role, all with the password you choose:

```bash
set DEMO_PASSWORD=<a password with letters and digits>     # PowerShell: $env:DEMO_PASSWORD="..."
python manage.py seed_demo_users
```

| Username      | Role                 | Signs in at |
|---------------|----------------------|-------------|
| `admin`       | Super Admin          | `/admin/login` (or `/login`) |
| `manager`     | Factory Manager      | `/admin/login` (or `/login`) |
| `registrar`   | Registration Officer | `/login` |
| `weighbridge` | Weighbridge Operator | `/login` |
| `accounts`    | Accounts Manager     | `/login` |
| `accountant`  | Accountant           | `/login` |
| `9800000007`  | Farmer               | `/farmer/login` (password or SMS code) |

**Optional demo farmers (development only).** This adds demo talukas and villages in Kolhapur and Pune, an
approved farmer record for `9800000007`, and two applications waiting for review (`9800000011`, `9800000012`):

```bash
python manage.py seed_demo_farmers
```

**Villages and talukas.** States and Maharashtra's districts are created by the migrations. Talukas and
villages come from your own list. Import them from a CSV file (see `docs/locations_template.csv`:
`state,district,taluka,village,pincode`), or maintain them under *Farmers → Villages and talukas*:

```bash
python manage.py import_locations path/to/villages.csv --dry-run   # check only
python manage.py import_locations path/to/villages.csv
```

In development, SMS messages such as sign-in codes are written to the backend console (`[DEV SMS] …`).

**Background jobs.** Celery runs tasks inline in development. To run a worker:
`celery -A config worker -l info` (on Windows add `--pool=solo`).

## 3. Frontend

```bash
cd frontend
npm install
npm run dev                                 # http://localhost:5173
```

The dev server proxies `/api` to `http://127.0.0.1:8000`, so the refresh cookie stays same-origin.
Set `VITE_API_PROXY_TARGET` to point it elsewhere.

## API documentation

With the backend running:

- Swagger UI: <http://127.0.0.1:8000/api/v1/docs/>
- ReDoc: <http://127.0.0.1:8000/api/v1/redoc/>
- OpenAPI schema: <http://127.0.0.1:8000/api/v1/schema/>

In production the docs are restricted to signed-in staff.

All responses use one envelope:

```json
{ "success": true, "data": { … }, "meta": { "pagination": { … } } }
{ "success": false, "error": { "code": "validation_error", "message": "…", "fields": { … }, "request_id": "…" } }
```

## Tests

```bash
# Backend: uses the MySQL test database by default
cd backend
pytest                                      # add --cov=apps for coverage
DB_ENGINE=sqlite pytest                     # quick run without MySQL (PowerShell: $env:DB_ENGINE="sqlite"; pytest)
ruff check . && ruff format --check .

# Frontend
cd frontend
npm test                                    # unit/component tests (Vitest)
npm run lint && npm run typecheck && npm run format:check

# End-to-end (Playwright). Starts its own API on :8001 with a throwaway SQLite DB
# and serves the production build on :5174; it never touches your dev data.
npx playwright install chromium             # first time only
npm run e2e
```

The end-to-end run generates a fresh demo password each time and reads farmer sign-in codes
from a file-based SMS outbox (`FileSMSBackend`), so no test-only API exists in the app.

## Farmer registration (Phase 2)

| Step | Who | Where |
|------|-----|-------|
| Register online: mobile + SMS code, details, bank, document photos | Farmer | `/register` (linked from the farmer sign-in page) |
| Or register at the office | Registration Officer | *Farmers → Add farmer* |
| Check documents, bank details and possible duplicates; verify | Registration Officer | *Pending registrations*, *Document verification* |
| Approve (issues the Farmer ID `SCF-NNNNNN` and portal access) or reject | Factory Manager / Super Admin | *Pending registrations → Waiting for approval* |
| Check application status | Farmer | `/register/status` |
| See own record, update contact details, upload documents | Farmer | Farmer portal → *My record* |

- **Status flow:** Pending → Verified → Approved ⇄ Suspended; Pending or Verified → Rejected. Changing a
  verified farmer's details, bank account or documents sends the record back for review.
- **Duplicates:** the same mobile number or bank account is refused outright. The same name together with
  the same village, date of birth or relative's name is flagged and must be cleared before verification.
- **Documents:** JPG, PNG or PDF up to 5 MB, checked by content (not by file name). Photos are re-encoded,
  which removes location data. PDFs with scripts, attachments or encryption are refused. Aadhaar numbers
  are never collected.
- **Import:** *Farmers → Import*. Check the file first (nothing is saved), then import. All rows must be valid.
  Imported farmers are approved straight away and keep their existing IDs if given.

## Land, crops and deliveries (Phase 3)

**Before the first delivery** a factory manager (or super admin):

1. adds the crushing season under *Administration → Seasons* and opens it (only one season can be active);
2. adds the cane varieties the factory accepts under *Land → Varieties and units* (the list starts empty);
3. adds local land units such as bigha or kattha with the size used in the district (hectare and acre are built in).
   A unit without a size is kept as entered and left out of hectare totals.

| Record | Numbering | Rules |
|---|---|---|
| Land record | — | One plot (village + survey/khesra number) per farmer; the same plot on another farmer is shown as a possible co-holder, not blocked. Archived, never deleted. |
| Crop registration | `CR-<season code>-000001` | Planted area per season cannot exceed the plot. Closed seasons accept only past (harvested) crops. Harvest starts automatically when the first delivery from the crop arrives. |
| Cane delivery | `DL-<season code>-000001` | Only for **approved** farmers and the **active** season. Registered → Arrived → (Accepted after weighment, Phase 4); Rejected or Cancelled with a reason. |

Duplicate deliveries are prevented three ways: each form submission carries a request id (a retry
returns the first delivery), slip numbers are unique within a season, and a vehicle can carry only one
open delivery. Every print of a receipt is counted; reprints are marked as duplicate copies. Set
`FACTORY_NAME` in `backend/.env` to print the factory's name on receipts.

Accepted weight and acceptance come from the weighbridge module (Phase 4); until then deliveries that
have arrived show *Awaiting weighment*.

## Weighbridge (Phase 4)

**Workflow (two weighings):** the loaded vehicle is weighed in (**gross**), unloads, and is weighed out
empty (**tare**). The operator checks the weights and **confirms**; the delivery is then *Accepted*
with **net = gross − tare** as its accepted weight, the vehicle is freed and the farmer gets an SMS and
an in-app notice. Slip numbers look like `WS-2627-000001`.

- **Automatic:** the weighbridge agent (`weighbridge-agent/`, see its README) runs on the PC next to the
  indicator and sends readings with a per-device key. The desk shows the live weight and allows capture
  only of a **stable, valid, recent** reading; that exact reading is stored with the weighment and can
  back only one capture. The browser never touches the hardware.
- **Manual fallback:** needs the `weighbridge.manual` permission and a reason; it is marked
  *Manual entry* on the slip, in the record and in reports.
- **Corrections:** the captured weights are never changed. A correction is requested with a reason and
  must be approved by **someone else** (`weighbridge.correct_approve`); the approved value becomes the
  weight used and the delivery's accepted weight is recalculated. Unfinished weighments are voided with a
  reason instead; nothing is deleted.
- **Devices:** connection settings and the frame pattern come from the indicator's manual. Real devices
  stay inactive until a pattern is entered (the form can test it on a sample frame). Calibration
  certificates are recorded per device; an expired calibration is shown as a warning.

**MySQL time zones:** date filters and day reports do not rely on MySQL's time zone tables (they are
usually not loaded on Windows), so they work on a plain installation.

## Farmer finance (Phase 5)

**Rule of the ledger:** every money event is one line in the farmer's ledger, positive when owed to the
farmer and negative when paid or recovered. Lines are never edited or deleted; mistakes are corrected
with reversal or revision lines, each with a reason and an audit entry.

    outstanding = cane credits + approved adjustments − advances − deductions − payments

**Units and rounding:** quantity is the accepted net weight in kg (from the weighbridge) ÷ 1000 =
tonnes (exact). Rates are ₹ per tonne. Each delivery's amount = tonnes × rate, rounded **once** to the
paisa, half up; totals are sums of those amounts. All arithmetic uses Python `Decimal`.

**Pricing date:** the date the weighment was confirmed. The applicable rate is the approved rate for the
delivery's season and variety with the latest effective date on or before that day; a variety's own
rate beats an "all varieties" rate. Approved rates cannot change: a new rate gets a later date.

**Two people for every money step** (enforced by the server, not only the screens):

| Step | Done by (default) | Approved by (default) |
|---|---|---|
| Cane rate | Accounts Manager | Factory Manager |
| Advance, deduction, adjustment | Accountant | Accounts Manager |
| Payment | Accountant prepares | Accounts Manager approves; Accountant records the bank result |
| Reversal of a paid payment | Accounts Manager | (not the person who recorded it as paid) |

Deductions are only possible in **categories the factory defines** (none are built in) and need a reference.

**Payments:** full or partial, several per farmer; a payment can never exceed what is outstanding after
other open payments. Paid payments are allocated to deliveries oldest first, and the same rupee can
never be allocated twice. Each farmer's account row is locked during money operations (tested with
concurrent requests on MySQL). Approved bank transfers are downloaded as a CSV for the bank's portal
(it contains full account numbers; the download is logged). The bank's result file (CSV:
`payment_number,status,amount,bank_reference,paid_on,reason`) can be checked and then applied; rows
that do not match exactly are reported, never forced.

**Pricing workflow:** *Finance → Payment calculation* lists accepted deliveries as ready, posted, to
revise (weight corrected or a rate approved later) or missing a rate. Posting adds the credit lines.

## Farmer portal (Phase 6)

**Signing in:** SMS code, or mobile number and a password set through *Forgot password* (no PIN).

**What a farmer may change directly:** only their email. Name, relation and father's/husband's name,
mobile, date of birth, gender, village, address, PIN code and bank account go through a **change
request** (`PCR-YYYY-NNNNNN`), optionally with a supporting document. Staff with `farmers.update`
approve or reject it under *Farmers → Change requests*; approval applies it through the normal farmer
update (audited) and a new bank account must be verified again. One pending request per farmer.

**Complaints** (`CMP-YYYY-NNNNNN`): fixed categories (Payment, Weighment, Delivery, Registration or
profile, Land or crop, Other), optionally linked to one of the farmer's own deliveries or payments, up
to 3 photos/PDFs per message. Statuses: Open → In progress → Resolved → Closed. Staff replies notify
the farmer; resolving needs a reply and also sends an SMS. Internal notes and their attachments are
never shown to the farmer. A farmer can close a complaint, or reopen a resolved one within
`COMPLAINT_REOPEN_DAYS` (default 15) days. Permissions: `complaints.view`, `complaints.manage`,
`portal.manage` (contact details and help questions).

**Ownership:** every `/api/v1/farmer/me/...` endpoint is scoped to the signed-in farmer; another
farmer's delivery, complaint, attachment or request id returns 404.

**Offline:** production builds register a service worker that caches the app shell (never API
responses). The farmer portal keeps the data it last loaded in `localStorage` for up to 7 days, tied to
that farmer; it is removed at sign-out and when the session ends. Opening the portal without a signal
shows that copy read-only with an offline banner; the session is renewed when the connection returns.

## Reports, analytics and notifications (Phase 7)

**Dashboard analytics:** the admin and staff dashboards show farmer counts, cane received (today,
this month, financial year April–March, current season), the last 30 days by day, the top villages,
the weighbridge today and farmer payments. Each block appears only with the matching view permission;
every chart has a "Show as a table" view. "Cane received" always means the accepted net weight on the
date its weighment was confirmed.

**Report centre** (`/reports`): 13 reports. They are farmer registrations, farmers by village,
farmer-wise supply, daily deliveries, monthly and annual procurement (the annual one by variety),
weighbridge activity, farmer payments, pending payments (as of a date), the farmer ledger statement
(with an opening balance), advances, deductions and season comparison. Filters: date range, farmer,
State → District → Taluka → Village, season, variety, and delivery or payment status, depending on
the report. Totals are computed in the database from the same rows the table shows. Each report has
an Excel, CSV and PDF export (at most 50,000 rows; narrow the filters above that) and a print view
(at most 1,000 rows). Exports carry the factory details, the filters used and who generated them, and
every export is written to the audit trail. Money columns need `finance.view`, and exports need the
module's export permission.

**Factory details** (*Administration → Factory details*, `settings.manage`): name, address, phone,
email, GSTIN and a JPEG/PNG logo, printed on reports and exports. Nothing is invented: empty fields are
left out. If no name is saved, `FACTORY_NAME` from `.env` is used.

**Notifications:** in-app notices are always sent. Under *Administration → Notification settings*
(`settings.manage`), an admin chooses which events also send an SMS (farmers only) and an email (anyone
with an address). The events are registration submitted, approved and rejected; delivery recorded and
weighed; payment approved, paid and failed; complaint updated and resolved; and change request decided.
SMS and email are sent by Celery tasks after the database change commits, with up to
`NOTIFICATION_MAX_ATTEMPTS` (default 3) tries and growing delays. The *Message log* lists every SMS and
email, and failed ones can be retried. Sign-in codes are sent straight away and never stored in the log.

Configure the providers in `backend/.env` (see `.env.example`). Until they are set, SMS goes to the
console and email to the console backend:

- **SMS (MSG91):** `SMS_BACKEND=apps.notifications.sms.MSG91SMSBackend`, `MSG91_AUTH_KEY`,
  `MSG91_SENDER_ID`, and `MSG91_TEMPLATES`, which needs one DLT-approved flow template id per purpose:
  `LOGIN`, `PASSWORD_RESET`, `REGISTRATION` and each event name above (for example `PAYMENT_PAID`).
  Template variables are sent as `var1`, `var2`, … A purpose without a template fails permanently and
  shows in the message log.
- **Email (SMTP):** `EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend`, `EMAIL_HOST`,
  `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`.
- **Workers:** development runs tasks inline (`CELERY_TASK_ALWAYS_EAGER` defaults to true in dev, false elsewhere). In production run
  `celery -A config worker -l info` with Redis. If the queue was down, messages stay queued. Send them
  with `python manage.py send_notifications [--limit 200]`, for example from cron every few minutes.

## Profile photos

Every user, staff or farmer, can add, change or remove their own photo on *My profile*
(`PUT`/`DELETE /api/v1/auth/me/photo/`). The photo must be a JPEG or PNG of at most 5 MB. The server
checks the real file type, crops it to a 512 px square and saves it again as a JPEG, so camera and
location (EXIF/GPS) data are removed. Photos are kept in private storage. A user can always fetch
their own photo, and users with `users.view` can fetch anyone's (`/api/v1/users/{id}/photo/`). Every
change is written to the audit trail.

## Security model (Phase 1)

- **Sessions:** short-lived access token (10 min) kept in memory only. The refresh token (7 days, rotated,
  reuse detected) lives in an `HttpOnly`, `SameSite=Strict` cookie scoped to `/api/v1/auth/`, and
  refresh and logout also require a double-submit CSRF header.
- **Revocation:** password change, password reset, role change and deactivation end all of a user's sessions.
- **Brute force:** 5 failed sign-ins lock an account for 15 minutes; per-IP rate limits on sign-in, OTP and password endpoints.
- **OTP:** 6 digits, stored hashed, valid 5 minutes, 3 attempts, 60 s resend cooldown, 5 per hour.
  Responses are identical whether or not an account exists.
- **Passwords:** Argon2 hashing, minimum 8 characters with a letter and a digit, common passwords rejected.
  Admin-created accounts must change their temporary password at first sign-in.
- **Access control:** every API checks permissions server-side. Roles grant permissions,
  and individual users can have extra grants or denials. Super Admin always has full access.
- **Audit:** sign-ins, failures, lockouts, password events, user and role changes are recorded with IP
  and request ID. The log cannot be edited through the app.
- **Farmer data (Phase 2):** bank account numbers are encrypted at rest and shown masked. Showing the full
  number needs `farmers.view_bank` and is audited, as is opening a document. Documents are private files
  served only through permission-checked API calls. Farmers can only ever reach their own record.

## Troubleshooting

- **`Vitest failed to find the current suite` on Windows with Git Bash.** Git Bash can start Node with a
  lower-case drive letter (`d:\…`), which makes Vitest load two copies of itself. Run `cd /D/…`
  (upper-case) or use PowerShell/cmd.
- **Redis 3.x (old Windows port).** Supported for development; the cache is configured with `protocol: 2`.
  Use Redis 6+ (or Memurai on Windows) in production.
- **`Found another Vite dev process` when running `npm run e2e`.** The E2E suite serves a production build
  with `vite preview` for this reason. Make sure ports 8001 and 5174 are free.
- **MySQL "Access denied".** Check `DB_PORT`; MySQL 8.4 installers often use 3307 when 8.0 already holds 3306.
