import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    public error: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, 'not_found', `${what} not found`);
export const forbidden = (message: string) => new HttpError(403, 'forbidden', message);

/**
 * Maps database errors to clear HTTP codes, so clients see the rule that was
 * broken instead of a 500. Postgres SQLSTATE codes:
 *   23P01 exclusion_violation  -> 409 (donation within 8 weeks)
 *   P0001 raise_exception      -> 409 (sp_fulfil_request refused)
 *   23514 check_violation      -> 409 (e.g. supplier = requester)
 *   23503 foreign_key_violation-> 409
 *   23505 unique_violation     -> 409 (e.g. e-mail already used)
 *   42501 insufficient_privilege / row-level security refused -> 403
 *   22P02 / 22003 bad input    -> 400
 */
export function errorHandler(err: FastifyError & { code?: string; constraint?: string }, req: FastifyRequest, reply: FastifyReply) {
  if (err instanceof HttpError) {
    return reply.code(err.statusCode).send({ error: err.error, message: err.message });
  }
  if (err.validation) {
    return reply.code(400).send({ error: 'bad_request', message: err.message });
  }
  switch (err.code) {
    case '23P01':
      return reply.code(409).send({
        error: 'donation_too_soon',
        message: 'This donor gave blood less than 8 weeks ago',
        constraint: err.constraint,
      });
    case 'P0001':
      return reply.code(409).send({ error: 'conflict', message: err.message });
    case '23514':
    case '23503':
      return reply.code(409).send({ error: 'conflict', message: err.message, constraint: err.constraint });
    case '23505':
      return reply.code(409).send({ error: 'already_exists', message: err.message, constraint: err.constraint });
    case '42501':
      // e.g. "new row violates row-level security policy for table api_key":
      // the database itself refused, whatever the API code allowed.
      return reply.code(403).send({ error: 'forbidden', message: err.message });
    case '22P02':
    case '22003':
      return reply.code(400).send({ error: 'bad_request', message: err.message });
  }
  if (err.statusCode && err.statusCode < 500) {
    return reply.code(err.statusCode).send({ error: 'bad_request', message: err.message });
  }
  req.log.error(err);
  // Why: never send internal details (SQL, stack) to the client.
  return reply.code(500).send({ error: 'internal', message: 'Internal server error' });
}
