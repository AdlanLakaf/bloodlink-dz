import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { pool, type Caller, type Role } from './db.js';
import { HttpError } from './errors.js';
import { KEY_AUTH, SESSION_USER } from './sql.js';

export const sha256hex = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest();

/** Random secret with a readable prefix (bl_sess_, bl_live_). 32 bytes = 256 bits. */
export const newSecret = (prefix: string) => prefix + randomBytes(32).toString('base64url');

// The system key lives only in an env var (break-glass / smoke tests); it acts
// as a manager. Compared as hashes in constant time.
const systemHash = process.env.COORDINATOR_API_KEY ? sha256(process.env.COORDINATOR_API_KEY) : null;

const unauthorized = (m: string) => new HttpError(401, 'unauthorized', m);

/**
 * Three ways in, one Caller out:
 *   Authorization: Bearer bl_sess_…  a logged-in user (the dashboard)
 *   X-API-Key: bl_live_… / bl_demo_n an approved API key (hospital software)
 *   X-API-Key: <env system key>      the national system key
 * Only hashes are compared; the database never holds a usable secret.
 */
export async function authenticate(headers: Record<string, unknown>): Promise<Caller> {
  const auth = headers['authorization'];
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const { rows } = await pool.query(SESSION_USER, [sha256hex(auth.slice(7))]);
    const u = rows[0];
    if (!u) throw unauthorized('Session expired or unknown: log in again');
    return { role: u.role, hospitalId: u.facility_id, name: u.full_name, userId: u.id, keyId: null, via: 'session', scope: 'write' };
  }

  const key = headers['x-api-key'];
  if (typeof key !== 'string' || key.length === 0) {
    throw unauthorized('Send a session (Authorization: Bearer) or an API key (X-API-Key)');
  }
  if (systemHash && timingSafeEqual(sha256(key), systemHash)) {
    return { role: 'manager', hospitalId: null, name: 'system', userId: null, keyId: null, via: 'system', scope: 'write' };
  }
  // fn_authenticate_key only returns ACTIVE keys: pending, rejected and
  // revoked keys are refused here like unknown ones.
  const { rows } = await pool.query(KEY_AUTH, [sha256hex(key)]);
  const k = rows[0];
  if (!k) throw unauthorized('Invalid, pending or revoked API key');
  const role: Role = k.facility_id === null ? 'manager' : k.facility_type === 'CTS' ? 'centre' : 'hospital';
  return { role, hospitalId: k.facility_id, name: k.facility ?? k.key_name, userId: null, keyId: k.key_id, via: 'key', scope: k.scope };
}
