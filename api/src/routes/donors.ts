import type { FastifyInstance } from 'fastify';
import { withCaller } from '../db.js';
import { notFound } from '../errors.js';
import { requireFacility } from '../rbac.js';
import { DONOR_BY_ID, DONOR_CREATE, DONOR_UPDATE, DONORS_LIST, Q4_BAGS_OF_DONOR, Q4_ERASE_DONOR } from '../sql.js';

const idParam = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } as const;
const donorBody = {
  type: 'object',
  required: ['full_name', 'blood_type', 'sex', 'birth_date'],
  additionalProperties: false,
  properties: {
    full_name: { type: 'string', minLength: 2, maxLength: 200 },
    phone: { type: ['string', 'null'], maxLength: 40 },
    blood_type: { type: 'string', enum: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] },
    sex: { type: 'string', enum: ['M', 'F'] },
    birth_date: { type: 'string', format: 'date' },
  },
} as const;
type DonorBody = { full_name: string; phone?: string | null; blood_type: string; sex: 'M' | 'F'; birth_date: string };

// Q4 · DELETE /donors/:id — erase a donor (right to erasure, Law 18-07).
// No ownership check in code on purpose: row-level security does it. If the
// donor belongs to another hospital (or the caller is the coordinator), the
// row is invisible, the DELETE hits 0 rows and we answer 404.
export default async function donors(app: FastifyInstance) {
  // Support read · GET /donors — the caller's own donors (RLS), for the
  // donation form and the row-level security demo.
  app.get<{ Querystring: { limit: number } }>(
    '/donors',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { limit: { type: 'integer', minimum: 1, maximum: 500, default: 100 } },
        },
      },
    },
    async (req) => {
      const rows = await withCaller(req.caller, async (db) => (await db.query(DONORS_LIST, [req.query.limit])).rows);
      const total = rows[0]?.total ?? 0;
      return { total, donors: rows.map(({ total: _t, ...d }) => d) };
    },
  );

  app.get<{ Params: { id: number } }>('/donors/:id', { schema: { params: idParam } }, async (req) =>
    withCaller(req.caller, async (db) => {
      const row = (await db.query(DONOR_BY_ID, [req.params.id])).rows[0];
      if (!row) throw notFound(`Donor ${req.params.id}`);
      return row;
    }),
  );

  // Register a donor in the caller's own facility (RLS checks it again).
  app.post<{ Body: DonorBody }>('/donors', { schema: { body: donorBody } }, async (req, reply) => {
    requireFacility(req.caller);
    const b = req.body;
    const row = await withCaller(req.caller, async (db) =>
      (await db.query(DONOR_CREATE, [b.full_name.trim(), b.phone || null, b.blood_type, b.sex, b.birth_date])).rows[0],
    );
    return reply.code(201).send(row);
  });

  app.put<{ Params: { id: number }; Body: DonorBody }>('/donors/:id', { schema: { params: idParam, body: donorBody } }, async (req) => {
    requireFacility(req.caller);
    const b = req.body;
    return withCaller(req.caller, async (db) => {
      const row = (await db.query(DONOR_UPDATE, [req.params.id, b.full_name.trim(), b.phone || null, b.blood_type, b.sex, b.birth_date])).rows[0];
      if (!row) throw notFound(`Donor ${req.params.id}`);
      return row;
    });
  });

  app.delete<{ Params: { id: number } }>(
    '/donors/:id',
    {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      },
    },
    async (req) =>
      withCaller(req.caller, async (db) => {
        const { bags } = (await db.query(Q4_BAGS_OF_DONOR, [req.params.id])).rows[0];
        const erased = (await db.query(Q4_ERASE_DONOR, [req.params.id])).rows[0];
        if (!erased) throw notFound(`Donor ${req.params.id}`);
        return { donor_id: erased.id, erased: true, bags_kept: bags };
      }),
  );
}
