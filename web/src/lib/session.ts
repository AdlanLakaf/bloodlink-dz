import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { api, ApiError } from './api';
import type { Me, Role } from './types';

/** The logged-in user, asked once per request (React cache).
 *  No session or an expired one: back to the login page. */
export const getMe = cache(async (): Promise<Me> => {
  try {
    return (await api<Me>('/auth/me')).data;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect('/login?expired=1');
    throw e;
  }
});

/** Page guard: the API checks roles on every call anyway; this only sends a
 *  user who typed another role's URL to their own home instead of an error. */
export async function requireRole(...roles: Role[]): Promise<Me> {
  const me = await getMe();
  if (!roles.includes(me.role)) redirect(me.role === 'manager' ? '/' : '/facility');
  return me;
}
