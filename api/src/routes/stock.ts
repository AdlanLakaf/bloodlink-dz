import type { FastifyInstance } from 'fastify';
import { withCaller } from '../db.js';
import { Q2_STOCK } from '../sql.js';

// Q2 · GET /stock?hospital_id=n — usable stock by blood group.
// Stock is not personal data and sharing it is the point of BloodLink, so any
// caller may read any hospital's stock. Without hospital_id: a hospital gets
// its own stock, a manager gets the national total; national=true asks for
// the national total whoever calls.
export default async function stock(app: FastifyInstance) {
  app.get<{ Querystring: { hospital_id?: number; national?: boolean } }>(
    '/stock',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { hospital_id: { type: 'integer', minimum: 1 }, national: { type: 'boolean' } },
        },
      },
    },
    async (req) => {
      const hospitalId = req.query.national ? null : (req.query.hospital_id ?? req.caller.hospitalId); // null = national
      const rows = await withCaller(req.caller, async (db) => (await db.query(Q2_STOCK, [hospitalId])).rows);
      return { hospital_id: hospitalId, groups: rows };
    },
  );
}
