import type { FastifyInstance } from 'fastify';
import { withCaller } from '../db.js';
import { notFound } from '../errors.js';
import { requireRole } from '../rbac.js';
import { FACILITY_CREATE, FACILITY_DELETE, FACILITY_UPDATE, HOSPITALS_LIST, WILAYAS_LIST } from '../sql.js';

const idParam = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } as const;
const body = {
  type: 'object',
  required: ['name', 'type', 'wilaya_code'],
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 2, maxLength: 200 },
    type: { type: 'string', enum: ['CHU', 'EPH', 'CTS'] },
    phone: { type: ['string', 'null'], maxLength: 40 },
    address: { type: ['string', 'null'], maxLength: 300 },
    wilaya_code: { type: 'integer', minimum: 1, maximum: 69 },
  },
} as const;
type Body = { name: string; type: 'CHU' | 'EPH' | 'CTS'; phone?: string | null; address?: string | null; wilaya_code: number };

// Facilities (hospitals and transfusion centres).
// Anyone authenticated may read the list (public reference data);
// only a manager creates, edits or deletes.
export default async function hospitals(app: FastifyInstance) {
  app.get('/hospitals', async (req) => withCaller(req.caller, async (db) => (await db.query(HOSPITALS_LIST)).rows));
  app.get('/wilayas', async (req) => withCaller(req.caller, async (db) => (await db.query(WILAYAS_LIST)).rows));

  app.post<{ Body: Body }>('/hospitals', { schema: { body } }, async (req, reply) => {
    requireRole(req.caller, 'manager');
    const b = req.body;
    const row = await withCaller(req.caller, async (db) =>
      (await db.query(FACILITY_CREATE, [b.name.trim(), b.type, b.phone || null, b.address || null, b.wilaya_code])).rows[0],
    );
    return reply.code(201).send(row);
  });

  app.put<{ Params: { id: number }; Body: Body }>('/hospitals/:id', { schema: { params: idParam, body } }, async (req) => {
    requireRole(req.caller, 'manager');
    const b = req.body;
    return withCaller(req.caller, async (db) => {
      const row = (await db.query(FACILITY_UPDATE, [req.params.id, b.name.trim(), b.type, b.phone || null, b.address || null, b.wilaya_code])).rows[0];
      if (!row) throw notFound(`Facility ${req.params.id}`);
      return row;
    });
  });

  // Refused (409, foreign key) while the facility still has donors, bags,
  // requests or staff: history is never deleted by accident.
  app.delete<{ Params: { id: number } }>('/hospitals/:id', { schema: { params: idParam } }, async (req) => {
    requireRole(req.caller, 'manager');
    return withCaller(req.caller, async (db) => {
      const row = (await db.query(FACILITY_DELETE, [req.params.id])).rows[0];
      if (!row) throw notFound(`Facility ${req.params.id}`);
      return { id: row.id, deleted: true };
    });
  });
}
