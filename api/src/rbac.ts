import type { Caller, Role } from './db.js';
import { HttpError, forbidden } from './errors.js';

// Role-based access control, checked at the top of each route.
// The database repeats the important rules (RLS on donors and api_key,
// triggers on roles), so a missed check here still cannot leak or approve.
//
//                         manager  hospital  centre
//   national overview        ✓        ✓        ✓
//   fulfil any request       ✓        –        –   (staff fulfil from their own stock)
//   create a request         –        ✓        –   (a centre has no patients)
//   donors, donations, bags  –        ✓        ✓   (own facility, RLS)
//   facilities, users        ✓        –        –
//   approve API keys         ✓        –        –   (staff request and revoke their own)

export function requireRole(caller: Caller, ...roles: Role[]): void {
  if (!roles.includes(caller.role)) {
    throw forbidden(`This action needs the ${roles.join(' or ')} role`);
  }
}

/** The caller's facility; managers have none, so facility routes refuse them. */
export function requireFacility(caller: Caller): number {
  if (caller.hospitalId === null) throw forbidden('This action belongs to a hospital or centre account');
  return caller.hospitalId;
}

/** Key management needs a person (a session), never another key. */
export function requireUser(caller: Caller): number {
  if (caller.userId === null) throw forbidden('Only a logged-in user can manage API keys and accounts');
  return caller.userId;
}

export const badRequest = (message: string) => new HttpError(400, 'bad_request', message);
