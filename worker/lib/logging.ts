import { DrizzleQueryError } from "drizzle-orm";

export interface SafeQueryErrorLog {
  name: string;
  query: string;
  causeName?: string;
  causeCode?: string;
}

/**
 * DrizzleQueryError.message embeds `params`, which can contain secrets and PII.
 * Log query text (placeholders, not values) + safe cause metadata only.
 */
export function serverErrorLog(err: unknown): unknown {
  if (!(err instanceof DrizzleQueryError)) return err;

  const cause = err.cause;
  const causeCode =
    typeof cause === "object" && cause !== null && "code" in cause && cause.code !== undefined
      ? String(cause.code)
      : undefined;

  return {
    name: err.name,
    query: err.query,
    causeName: cause instanceof Error ? cause.name : cause === undefined ? undefined : typeof cause,
    causeCode,
  } satisfies SafeQueryErrorLog;
}
