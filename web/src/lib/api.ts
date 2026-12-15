import 'server-only';
import { cookies } from 'next/headers';

// The dashboard never touches the database: it calls the BloodLink API from
// its server. The user's session token sits in an HttpOnly cookie, so page
// scripts can never read it; it is forwarded as "Authorization: Bearer".
const API_URL = process.env.API_URL;
export const SESSION_COOKIE = 'bl_session';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public constraint?: string,
  ) {
    super(message);
  }
}

export type Timed<T> = { data: T; ms: number };

/** One API call as the logged-in user. Returns the data and the end-to-end
 *  time, which the cards show next to their SQL (network + API + database). */
export async function api<T>(
  path: string,
  init?: { method?: string; body?: unknown; token?: string | null },
): Promise<Timed<T>> {
  if (!API_URL) throw new Error('API_URL is not set');
  const token = init?.token !== undefined ? init.token : (await cookies()).get(SESSION_COOKIE)?.value;
  const started = performance.now();
  const res = await fetch(`${API_URL}${path}`, {
    method: init?.method ?? 'GET',
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init?.body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: 'no-store', // live stock: never serve a cached answer
  });
  const ms = Math.round(performance.now() - started);
  const json = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, json.error ?? 'error', json.message ?? res.statusText, json.constraint);
  }
  return { data: json as T, ms };
}
