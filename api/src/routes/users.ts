import type { FastifyInstance } from 'fastify';
import { withCaller } from '../db.js';
import { notFound } from '../errors.js';
import { badRequest, requireRole, requireUser } from '../rbac.js';
import { USER_BY_ID, USER_CREATE, USER_DELETE, USER_END_SESSIONS, USER_SET_PASSWORD, USER_UPDATE, USERS_LIST } from '../sql.js';

const idParam = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } as const;
const userFields = {
  email: { type: 'string', minLength: 3, maxLength: 200 },
  full_name: { type: 'string', minLength: 1, maxLength: 200 },
  role: { type: 'string', enum: ['manager', 'hospital', 'centre'] },
  facility_id: { type: ['integer', 'null'], minimum: 1 },
  active: { type: 'boolean' },
  // 10+ characters: bcrypt makes guessing slow, length makes it hopeless.
  password: { type: 'string', minLength: 10, maxLength: 200 },
} as const;

type UserBody = {
  email: string; full_name: string; role: 'manager' | 'hospital' | 'centre';
  facility_id: number | null; active?: boolean; password?: string;
};

// Accounts: managers only. No self sign-up; a manager creates each account.
export default async function users(app: FastifyInstance) {
  app.get('/users', async (req) => {
    requireRole(req.caller, 'manager');
    return withCaller(req.caller, async (db) => (await db.query(USERS_LIST)).rows);
  });

  app.post<{ Body: UserBody }>(
    '/users',
    {
      schema: {
        body: { type: 'object', additionalProperties: false, required: ['email', 'full_name', 'role', 'password'], properties: userFields },
      },
    },
    async (req, reply) => {
      requireRole(req.caller, 'manager');
      const b = req.body;
      const facility = b.role === 'manager' ? null : b.facility_id;
      if (b.role !== 'manager' && !facility) throw badRequest('Hospital and centre accounts need a facility');
      const user = await withCaller(req.caller, async (db) =>
        (await db.query(USER_CREATE, [b.email.trim(), b.full_name.trim(), b.password, b.role, facility])).rows[0],
      );
      return reply.code(201).send(user);
    },
  );

  // Partial update: fields not sent keep their value.
  app.patch<{ Params: { id: number }; Body: Partial<UserBody> }>(
    '/users/:id',
    { schema: { params: idParam, body: { type: 'object', additionalProperties: false, properties: userFields } } },
    async (req) => {
      requireRole(req.caller, 'manager');
      const me = requireUser(req.caller);
      return withCaller(req.caller, async (db) => {
        const cur = (await db.query(USER_BY_ID, [req.params.id])).rows[0];
        if (!cur) throw notFound(`User ${req.params.id}`);
        const n = { ...cur, ...req.body };
        if (n.role === 'manager') n.facility_id = null;
        if (n.role !== 'manager' && !n.facility_id) throw badRequest('Hospital and centre accounts need a facility');
        if (req.params.id === me && (!n.active || n.role !== 'manager')) {
          throw badRequest('You cannot deactivate or demote your own account');
        }
        const user = (await db.query(USER_UPDATE, [req.params.id, n.email.trim(), n.full_name.trim(), n.role, n.facility_id, n.active])).rows[0];
        if (req.body.password) await db.query(USER_SET_PASSWORD, [req.params.id, req.body.password]);
        // Deactivated, or a password reset: existing sessions end now.
        if (!n.active || req.body.password) await db.query(USER_END_SESSIONS, [req.params.id]);
        return user;
      });
    },
  );

  app.delete<{ Params: { id: number } }>('/users/:id', { schema: { params: idParam } }, async (req) => {
    requireRole(req.caller, 'manager');
    if (req.params.id === requireUser(req.caller)) throw badRequest('You cannot delete your own account');
    return withCaller(req.caller, async (db) => {
      const row = (await db.query(USER_DELETE, [req.params.id])).rows[0];
      if (!row) throw notFound(`User ${req.params.id}`);
      return { id: row.id, deleted: true };
    });
  });
}
