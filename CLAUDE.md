# BloodLink DZ — instructions for Claude Code

Master 1 "Advanced Databases" mini-project (cloud databases), Université Badji Mokhtar – Annaba.
Team: Lakaf Adlane, Lakroun Mohamed Raid, Djaoued Mehdi, Younes Mohamed Cherif. Supervisor: Dr. Klai.
**Deadline: 16 Dec 2026.** Deliverables: a report (20 pages max, PDF) + a 10–15 min presentation with a live demo.

Everything is decided in `PROJECT.md`. Follow it. **Keep the scope small**: this is a module mini-project. Do not add features that are not in PROJECT.md.

## What already exists

| Path | Status |
|---|---|
| `db/01_types.sql` … `db/06_indexes.sql` | **Written and tested** on a local PostgreSQL 16: schema, inheritance, range types, exclusion constraint, functions, RLS and seed all run without errors. Seed gives 69 wilayas, 30 hospitals, 10,000 donors, 60 staff, 500 requests and 40,000 bags (~23 MB). |
| `report/report.html` + images | The report source (18 pages). Yellow `.todo` boxes and `.ph` spans mark what must be filled with real results. |
| `report/BloodLink DZ - Report.pdf` | Current export of the report. |
| `db/07_queries.sql`, `db/backup.sh`, `db/results/` | Q1–Q6 benchmarks (Railway, EU West) and the backup script. |
| `db/08_access.sql` | **Scope change, 15 Dec 2026 (decided by the team):** accounts, roles (RBAC), sessions, API keys with manager approval, 5 blood transfusion centres (CTS). Applied on Railway. |
| `api/` | Fastify API on Railway. Q1–Q6 plus auth, users, facilities, donors CRUD, bags, requests, API keys. `scripts/smoke.sh` (18 read-only checks), `scripts/rbac_test.sh` (39 checks, writes data: run on a test DB). |
| `web/` | Next.js dashboard on Railway: login, role-based pages, "Show SQL" behind the corner SQL switch. |

Tested behaviour (keep it working):
- As `bloodlink_api` with `app.hospital_id = '3'`, `SELECT count(*) FROM donor` returns only hospital 3's donors; with `''` (the coordinator) it returns 0.
- A second donation by the same donor within 56 days fails with `violates exclusion constraint "one_donation_per_8_weeks"`.
- `SELECT * FROM fn_find_suppliers(<open request id>)` returns ranked suppliers; `CALL sp_fulfil_request(<request>, <supplier>)` reserves the bags and marks the request fulfilled.

## Run order (local or Railway)
```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/01_types.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/02_schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/03_functions.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v api_password='CHANGE_ME' -f db/04_security.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/05_seed.sql
# run 07_queries.sql once here (no indexes), then:
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/06_indexes.sql
# accounts, roles, API keys, transfusion centres (needs 04 first: grants to bloodlink_api)
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/08_access.sql
# run 07_queries.sql again (with indexes) and compare EXPLAIN ANALYZE times
```
Demo API keys: hospital *n* has key `bl_demo_n` (migrated by 08 into `api_key`, hash only). Demo logins: `manager@bloodlink.dz`, `hospital<n>@bloodlink.dz`, `centre31`–`centre35@bloodlink.dz`, password `BloodLink-demo-2026`. Replace all of these before any real use. **Live Railway (15 Dec 2026):** already rotated, because the repo is public: every account's password is `DEMO_PASSWORD` in `.env`, the `bl_demo_n` keys are revoked, and `smoke.sh` uses `HOSPITAL_KEY` from `.env`. The login page's demo help shows `DEMO_PASSWORD` from the web service env (set on Railway, never in git), else the seed password.

