import pg from 'pg';

// Why: counts (bigint) and rounded values (numeric) are small here, so return
// them as JS numbers instead of pg's default strings.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v));
// Why: a SQL date (birth_date) has no time zone. pg would turn it into a JS
// Date at local midnight, which can shift it by a day; keep 'YYYY-MM-DD'.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set');
}

// On Railway the API reaches Postgres over the private network (no TLS needed).
// From a laptop it goes through the public TCP proxy: set DATABASE_SSL=true.
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 10,
});

export type Role = 'manager' | 'hospital' | 'centre';

/**
 * Who is calling, after authentication (see auth.ts).
 * role: manager (national), hospital (CHU/EPH staff) or centre (CTS staff).
 * hospitalId: the caller's facility, null for a manager or a national key.
 * via: a logged-in user (session), an API key, or the env "system" key.
 * scope: 'read' keys may only use GET routes.
 */
export type Caller = {
  role: Role;
  hospitalId: number | null;
  name: string;
  userId: number | null;
  keyId: number | null;
  via: 'session' | 'key' | 'system';
  scope: 'read' | 'write';
};

/**
 * Runs fn inside ONE transaction whose first statement tells row-level
 * security who the caller is. set_config(..., true) is transaction-local, so
 * the value can never leak to the next request that reuses this connection.
 */
export async function withCaller<T>(caller: Caller, fn: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // app.hospital_id drives the donor policy, app.role the api_key policies.
    await client.query("SELECT set_config('app.hospital_id', $1, true), set_config('app.role', $2, true)", [
      caller.hospitalId === null ? '' : String(caller.hospitalId),
      caller.role,
    ]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Refuse to start as a superuser or a BYPASSRLS role: either would silently
 * skip row-level security and expose every hospital's donors.
 */
export async function assertLeastPrivilege(): Promise<string> {
  const { rows } = await pool.query<{ user: string; rolsuper: boolean; rolbypassrls: boolean }>(
    'SELECT current_user AS user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user',
  );
  const r = rows[0];
  if (!r || r.rolsuper || r.rolbypassrls) {
    throw new Error(`refusing to run as "${r?.user}": this role bypasses row-level security`);
  }
  return r.user;
}
