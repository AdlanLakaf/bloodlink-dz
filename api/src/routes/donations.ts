import type { FastifyInstance } from 'fastify';
import { withCaller } from '../db.js';
import { notFound } from '../errors.js';
import { requireFacility } from '../rbac.js';
import { Q1_RECORD_DONATION } from '../sql.js';

// Q1 · POST /donations — record a donation (one bag).
export default async function donations(app: FastifyInstance) {
  app.post<{ Body: { donor_id: number; component?: 'red_cells' | 'plasma' | 'platelets' } }>(
    '/donations',
    {
      schema: {
        body: {
          type: 'object',
          required: ['donor_id'],
          additionalProperties: false,
          properties: {
            donor_id: { type: 'integer', minimum: 1 },
            component: { type: 'string', enum: ['red_cells', 'plasma', 'platelets'], default: 'red_cells' },
          },
        },
      },
    },
    async (req, reply) => {
      // Donations are recorded by the facility that collects them (hospital or
      // centre); a manager sees no donors (RLS), so it could not find one anyway.
      requireFacility(req.caller);

      const { donor_id, component = 'red_cells' } = req.body;
      const bag = await withCaller(req.caller, async (db) => {
        const { rows } = await db.query(Q1_RECORD_DONATION, [donor_id, component]);
        return rows[0];
      });
      // 0 rows: the donor does not exist or belongs to another hospital (RLS).
      if (!bag) throw notFound(`Donor ${donor_id}`);
      return reply.code(201).send(bag);
    },
  );
}
