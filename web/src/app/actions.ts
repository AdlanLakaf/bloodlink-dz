'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { api, ApiError, SESSION_COOKIE } from '@/lib/api';
import { BLOOD_GROUPS } from '@/lib/types';

// Server Actions are reachable by direct POST, so each one validates its own
// input. Every call goes to the API as the logged-in user; the API checks the
// role and the database checks it again (RLS, constraints, triggers).

export type ActionResult = {
  ok: boolean;
  title: string;
  detail?: string;
  /** The database rule that did the work or refused it. */
  rule?: string;
  ms?: number;
  /** A secret shown once (a new API key). Never stored by the dashboard. */
  secret?: string;
  at: number; // makes each result distinct, so repeated messages re-announce
};
type Prev = ActionResult | null;

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const int = (f: FormData, k: string) => {
  const n = Number(f.get(k));
  return Number.isInteger(n) && n > 0 ? n : null;
};
const fail = (title: string): ActionResult => ({ ok: false, title, at: Date.now() });

function refused(err: unknown, fallback: string, notFoundRule?: string): ActionResult {
  const at = Date.now();
  if (!(err instanceof ApiError)) return { ok: false, title: fallback, detail: 'The API could not be reached. Try again.', at };
  if (err.code === 'donation_too_soon') {
    return {
      ok: false,
      title: 'Refused: this donor gave blood less than 8 weeks ago',
      rule: `Exclusion constraint ${err.constraint ?? 'one_donation_per_8_weeks'}`,
      at,
    };
  }
  if (err.status === 401) return { ok: false, title: 'Your session ended', detail: 'Log in again.', at };
  if (err.status === 403) {
    const rls = err.message.includes('row-level security');
    return { ok: false, title: 'Not allowed for your role', detail: err.message, rule: rls ? 'Row-level security policy' : 'Role check (RBAC)', at };
  }
  if (err.status === 404) return { ok: false, title: fallback, detail: err.message, rule: notFoundRule, at };
  if (err.status === 409) {
    return {
      ok: false,
      title: `${fallback}: refused by the database`,
      detail: err.message,
      rule: err.constraint ? `Constraint ${err.constraint}` : 'Database rule (trigger or procedure)',
      at,
    };
  }
  return { ok: false, title: fallback, detail: err.message, at };
}

/** Runs one API write, refreshes every page's data, and reports the outcome. */
async function run(
  fallback: string,
  fn: () => Promise<Omit<ActionResult, 'ok' | 'at'>>,
  notFoundRule?: string,
): Promise<ActionResult> {
  try {
    const r = await fn();
    revalidatePath('/', 'layout');
    return { ok: true, ...r, at: Date.now() };
  } catch (err) {
    return refused(err, fallback, notFoundRule);
  }
}

const RLS_DONOR = 'Row-level security policy donor_own_hospital hides other facilities’ donors';

// ---------------------------------------------------------------- session

export async function login(_prev: Prev, form: FormData): Promise<ActionResult> {
  const email = str(form, 'email');
  const password = String(form.get('password') ?? '');
  if (!email || !password) return fail('Enter your e-mail and password');
  let role: string;
  try {
    const { data } = await api<{ token: string; expires_at: string; user: { role: string } }>('/auth/login', {
      method: 'POST',
      body: { email, password },
      token: null,
    });
    // HttpOnly: page scripts cannot read it. SameSite=Lax: other sites cannot
    // post forms with it. Secure in production (HTTPS on Railway).
    (await cookies()).set(SESSION_COOKIE, data.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      expires: new Date(data.expires_at),
    });
    role = data.user.role;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return fail('E-mail or password is incorrect');
    return refused(err, 'Could not log in');
  }
  redirect(role === 'manager' ? '/' : '/facility');
}

export async function logout(): Promise<void> {
  try {
    await api('/auth/logout', { method: 'POST' });
  } catch {
    // The cookie goes anyway; an unknown session is already logged out.
  }
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/login');
}

// ---------------------------------------------------------------- donors, donations, bags

/** Q1 · record a donation in the user's own facility. */
export async function recordDonation(_prev: Prev, form: FormData): Promise<ActionResult> {
  const donorId = int(form, 'donor_id');
  const component = str(form, 'component') || 'red_cells';
  if (!donorId || !['red_cells', 'plasma', 'platelets'].includes(component)) return fail('Choose a donor and a component');
  return run(
    'The donation was not recorded',
    async () => {
      const { data, ms } = await api<{ id: number; blood_type: string; expires_at: string; next_donation_from: string }>(
        '/donations',
        { method: 'POST', body: { donor_id: donorId, component } },
      );
      return {
        title: `Bag #${data.id} recorded (${data.blood_type})`,
        detail: `Usable until ${fmtDate(data.expires_at)}. Donor can give again from ${fmtDate(data.next_donation_from)}.`,
        rule: 'Trigger bag_before_insert set the 8-week donation window',
        ms,
      };
    },
    RLS_DONOR,
  );
}

