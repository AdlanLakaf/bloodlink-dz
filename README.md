<div align="center">

# 🩸 BloodLink DZ

**A shared blood-stock platform for Algerian hospitals and blood transfusion centres:
who has which blood, what runs short, and who can cover a request.**

[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%2B%20object--relational-336791?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Fastify](https://img.shields.io/badge/API-Fastify%205%20·%20TypeScript-000000?logo=fastify&logoColor=white)](https://fastify.dev/)
[![Next.js](https://img.shields.io/badge/Dashboard-Next.js%2016-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![Railway](https://img.shields.io/badge/Cloud-Railway%20·%20EU%20West-0B0D0E?logo=railway&logoColor=white)](https://railway.com/)
[![Data](https://img.shields.io/badge/data-100%25%20synthetic-3f5a4d)](#-demo-data)

[**Live demo**](https://web-production-c5b9ffab.up.railway.app) · [Report (PDF)](report/BloodLink%20DZ%20-%20Report.pdf) · [SQL scripts](db/) · [API](api/) · [Dashboard](web/)

<img src="docs/screenshots/overview.png" alt="National overview: days of supply by wilaya for one blood group, critical wilayas flagged in red" width="100%">

</div>

---

## Why

Blood stock in Algeria is held by **69 wilayas**' worth of hospitals and transfusion centres that
cannot see each other's shelves. A hospital short of O− calls around; meanwhile red cells expire
elsewhere after 42 days. BloodLink DZ puts every bag in one cloud database, so the system can answer:

- **How many days of supply** does each wilaya have, per blood group? Which ones are critical?
- **Who can cover this request**, ranked by distance (same region first) and by bags about to expire?
- **What is about to be wasted**, and which bags must leave the shelf today?

It is a Master 1 *Advanced Databases* mini-project on cloud databases, so the interesting part
is **what the database itself enforces**, not the application code around it.

## ✨ What the database does on its own

PostgreSQL is used as an **object-relational** DBMS. Every rule below holds even if the API has a bug,
because the database refuses the bad write itself.

| Feature | Where | What it guarantees |
|---|---|---|
| **Enum and composite types** | [`01_types.sql`](db/01_types.sql) | `blood_group`, `component`, `urgency`; `contact_info (phone, email, address)` stored as one value |
| **Table inheritance** | [`02_schema.sql`](db/02_schema.sql) | `donor` and `staff` both `INHERITS (person)` |
| **Range types** | `blood_bag.shelf_life tstzrange` | "usable now" is just `shelf_life @> now()` |
| **Exclusion constraint** | `EXCLUDE USING gist (donor_id WITH =, donation_window WITH &&)` | a donor cannot give twice within 8 weeks, **with no trigger and no race** |
| **Functions and procedures** | [`03_functions.sql`](db/03_functions.sql) | `fn_find_suppliers` ranks who can cover a request; `sp_fulfil_request` reserves bags with `FOR UPDATE SKIP LOCKED` |
| **Row-level security** | [`04_security.sql`](db/04_security.sql) | a hospital only ever sees **its own donors**; the national coordinator sees none (medical privacy) |
| **Column privileges + `SECURITY DEFINER`** | [`08_access.sql`](db/08_access.sql) | the API role cannot even `SELECT password_hash`; login goes through `fn_login` (bcrypt via `pgcrypto`) |
| **RLS per command** | `api_key_read / _request / _decide` | staff may *request* an API key, only a manager may *approve* it |
| **Triggers** | `user_role_matches_facility`, `request_not_from_centre` | roles match facility types; a transfusion centre cannot ask for blood |
| **GiST and B-tree indexes** | [`06_indexes.sql`](db/06_indexes.sql) | measured before and after, see [benchmarks](#-benchmarks-railway-eu-west) |

<details>
<summary><b>Entity-relationship diagram</b></summary>
<br>
<img src="report/er.png" alt="Entity-relationship diagram of BloodLink DZ" width="100%">
</details>

## 🏗 Architecture

```mermaid
flowchart LR
    U["👩‍⚕️ Manager · hospital staff · centre staff<br/>(browser)"] -->|HTTPS| W["Next.js dashboard<br/>Server Components + Server Actions<br/>session in an HttpOnly cookie"]
    S["🏥 Hospital software<br/>(server to server)"] -->|"HTTPS + X-API-Key<br/>(approved keys only)"| A
    W -->|"Bearer session"| A["Fastify API<br/>RBAC per route"]
    A -->|"private network · role bloodlink_api<br/>one transaction per request:<br/>set_config('app.hospital_id', …)"| D[("PostgreSQL 18<br/>RLS · triggers · functions")]

    subgraph Railway["☁️ Railway · EU West (Amsterdam)"]
        W
        A
        D
    end
```

- The API is the **only** client of the database. It connects as `bloodlink_api`, never as a superuser
  (superusers bypass RLS).
- Each request runs in **one transaction** that first sets `app.hospital_id` and `app.role` with
  `set_config(…, true)`. The RLS policies read those settings, so the caller's identity cannot leak
  into the next request on the same pooled connection.
- Raw parameterised SQL with `pg` (`$1`, `$2`…) and calls to the SQL functions. **No ORM.**
- EU West was chosen after measuring: the round trip from Algeria was ~201 ms to the default US region
  and **~51 ms** to Amsterdam.

## 👥 Roles

Three roles, checked by the API **and** repeated by the database.

|                          | Manager (national) | Hospital staff (CHU / EPH) | Centre staff (CTS) |
|---|:---:|:---:|:---:|
| National overview, charts | ✅ | ✅ | ✅ |
| Donors, donations, bags | – | ✅ own facility (RLS) | ✅ own facility (RLS) |
| Ask for blood | – | ✅ | – (trigger) |
| Fulfil a request | ✅ from any supplier | ✅ from own stock | ✅ from own stock |
| Facilities and user accounts | ✅ | – | – |
| API keys | ✅ create, approve, revoke | request, revoke own | request, revoke own |

API keys follow a **request → approve** flow. The key is shown once; only its SHA-256 hash is stored.
A read-only key can only use `GET`. Managers also get an **API health** view: every endpoint as a tree, with who may call it, its calls, errors and p95 response time, plus a live database probe.

## 📸 Screenshots

<table>
<tr>
<td width="50%"><img src="docs/screenshots/requests.png" alt="Transfer requests board with ranked suppliers"><br><sub><b>Requests</b>: emergencies first, suppliers ranked by <code>fn_find_suppliers</code>, one-click fulfil.</sub></td>
<td width="50%"><img src="docs/screenshots/hospital.png" alt="Hospital stock report with KPI tiles and donation form"><br><sub><b>My hospital</b>: stock by group, bags to discard, donors (RLS) and the donation form.</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/trends-dark.png" alt="Trend charts in dark mode"><br><sub><b>Trends</b>, dark mode: every chart title states the finding, every chart has a table view.</sub></td>
<td><img src="docs/screenshots/show-sql.png" alt="Show SQL panel open under a card"><br><sub><b>Show SQL</b>: a near-invisible switch (bottom right) reveals the exact query behind each card, with its API time.</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/api-keys.png" alt="API keys page with approval queue"><br><sub><b>API keys</b>: approval queue for keys requested by hospitals.</sub></td>
<td><img src="docs/screenshots/login.png" alt="Login page"><br><sub><b>Login</b>: accounts are created by a manager; sessions are revocable rows, not JWTs.</sub></td>
</tr>
</table>

## 📊 Benchmarks (Railway, EU West)

40,000 bags, 10,000 donors, 500 requests (23 MB). Server-side `EXPLAIN ANALYZE` time, median of 3 runs.
Full method and raw outputs: [`db/results/`](db/results/benchmark.md).

| Query | Without indexes | With indexes | What changed |
|---|---:|---:|---|
| Q2 · stock of one hospital | 2.16 ms | **0.55 ms** | Seq Scan → Bitmap Index Scan on `bag_stock_idx` |
| Q3 · bag-picking step | 1.97 ms | **0.18 ms** | Seq Scan → Bitmap Index Scan |
| Q3 · whole fulfil procedure | 3.67 ms | **1.59 ms** | follows the picking step |
| Q5 · rank suppliers | 3.06 ms | **1.01 ms** | Seq Scan → GiST index on the shelf-life range |
| Q6 · days of supply | 3.70 ms | 3.66 ms | `request_recent_idx` not used: on 500 rows a seq scan is cheaper |

End to end, from a laptop in Algeria through the API to the database: **~110 ms**, of which ~51 ms is the network.

## 🚀 Run it locally

**Requirements:** Node.js 22+, PostgreSQL 16+ (`psql`).

```bash
git clone https://github.com/AdlanLakaf/bloodlink-dz.git && cd bloodlink-dz
cp .env.example .env          # fill it in; never commit it

# 1. Database (in this order)
for f in 01_types 02_schema 03_functions; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/$f.sql; done
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v api_password='CHANGE_ME' -f db/04_security.sql
for f in 05_seed 06_indexes 08_access; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/$f.sql; done

# 2. API (connects as bloodlink_api)
cd api && npm install && npm run dev

# 3. Dashboard (in another terminal)
cd web && npm install && API_URL=http://localhost:3001 npm run dev
```

Checks: `sh api/scripts/smoke.sh` (18 read-only checks) and `sh api/scripts/rbac_test.sh <api-url>`
(39 role checks; it **writes data**, so run it on a test database only).

## ☁️ Deployment

Both services deploy from this repo on **Railway** (EU West). A push to `main` rebuilds only what changed:

| Service | Root directory | Rebuilds when |
|---|---|---|
| `api` | `/api` | a file in `api/` changes |
| `web` | `/web` | a file in `web/` changes |

Database scripts in `db/` are run by hand with `psql`, in order: a schema change is never applied by a push.

## 🧪 Demo data

Everything is **synthetic**: 69 wilayas, 30 hospitals, 5 transfusion centres, 10,000 donors, 40,000 bags.
A local copy gets demo accounts (`manager@bloodlink.dz`, `hospital<n>@bloodlink.dz`, `centre<n>@bloodlink.dz`)
and `bl_demo_<n>` API keys so it works out of the box. Their password is in [`CLAUDE.md`](CLAUDE.md).

> [!IMPORTANT]
> These demo credentials are public. **The live deployment has rotated all of them**, and you should
> do the same in any deployment of your own. Secrets live only in `.env`, which is never committed.

## 📁 Project structure

```
bloodlink-dz/
├── db/            SQL scripts 01–08, benchmark queries (07), backup.sh, measured results
├── api/           Fastify + TypeScript API · src/sql.ts holds every query as a constant
│   └── scripts/   smoke.sh, rbac_test.sh
├── web/           Next.js dashboard · charts, role-based pages, "Show SQL" switch
├── report/        project report (HTML source + PDF)
└── docs/          screenshots
```

## 👨‍🎓 Team

Master 1 *Advanced Databases*, **Université Badji Mokhtar – Annaba**, 2026.
Supervised by **Dr. Klai**.

| | |
|---|---|
| Lakaf Adlane | Lakroun Mohamed Raid |
| Djaoued Mehdi | Younes Mohamed Cherif |

<div align="center"><sub>Built for a course, with synthetic data. Not a medical device: do not use it for real transfusion decisions.</sub></div>
