import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { ErrorBody } from '../shared/protocol';
import { InvalidInput, NoAmmunition, NotUsable } from '../shared/engine/actions/types';
import { CannotHold } from '../shared/engine/derive';
import { ClassRequired, InvalidChoice, NotEnoughXp } from '../shared/engine/level';

/** A refusal the player can read. */
export class ApiError extends Error {
  constructor(
    readonly status: number, readonly code: string, message: string,
    readonly details: Omit<ErrorBody, 'error'> = {}, readonly retryAfter?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const notFound = (what: string) => new ApiError(404, 'NOT_FOUND', `${what} not found`);

/** Drizzle wraps the database's own error in `cause`. */
function isBadValue(error: unknown): boolean {
  const { code } = ((error as Error | undefined)?.cause ?? error ?? {}) as { code?: unknown };
  // Postgres class 22: a number out of range, or text it cannot store.
  return typeof code === 'string' && /^22[0-9A-Z]{3}$/.test(code);
}

/** The refusal an error stands for, or undefined when it is a bug. */
export function toApiError(error: unknown): ApiError | undefined {
  if (error instanceof ApiError) return error;
  if (error instanceof ZodError) {
    const [issue] = error.issues;
    const path = issue?.path.join('.');
    return new ApiError(400, 'BAD_REQUEST', `${path ? `${path}: ` : ''}${issue?.message ?? 'Bad request'}`);
  }
  if (error instanceof ClassRequired) return new ApiError(409, 'CLASS_REQUIRED', error.message);
  if (error instanceof NotEnoughXp) return new ApiError(409, 'NOT_ENOUGH_XP', error.message);
  if (error instanceof CannotHold) return new ApiError(409, 'CANNOT_HOLD', error.message);
  if (error instanceof InvalidChoice) return new ApiError(422, 'INVALID_CHOICE', error.message);
  if (error instanceof InvalidInput) return new ApiError(422, 'INVALID_INPUT', error.message);
  if (error instanceof NoAmmunition) return new ApiError(409, 'NO_AMMUNITION', error.message);
  if (error instanceof NotUsable) return new ApiError(409, 'NOT_USABLE', error.message);
  if (isBadValue(error)) return new ApiError(400, 'BAD_REQUEST', 'A value is too large or has characters that cannot be stored');
  const status = (error as { statusCode?: unknown } | undefined)?.statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500) return new ApiError(status, 'BAD_REQUEST', (error as Error).message);
  return undefined;
}

/** What to answer. A bug is written to the server's output and the player is told nothing about it. */
export function refusalFor(error: unknown): ApiError {
  const known = toApiError(error);
  if (known) return known;
  // The cause only: Drizzle's own message has the query's values, which can be hashes.
  console.error((error as Error | undefined)?.cause ?? error);
  return new ApiError(500, 'INTERNAL', 'Something went wrong on the server');
}

export function handleErrors(app: FastifyInstance) {
  app.setErrorHandler((error, _req, reply) => {
    const known = refusalFor(error);
    if (known.retryAfter !== undefined) reply.header('retry-after', known.retryAfter);
    return reply.code(known.status).send({ error: { code: known.code, message: known.message }, ...known.details } satisfies ErrorBody);
  });
}