/** Create (no id) or edit (id) a donor. */
export async function saveDonor(_prev: Prev, form: FormData): Promise<ActionResult> {
  const id = int(form, 'id');
  const body = {
    full_name: str(form, 'full_name'),
    phone: str(form, 'phone') || null,
    blood_type: str(form, 'blood_type'),
    sex: str(form, 'sex'),
    birth_date: str(form, 'birth_date'),
  };
  if (body.full_name.length < 2) return fail('Enter the donor’s full name');
  if (!BLOOD_GROUPS.includes(body.blood_type as never) || !['M', 'F'].includes(body.sex)) return fail('Choose a blood group and sex');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.birth_date)) return fail('Enter a birth date');
  return run(
    id ? 'The donor was not updated' : 'The donor was not registered',
    async () => {
      const { data, ms } = await api<{ id: number }>(id ? `/donors/${id}` : '/donors', { method: id ? 'PUT' : 'POST', body });
      return id
        ? { title: `Donor #${data.id} updated`, ms }
        : { title: `Donor #${data.id} registered`, rule: 'Row-level security put the donor in your facility', ms };
    },
    RLS_DONOR,
  );
}

/** Q4 · erase a donor (right to erasure). */
export async function eraseDonor(_prev: Prev, form: FormData): Promise<ActionResult> {
  const donorId = int(form, 'donor_id');
  if (!donorId) return fail('Choose a donor');
  return run(
    'The donor was not erased',
    async () => {
      const { data, ms } = await api<{ bags_kept: number }>(`/donors/${donorId}`, { method: 'DELETE' });
      return {
        title: `Donor #${donorId} erased`,
        detail: `${data.bags_kept} bags kept in the stock history, no longer linked to a person.`,
        rule: 'Foreign key ON DELETE SET NULL',
        ms,
      };
    },
    RLS_DONOR,
  );
}

/** A bag leaves the stock: used (transfused) or expired (discarded). */
export async function setBagStatus(_prev: Prev, form: FormData): Promise<ActionResult> {
  const id = int(form, 'bag_id');
  const status = str(form, 'status');
  if (!id || !['used', 'expired'].includes(status)) return fail('Choose a bag and a status');
  return run('The bag was not updated', async () => {
    const { ms } = await api(`/bags/${id}`, { method: 'PATCH', body: { status } });
    return { title: `Bag #${id} marked ${status === 'used' ? 'used' : 'discarded'}`, ms };
  });
}

// ---------------------------------------------------------------- requests

/** Q3 · fulfil a request. Managers name the supplier; staff supply from their own stock. */
export async function fulfilRequest(_prev: Prev, form: FormData): Promise<ActionResult> {
  const requestId = int(form, 'request_id');
  const supplierId = int(form, 'supplier_id');
  if (!requestId) return fail('Choose a request');
  return run('The request was not fulfilled', async () => {
    const { data, ms } = await api<{ bags: { id: number }[] }>(`/requests/${requestId}/fulfil`, {
      method: 'POST',
      body: supplierId ? { supplier_id: supplierId } : {},
    });
    return {
      title: `Request #${requestId} fulfilled: ${data.bags.length} bags reserved`,
      detail: `Bags ${data.bags.map((b) => `#${b.id}`).join(', ')}, oldest expiry first.`,
      rule: 'Procedure sp_fulfil_request locked them with FOR UPDATE SKIP LOCKED',
      ms,
    };
  });
}

export async function createRequest(_prev: Prev, form: FormData): Promise<ActionResult> {
  const blood_type = str(form, 'blood_type');
  const quantity = int(form, 'quantity');
  const urgency = str(form, 'urgency') || 'normal';
  if (!BLOOD_GROUPS.includes(blood_type as never) || !quantity || quantity > 50) return fail('Choose a blood group and 1–50 bags');
  if (!['normal', 'urgent', 'emergency'].includes(urgency)) return fail('Choose an urgency');
  return run('The request was not sent', async () => {
    const { data, ms } = await api<{ id: number }>('/requests', { method: 'POST', body: { blood_type, quantity, urgency } });
    return { title: `Request #${data.id} sent`, detail: `${quantity} × ${blood_type.replace('-', '−')}, ${urgency}.`, ms };
  });
}

export async function cancelRequest(_prev: Prev, form: FormData): Promise<ActionResult> {
  const id = int(form, 'request_id');
  if (!id) return fail('Choose a request');
  return run('The request was not cancelled', async () => {
    const { ms } = await api(`/requests/${id}/cancel`, { method: 'POST' });
    return { title: `Request #${id} cancelled`, ms };
  });
}

// ---------------------------------------------------------------- facilities and users (manager)

