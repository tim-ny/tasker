import { Client } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Env } from "../env";

export type Db = NodePgDatabase<Record<string, never>>;

/**
 * Run `fn` with a Drizzle client bound to one Hyperdrive connection.
 * Hyperdrive pools the underlying connections, so opening a client per
 * request is cheap (Cloudflare's recommended pattern).
 */
/** Retry only Hyperdrive/Postgres read timeouts, never authentication or validation failures. */
export function isQueryReadTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const cause = error.cause;
  const causeMessage =
    typeof cause === "object" && cause !== null && "message" in cause
      ? String(cause.message)
      : typeof cause === "string"
        ? cause
        : "";
  return error.message.includes("Query read timeout") || causeMessage.includes("Query read timeout");
}

/** Retry an operation only when its cause is a transient query read timeout. */
export async function retryQueryReadTimeout<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (!isQueryReadTimeout(error) || attempt === attempts) throw error;
    }
  }
  throw new Error("Query read timeout retries exhausted.");
}

/** Retry a database operation, including opening a fresh connection, on query read timeouts. */
export async function withDatabaseRetry<T>(env: Env, fn: (db: Db) => Promise<T>): Promise<T> {
  return retryQueryReadTimeout(() => withDatabase(env, fn));
}

export async function withDatabase<T>(env: Env, fn: (db: Db) => Promise<T>): Promise<T> {
  // Hyperdrive pools the underlying connections; a plain Client is one
  // connection and is cheap to open per request (Cloudflare's pattern).
  // Timeouts guarantee a failed request errors out instead of hanging
  // forever on a dropped pooled socket.
  const client = new Client({
    connectionString: env.HYPERDRIVE.connectionString,
    connectionTimeoutMillis: 10_000,
    query_timeout: 15_000,
    statement_timeout: 15_000,
  });
  try {
    await client.connect();
    return await fn(drizzle(client));
  } finally {
    await client.end().catch(() => undefined); // don't mask the query error
  }
}
