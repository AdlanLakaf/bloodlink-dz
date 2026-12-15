import type { FastifyInstance } from 'fastify';
import { withCaller } from '../db.js';
import { notFound } from '../errors.js';
import { requireFacility } from '../rbac.js';
import { BAG_SET_STATUS, BAGS_LIST } from '../sql.js';

// Bags of the caller's facility. Created by POST /donations (Q1), read here,
// updated when they leave the stock. Never deleted: a bag is a traceability
// record (who gave it, where it went).
export default async function bags(app: FastifyInstance) {
  app.get<{ Querystring: { status?: 'available' | 'reserved' | 'used' | 'expired'; limit: number } }>(
    '/bags',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            status: { type: 'string', enum: ['available', 'reserved', 'used', 'expired'] },
            limit: { type: 'integer', minimum: 1, maximum: 500, default: 100 },
          },
        },
      },
    },
    async (req) => {
      const facility = requireFacility(req.caller);
      const rows = await withCaller(req.caller, async (db) =>
        (await db.query(BAGS_LIST, [facility, req.query.status ?? null, req.query.limit])).rows,
      );
      return { total: rows[0]?.total ?? 0, bags: rows.map(({ total: _t, ...b }) => b) };
    },
  );

  app.patch<{ Params: { id: number }; Body: { status: 'used' | 'expired' } }>(
    '/bags/:id',
    {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
        body: {
          type: 'object',
          required: ['status'],
          additionalProperties: false,
          properties: { status: { type: 'string', enum: ['used', 'expired'] } },
        },
      },
    },
    async (req) => {
      const facility = requireFacility(req.caller);
      return withCaller(req.caller, async (db) => {
        const row = (await db.query(BAG_SET_STATUS, [req.params.id, facility, req.body.status])).rows[0];
        if (!row) throw notFound(`Bag ${req.params.id} in stock here`);
        return row;
      });
    },
  );
}