export async function saveFacility(_prev: Prev, form: FormData): Promise<ActionResult> {
  const id = int(form, 'id');
  const body = {
    name: str(form, 'name'),
    type: str(form, 'type'),
    wilaya_code: int(form, 'wilaya_code'),
    phone: str(form, 'phone') || null,
    address: str(form, 'address') || null,
  };
  if (body.name.length < 2 || !['CHU', 'EPH', 'CTS'].includes(body.type) || !body.wilaya_code) {
    return fail('Enter a name, a type and a wilaya');
  }
  return run(id ? 'The facility was not updated' : 'The facility was not created', async () => {
    const { data, ms } = await api<{ id: number; name: string }>(id ? `/hospitals/${id}` : '/hospitals', {
      method: id ? 'PUT' : 'POST',
      body,
    });
    return { title: `${data.name} ${id ? 'updated' : 'created'}`, ms };
  });
}

export async function deleteFacility(_prev: Prev, form: FormData): Promise<ActionResult> {
  const id = int(form, 'id');
  if (!id) return fail('Choose a facility');
  return run('The facility was not deleted', async () => {
    const { ms } = await api(`/hospitals/${id}`, { method: 'DELETE' });
    return { title: `Facility #${id} deleted`, ms };
  });
}

export async function saveUser(_prev: Prev, form: FormData): Promise<ActionResult> {
  const id = int(form, 'id');
  const role = str(form, 'role');
  const password = String(form.get('password') ?? '');
  const body: Record<string, unknown> = {
    email: str(form, 'email'),
    full_name: str(form, 'full_name'),
    role,
    facility_id: role === 'manager' ? null : int(form, 'facility_id'),
    active: id ? form.get('active') === 'on' : true,
  };
  if (!id) delete body.active;
  if (password) body.password = password;
  if (!/^[^@\s]+@[^@\s]+$/.test(String(body.email)) || !body.full_name) return fail('Enter an e-mail and a name');
  if (!['manager', 'hospital', 'centre'].includes(role)) return fail('Choose a role');
  if (role !== 'manager' && !body.facility_id) return fail('Hospital and centre accounts need a facility');
  if (!id && password.length < 10) return fail('The password needs at least 10 characters');
  if (password && password.length < 10) return fail('The new password needs at least 10 characters');
  return run(id ? 'The account was not updated' : 'The account was not created', async () => {
    const { data, ms } = await api<{ email: string }>(id ? `/users/${id}` : '/users', { method: id ? 'PATCH' : 'POST', body });
    return {
      title: `${data.email} ${id ? 'updated' : 'created'}`,
      rule: id ? undefined : 'Password stored as a bcrypt hash by pgcrypto crypt()',
      ms,
    };
  });
}

export async function deleteUser(_prev: Prev, form: FormData): Promise<ActionResult> {
  const id = int(form, 'id');
  if (!id) return fail('Choose an account');
  return run('The account was not deleted', async () => {
    const { ms } = await api(`/users/${id}`, { method: 'DELETE' });
    return { title: `Account #${id} deleted`, ms };
  });
}

// ---------------------------------------------------------------- API keys

/** Staff: request a key (pending until a manager approves). Manager: create an active key. */
export async function requestKey(_prev: Prev, form: FormData): Promise<ActionResult> {
  const name = str(form, 'name');
  const scope = str(form, 'scope');
  const facilityRaw = str(form, 'facility_id');
  if (name.length < 2 || !['read', 'write'].includes(scope)) return fail('Name the system and choose a scope');
  const body: Record<string, unknown> = { name, scope };
  if (form.has('facility_id')) body.facility_id = facilityRaw === 'national' ? null : int(form, 'facility_id');
  return run('The key was not created', async () => {
    const { data, ms } = await api<{ status: string; key: string }>('/api-keys', { method: 'POST', body });
    return {
      title: data.status === 'pending' ? 'Key requested: waiting for a manager' : 'Key created and active',
      detail: 'Copy it now. It is shown once; BloodLink keeps only its SHA-256 hash.',
      secret: data.key,
      rule: data.status === 'pending' ? 'RLS policy api_key_request: staff can only create pending keys' : undefined,
      ms,
    };
  });
}

export async function decideKey(_prev: Prev, form: FormData): Promise<ActionResult> {
  const id = int(form, 'key_id');
  const action = str(form, 'action');
  if (!id || !['approve', 'reject', 'revoke'].includes(action)) return fail('Choose a key and an action');
  const done = { approve: 'approved', reject: 'rejected', revoke: 'revoked' }[action];
  return run(`The key was not ${done}`, async () => {
    const { ms } = await api(`/api-keys/${id}/${action}`, { method: 'POST' });
    return { title: `Key #${id} ${done}`, ms };
  });
}

function fmtDate(iso: string) {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Algiers' }).format(
    new Date(iso),
  );
}