## Next tasks, in this order
1. **`db/07_queries.sql`**: Q1–Q6 from PROJECT.md, each commented (purpose and database feature shown) and each wrapped in `EXPLAIN (ANALYZE)`. Also add `db/backup.sh` (`pg_dump` to `./backups/`).
2. **Railway**: create the project and the PostgreSQL service, run the scripts in the order above, and record the real `EXPLAIN ANALYZE` times before and after indexes.
3. **`api/`**: Fastify + TypeScript + `pg`, exactly 6 endpoints (one per query), as in the PROJECT.md "Queries and API endpoints" table.
4. **`web/`**: Next.js dashboard, 3 pages (Overview, Requests, Hospital) for the national coordinator.
5. **Report**: fill every `.todo` box and `.ph` span in `report/report.html` with real outputs, screenshots, timings and cost, then re-export the PDF (see "Report" below). Update the script table in section 2.5 to match the real files (`06_indexes.sql`, `07_queries.sql`).

## Stack (do not change)
- PostgreSQL 16+ on **Railway**, used as an **object-relational** DBMS.
- API: Fastify (TypeScript), its own Railway service, the ONLY thing that connects to the database (private `DATABASE_URL`), as role `bloodlink_api`, never `postgres` (superusers bypass RLS).
- DB access: `pg` with raw parameterised SQL (`$1`) and calls to the SQL functions. No ORM.
- Frontend: Next.js (TypeScript). It calls the API only, with the coordinator key kept server-side in an env var.

## API rules
- Auth (since 08_access.sql): `Authorization: Bearer <session>` for logged-in users (dashboard), or `X-API-Key` for an **approved** key in `api_key` (hashed, looked up by `fn_authenticate_key`), or the env system key (acts as a manager). Passwords: bcrypt via pgcrypto `crypt()`; the API role cannot SELECT `password_hash` (column privileges), login goes through `fn_login` (SECURITY DEFINER).
- Roles: `manager` (national, no facility), `hospital` (CHU/EPH staff), `centre` (CTS staff = supplier). Role checks in `api/src/rbac.ts`; the database repeats them (RLS on `donor` and `api_key`, triggers on role↔facility and "centres never request").
- Each request also sets `app.role` with `set_config(..., true)` (drives the `api_key` policies).
- For every request, inside one transaction: `SELECT set_config('app.hospital_id', $1, true)` with the caller's hospital id, or `''` for the coordinator. Then run the query or function, then COMMIT.
- Endpoints: `POST /donations` (Q1), `GET /stock` (Q2), `POST /requests/:id/fulfil` (Q3, `CALL sp_fulfil_request`), `DELETE /donors/:id` (Q4, returns 404 when RLS hides the donor), `GET /requests/:id/suppliers` (Q5), `GET /shortages` (Q6).
- Map Postgres errors to clear HTTP codes: exclusion violation → 409, raised exception in the procedure → 409, not found → 404.
- NOT in scope: JWT (sessions are revocable rows instead), rate limiting, audit logs, Swagger, webhooks, self sign-up.

## UI
- Use the team's design skills: **impeccable**, **taste**, **ux-ui-pro-designer**.
- Every card has a "Show SQL" toggle that shows the static SQL text of its query.
- Calm neutral base, light and dark. Red means only "critical shortage". Use tabular numbers, and chart titles that state the finding.

## Report
- Edit `report/report.html` only. Keep it at **20 pages max** and keep the existing style.
- Re-export with WeasyPrint: `pip install weasyprint && python -c "import weasyprint; weasyprint.HTML('report/report.html', base_url='report').write_pdf('report/BloodLink DZ - Report.pdf')"`, or open the HTML in Chrome and print to PDF (A4, no margins, background graphics on).
- Replace the example benchmark numbers in section 2.7 with the real Railway measurements, then remove the "Example values" note.
- Algeria has **69 wilayas** (since Nov 2025). Keep that number consistent everywhere.

## General rules
- Every engineering decision gets a one-line "why" (in a SQL comment, a code comment or PROJECT.md). Teachers grade the reasoning.
- Never commit `.env` files, keys or connection strings.
- Build order: database → API → UI → report.
