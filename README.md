# BloodLink DZ

Shared blood-stock platform for Algerian hospitals and blood transfusion centres.
Master 1 "Advanced Databases" mini-project (cloud databases), Université Badji Mokhtar – Annaba.

PostgreSQL 16+ used as an **object-relational** DBMS: table inheritance, composite and range types,
an exclusion constraint (one donation per 8 weeks), SQL functions and procedures, row-level security,
column privileges and role-based access.

| Folder | What it is |
|---|---|
| `db/` | SQL scripts `01`–`08` (run in order, see `CLAUDE.md`), benchmark queries, backup script, measured results |
| `api/` | Fastify + TypeScript API, the only client of the database (role `bloodlink_api`, never a superuser) |
| `web/` | Next.js dashboard: national, hospital and transfusion-centre views, charts, "Show SQL" switch |
| `report/` | Project report (HTML source and PDF) |

## Run locally
1. Copy `.env.example` to `.env` and fill it in (never commit it).
2. Run the `db/` scripts in the order given in `CLAUDE.md`.
3. `cd api && npm install && npm run dev`, then `cd web && npm install && npm run dev`.

## Demo credentials
The seed creates demo accounts (password in `CLAUDE.md`) and `bl_demo_n` API keys so a local copy works
out of the box. **They are public: the live deployment has rotated all of them.** Rotate them in any
deployment of your own.

All data is synthetic.
