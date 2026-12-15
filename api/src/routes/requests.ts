import type { FastifyInstance } from 'fastify';
import { withCaller } from '../db.js';
import { forbidden, notFound } from '../errors.js';
import { badRequest, requireFacility, requireRole } from '../rbac.js';
import {
  Q3_FULFIL, Q3_RESERVED_BAGS, Q5_SUPPLIERS, REQUEST_BY_ID, REQUEST_CANCEL, REQUEST_CREATE, REQUESTS_FILLABLE, REQUESTS_LIST,
} from '../sql.js';

const idParam = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1 } },
} as const;

export default async function requests(app: FastifyInstance) {
  // Support read · GET /requests?status=open&mine=true — the requests board.
  // mine=true: only the caller's facility's own requests.
  app.get<{ Querystring: { status: 'open' | 'fulfilled' | 'cancelled'; mine: boolean } }>(
    '/requests',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            status: { type: 'string', enum: ['open', 'fulfilled', 'cancelled'], default: 'open' },
            mine: { type: 'boolean', default: false },
          },
        },
      },
    },
    async (req) => {
      const facility = req.query.mine ? requireFacility(req.caller) : null;
      return withCaller(req.caller, async (db) => (await db.query(REQUESTS_LIST, [req.query.status, facility])).rows);
    },
  );

  // Open requests the caller's own stock can cover (hospital or centre).
  app.get('/requests/fillable', async (req) => {
    const facility = requireFacility(req.caller);
    return withCaller(req.caller, async (db) => (await db.query(REQUESTS_FILLABLE, [facility])).rows);
  });

  // A hospital asks for blood. Centres cannot (role check here, trigger in the database).
  app.post<{ Body: { blood_type: string; quantity: number; urgency?: string; details?: object } }>(
    '/requests',
    {
      schema: {
        body: {
          type: 'object',
          required: ['blood_type', 'quantity'],
          additionalProperties: false,
          properties: {
            blood_type: { type: 'string', enum: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] },
            quantity: { type: 'integer', minimum: 1, maximum: 50 },
            urgency: { type: 'string', enum: ['normal', 'urgent', 'emergency'], default: 'normal' },
            details: { type: 'object' }, // free JSON from hospital software, stored as jsonb
          },
        },
      },
    },
    async (req, reply) => {
      requireRole(req.caller, 'hospital');
      const facility = requireFacility(req.caller);
      const b = req.body;
      const row = await withCaller(req.caller, async (db) =>
        (await db.query(REQUEST_CREATE, [facility, b.blood_type, b.quantity, b.urgency ?? 'normal', JSON.stringify(b.details ?? {})])).rows[0],
      );
      return reply.code(201).send(row);
    },
  );

  // Cancel an open request: the hospital that made it, or a manager.
  app.post<{ Params: { id: number } }>('/requests/:id/cancel', { schema: { params: idParam } }, async (req) => {
    requireRole(req.caller, 'hospital', 'manager');
    return withCaller(req.caller, async (db) => {
      const row = (await db.query(REQUEST_CANCEL, [req.params.id, req.caller.hospitalId])).rows[0];
      if (!row) throw notFound(`Open request ${req.params.id} of yours`);
      return row;
    });
  });

  // Q5 · GET /requests/:id/suppliers — ranked facilities able to supply it.
  app.get<{ Params: { id: number } }>('/requests/:id/suppliers', { schema: { params: idParam } }, async (req) =>
    withCaller(req.caller, async (db) => {
      const request = (await db.query(REQUEST_BY_ID, [req.params.id])).rows[0];
      if (!request) throw notFound(`Request ${req.params.id}`);
      const suppliers = (await db.query(Q5_SUPPLIERS, [req.params.id])).rows;
      return { request, suppliers };
    }),
  );

  // Q3 · POST /requests/:id/fulfil — reserve the bags and close the request.
  app.post<{ Params: { id: number }; Body: { supplier_id?: number } }>(
    '/requests/:id/fulfil',
    {
      schema: {
        params: idParam,
        body: {
          type: 'object',
          additionalProperties: false,
          properties: { supplier_id: { type: 'integer', minimum: 1 } },
        },
      },
    },
    async (req) => {
      const own = req.caller.hospitalId;
      const supplierId = req.body?.supplier_id ?? own;
      if (supplierId === null || supplierId === undefined) {
        throw badRequest('supplier_id is required for a manager');
      }
      // Staff may only give away their own bags; a manager may arrange any transfer.
      if (req.caller.role !== 'manager' && supplierId !== own) {
        throw forbidden('A hospital or centre can only fulfil a request from its own stock');
      }
      return withCaller(req.caller, async (db) => {
        const request = (await db.query(REQUEST_BY_ID, [req.params.id])).rows[0];
        if (!request) throw notFound(`Request ${req.params.id}`);
        await db.query(Q3_FULFIL, [req.params.id, supplierId]); // raises -> 409 if not open / not enough bags
        const bags = (await db.query(Q3_RESERVED_BAGS, [req.params.id])).rows;
        return { request_id: request.id, supplier_id: supplierId, status: 'fulfilled', bags };
      });
    },
  );
}
