import type { FastifyInstance } from 'fastify';
import { newSecret, sha256hex } from '../auth.js';
import { withCaller } from '../db.js';
import { HttpError, notFound } from '../errors.js';
import { requireRole, requireUser } from '../rbac.js';
import { KEY_CREATE, KEY_DECIDE, KEYS_LIST } from '../sql.js';

const idParam = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } as const;

// API keys for hospital software and server-to-server use.
//   staff:   request a key for their facility (pending), list and revoke their own
//   manager: see all, approve or reject requests, create keys directly, revoke any
// The key is returned ONCE at creation; only its SHA-256 is stored.
// Row-level security on api_key enforces the same rules in the database.
export default async function keys(app: FastifyInstance) {
  app.get('/api-keys', async (req) => {
    requireUser(req.caller);
    return withCaller(req.caller, async (db) => (await db.query(KEYS_LIST)).rows);
  });

  app.post<{ Body: { name: string; scope: 'read' | 'write'; facility_id?: number | null } }>(
    '/api-keys',
    {
      schema: {
        body: {
          type: 'object',
          required: ['name', 'scope'],
          additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 100 },
            scope: { type: 'string', enum: ['read', 'write'] },
            facility_id: { type: ['integer', 'null'], minimum: 1 }, // manager only; null = national key
          },
        },
      },
    },
    async (req, reply) => {
      const userId = requireUser(req.caller);
      const isManager = req.caller.role === 'manager';
      const facility = isManager ? (req.body.facility_id ?? null) : req.caller.hospitalId;
      const status = isManager ? 'active' : 'pending';
      const key = newSecret('bl_live_');
      const row = await withCaller(req.caller, async (db) =>
        (await db.query(KEY_CREATE, [req.body.name.trim(), sha256hex(key), key.slice(0, 14), facility, req.body.scope, status, userId])).rows[0],
      );
      return reply.code(201).send({ ...row, key });
    },
  );

  // Manager decisions on a pending request.
  for (const [action, status] of [['approve', 'active'], ['reject', 'rejected']] as const) {
    app.post<{ Params: { id: number } }>(`/api-keys/:id/${action}`, { schema: { params: idParam } }, async (req) => {
      requireRole(req.caller, 'manager');
      const userId = requireUser(req.caller);
      return withCaller(req.caller, async (db) => {
        const row = (await db.query(KEY_DECIDE, [req.params.id, status, ['pending'], userId])).rows[0];
        if (!row) throw new HttpError(409, 'conflict', `Key ${req.params.id} is not pending`);
        return row;
      });
    });
  }

  // Revoke: a manager any key, staff their own (RLS hides other facilities' keys -> 404).
  app.post<{ Params: { id: number } }>('/api-keys/:id/revoke', { schema: { params: idParam } }, async (req) => {
    const userId = requireUser(req.caller);
    return withCaller(req.caller, async (db) => {
      const row = (await db.query(KEY_DECIDE, [req.params.id, 'revoked', ['active', 'pending'], userId])).rows[0];
      if (!row) throw notFound(`Active or pending key ${req.params.id}`);
      return row;
    });
  });
}
