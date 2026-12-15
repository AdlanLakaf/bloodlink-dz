import type { FastifyInstance } from 'fastify';
import { newSecret, sha256hex } from '../auth.js';
import { pool } from '../db.js';
import { HttpError } from '../errors.js';
import { LOGIN, SESSION_CREATE, SESSION_DELETE, SESSION_PURGE } from '../sql.js';

// Login / logout / who am I. Sessions, not JWT: a session row can be deleted
// (logout, deactivated user) and stops working at once; a JWT cannot.
export default async function auth(app: FastifyInstance) {
  app.post<{ Body: { email: string; password: string } }>(
    '/auth/login',
    {
      config: { public: true },
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          additionalProperties: false,
          properties: {
            email: { type: 'string', minLength: 3, maxLength: 200 },
            password: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
      },
    },
    async (req, reply) => {
      const user = (await pool.query(LOGIN, [req.body.email.trim(), req.body.password])).rows[0];
      // One message for "no such user" and "wrong password": no account probing.
      if (!user) throw new HttpError(401, 'invalid_login', 'E-mail or password is incorrect');
      const token = newSecret('bl_sess_');
      await pool.query(SESSION_PURGE, [user.id]);
      const { expires_at } = (await pool.query(SESSION_CREATE, [sha256hex(token), user.id])).rows[0];
      return reply.code(201).send({ token, expires_at, user });
    },
  );

  app.post('/auth/logout', async (req, reply) => {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) await pool.query(SESSION_DELETE, [sha256hex(auth.slice(7))]);
    return reply.code(204).send();
  });

  app.get('/auth/me', async (req) => {
    const c = req.caller;
    return { id: c.userId, name: c.name, role: c.role, facility_id: c.hospitalId, via: c.via, scope: c.scope };
  });
}
