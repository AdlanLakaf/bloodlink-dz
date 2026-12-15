import type { FastifyInstance } from 'fastify';
import { pool } from '../db.js';
import { snapshot, startedAt } from '../monitor.js';
import { requireRole } from '../rbac.js';
import { SYSTEM_DB } from '../sql.js';

// Who may call each endpoint and what it does, for the dashboard's endpoint
// tree. Mirrors the checks in each route (requireRole / requireFacility) and
// the RLS policies; M = manager, H = hospital staff, C = centre staff.
const DOC: Record<string, [access: string, purpose: string]> = {
  'POST /auth/login': ['public', 'log in, returns a session token'],
  'POST /auth/logout': ['any', 'end the session'],
  'GET /auth/me': ['any', 'who is calling'],
  'GET /analytics': ['any', 'chart series; ?mine=true for own facility (H, C)'],
  'GET /api-keys': ['user', 'keys visible to the caller (RLS)'],
  'POST /api-keys': ['user', 'manager: active key; staff: pending request'],
  'POST /api-keys/:id/approve': ['M', 'approve a pending key'],
  'POST /api-keys/:id/reject': ['M', 'reject a pending key'],
  'POST /api-keys/:id/revoke': ['M, own', 'revoke a key'],
  'GET /bags': ['H, C', 'own bags by status'],
  'PATCH /bags/:id': ['H, C', 'mark a bag used or expired'],
  'POST /donations': ['H, C', 'Q1 · record a donation (exclusion constraint)'],
  'GET /donors': ['H, C', 'own donors (RLS)'],
  'POST /donors': ['H, C', 'register a donor'],
  'GET /donors/:id': ['H, C', 'one donor (RLS)'],
  'PUT /donors/:id': ['H, C', 'edit a donor'],
  'DELETE /donors/:id': ['H, C', 'Q4 · erase a donor, 404 when RLS hides it'],
  'GET /hospitals': ['any', 'facilities: CHU, EPH, CTS'],
  'POST /hospitals': ['M', 'add a facility'],
  'PUT /hospitals/:id': ['M', 'edit a facility'],
  'DELETE /hospitals/:id': ['M', 'delete an empty facility'],
  'GET /wilayas': ['any', 'the 69 wilayas'],
  'GET /requests': ['any', 'transfer requests by status; ?mine=true'],
  'POST /requests': ['H', 'ask for blood'],
  'GET /requests/fillable': ['H, C', 'open requests the caller can cover'],
  'GET /requests/:id/suppliers': ['any', 'Q5 · ranked suppliers (fn_find_suppliers)'],
  'POST /requests/:id/fulfil': ['M, H, C', 'Q3 · CALL sp_fulfil_request'],
  'POST /requests/:id/cancel': ['M, H own', 'cancel a request'],
  'GET /shortages': ['any', 'Q6 · days of supply per wilaya and group'],
  'GET /stock': ['any', 'Q2 · stock by group; ?national=true'],
  'GET /system/health': ['M', 'this view: uptime, database probe, endpoints'],
  'GET /users': ['M', 'accounts'],
  'POST /users': ['M', 'create an account'],
  'PATCH /users/:id': ['M', 'edit, deactivate or reset a password'],
  'DELETE /users/:id': ['M', 'delete an account'],
};

// GET /system/health — managers only: API uptime, a live database probe and
// the per-endpoint stats from monitor.ts (the dashboard's endpoint tree).
export default async function system(app: FastifyInstance) {
  app.get('/system/health', async (req) => {
    requireRole(req.caller, 'manager');
    // The probe runs on the pool directly: no caller settings are needed for
    // version, size and connection counts, and it measures the raw round trip.
    const t0 = performance.now();
    let db: Record<string, unknown>;
    try {
      const { rows } = await pool.query(SYSTEM_DB);
      db = { ok: true, latency_ms: Math.round((performance.now() - t0) * 10) / 10, ...rows[0] };
    } catch (e) {
      db = { ok: false, latency_ms: null, error: (e as Error).message };
    }
    return {
      started_at: startedAt.toISOString(),
      uptime_s: Math.round(process.uptime()),
      node: process.version,
      memory_mb: Math.round(process.memoryUsage().rss / 1048576),
      db: { ...db, pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount } },
      routes: snapshot().map((r) => {
        const [access, purpose] = DOC[`${r.method} ${r.url}`] ?? ['?', ''];
        return { ...r, access, purpose };
      }),
    };
  });
}
