import type { ApiError } from "../../shared/schemas/auth";
import type { ContentfulStatusCode } from "hono/utils/http-status";

/** Consistent error envelope: `{ "error": { "code", "message" } }` (spec §6). */
export function apiError(code: string, message: string): ApiError {
  return { error: { code, message } };
}

/** The one generic message for every failed PIN attempt (spec §3). */
export const INVALID_CREDENTIALS = "Invalid PIN.";

/**
 * Throw from anywhere (including inside transactions) to produce a proper
 * HTTP error; app.onError in worker/index.ts converts it to the envelope.
 */
export class RouteError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RouteError";
  }
}

export const notFound = (what = "Not found.") => new RouteError(404, "not_found", what);
export const badRequest = (message = "Invalid request.") =>
  new RouteError(400, "invalid_request", message);
export const conflict = (code: string, message: string) => new RouteError(409, code, message);
