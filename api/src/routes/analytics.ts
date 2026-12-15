import type { FastifyInstance } from 'fastify';
import { withCaller } from '../db.js';
import { requireFacility } from '../rbac.js';
import { A_COLLECTED_WEEKLY, A_EXPIRING_DAILY, A_FACILITIES, A_REGIONS, A_REQUESTS_DAILY } from '../sql.js';

// GET /analytics — the series behind the dashboard charts, in one call and
// one transaction (one consistent snapshot for every chart on a page).
// Default: the whole country (any role: stock is shared data).
// ?mine=true: the caller's own facility (hospital or centre).
export default async function analytics(app: FastifyInstance) {
  app.get<{ Querystring: { mine: boolean } }>(
    '/analytics',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { mine: { type: 'boolean', default: false } },
        },
      },
    },
    async (req) => {
      const facility = req.query.mine ? requireFacility(req.caller) : null;
      return withCaller(req.caller, async (db) => {
        const q = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
        return {
          facility_id: facility,
          requests_daily: await q(A_REQUESTS_DAILY, [facility]),
          expiring_daily: await q(A_EXPIRING_DAILY, [facility]),
          collected_weekly: await q(A_COLLECTED_WEEKLY, [facility]),
          regions: facility === null ? await q(A_REGIONS) : [],
          facilities: facility === null ? await q(A_FACILITIES) : [],
        };
      });
    },
  );
}
