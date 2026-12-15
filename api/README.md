# BloodLink DZ API

Fastify + TypeScript + `pg`. The only service that connects to the database, as role
`bloodlink_api` (never `postgres`: superusers bypass row-level security; the server refuses to start
as one).

Live: `https://api-production-fe096dff.up.railway.app` (Railway project `bloodlink-dz`, EU West).

## Auth
Every call needs `X-API-Key`. Hospital *n* demo key: `bl_demo_n` (only its SHA-256 is stored).
The coordinator key is the `COORDINATOR_API_KEY` env var. Each request runs in one transaction that
starts with `set_config('app.hospital_id', <caller>, true)`, so RLS on `donor` applies to every call.

## Endpoints
| # | Method and path | Body / query | Result |
|---|---|---|---|
| Q1 | `POST /donations` | `{ "donor_id": 32, "component": "red_cells" }` | 201 bag · 403 coordinator · 404 donor not yours (RLS) · 409 within 8 weeks |
| Q2 | `GET /stock` | `?hospital_id=3` (default: caller's hospital; coordinator: national) | stock by blood group |
| Q3 | `POST /requests/:id/fulfil` | `{ "supplier_id": 12 }` (hospital key: defaults to itself, must be itself) | reserved bags · 404 · 409 not open / not enough bags |
| Q4 | `DELETE /donors/:id` | — | `{ erased, bags_kept }` · 404 if RLS hides the donor |
| Q5 | `GET /requests/:id/suppliers` | — | the request + ranked suppliers · 404 |
| Q6 | `GET /shortages` | — | days of supply per wilaya and group, shortest first |
| support | `GET /requests` | `?status=open` | requests board for the dashboard |
| support | `GET /hospitals` | — | hospital picker for the dashboard |
| support | `GET /donors` | `?limit=100` | the caller's own donors only (RLS); coordinator gets none; no phone numbers |

### Accounts, roles and data management (db/08_access.sql)

Auth: `Authorization: Bearer <session token>` (from login) or `X-API-Key` (an approved key). Roles: **M** manager, **H** hospital staff, **C** transfusion-centre staff.

| Method and path | Who | Notes |
|---|---|---|
| `POST /auth/login` | public | `{email, password}` → `{token, expires_at, user}`; 401 on bad login (one message) |
| `POST /auth/logout`, `GET /auth/me` | any | logout deletes the session row |
| `GET/POST /users`, `PATCH/DELETE /users/:id` | M | trigger refuses a role that does not match the facility type (409) |
| `GET /hospitals`, `GET /wilayas` | any | facilities include transfusion centres (type `CTS`) |
| `POST /hospitals`, `PUT/DELETE /hospitals/:id` | M | delete refused (409) while donors, bags, requests or staff remain |
| `GET /donors/:id`, `POST /donors`, `PUT /donors/:id` | H, C | own facility only (RLS) |
| `GET /bags`, `PATCH /bags/:id` | H, C | `{status: used | expired}`; bags are never deleted |
| `POST /requests`, `POST /requests/:id/cancel` | H (cancel: H own, M any) | centres cannot request (role check + trigger) |
| `GET /requests/fillable` | H, C | open requests the caller's stock covers |
| `GET /requests?mine=true` | H | the caller's own requests |
| `GET /stock?national=true` | any | national total for any caller |
| `GET/POST /api-keys` | logged-in user | staff: pending request for own facility; manager: active key, any facility or national |
| `POST /api-keys/:id/approve`, `/reject` | M | RLS policy `api_key_decide`: staff can never approve |
| `POST /api-keys/:id/revoke` | M, or staff for own keys | |
| `GET /system/health` | M | uptime, a live database probe, and every endpoint with calls, errors and p50/p95 since the API started (in memory: route patterns only, no ids or bodies) |

A `read` key may only use GET routes (403 otherwise). Keys cannot manage keys or accounts.

The support reads are not benchmarked queries: the dashboard's pages need these lists, and no
Q1–Q6 endpoint returns them. `GET /donors` also makes row-level security visible in the demo.

Errors: `{ "error": "...", "message": "..." }`. SQLSTATE mapping is in `src/errors.ts`.

## Run
```bash
npm install
# .env: DATABASE_URL (as bloodlink_api), DATABASE_SSL=true when going through the public proxy,
#       COORDINATOR_API_KEY, PORT
npm run dev                      # local, reloads on change
npm run build && npm start       # what Railway runs
API_URL=... COORDINATOR_API_KEY=... npm run test:smoke   # 18 read-only checks
```
Deploy: `railway up api --path-as-root --service api` from the repo root.
