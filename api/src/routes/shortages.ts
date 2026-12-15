import type { FastifyInstance } from 'fastify';
import { withCaller } from '../db.js';
import { Q6_SHORTAGES } from '../sql.js';

// Q6 · GET /shortages — days of supply per wilaya and blood group, shortest first.
export default async function shortages(app: FastifyInstance) {
  app.get('/shortages', async (req) => withCaller(req.caller, async (db) => (await db.query(Q6_SHORTAGES)).rows));
}
