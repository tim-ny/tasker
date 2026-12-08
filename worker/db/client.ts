import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import type { Env } from "../env";

export type Db = DrizzleD1Database;

/**
 * Run `fn` with a Drizzle client bound to Cloudflare D1.
 * D1 needs no per-request socket lifecycle.
 */
export async function withDatabase<T>(env: Env, fn: (db: Db) => Promise<T>): Promise<T> {
  return fn(drizzle(env.DB));
}

/** D1 has no interactive transactions; call sites must use atomic `batch` for atomic multi-writes. */
export async function transaction<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  return fn(db);
}

/** Kept API-compatible with the old Hyperdrive retry wrapper; D1 has no query-read-timeout retry. */
export async function withDatabaseRetry<T>(env: Env, fn: (db: Db) => Promise<T>): Promise<T> {
  return withDatabase(env, fn);
}

// Pure helpers retained for consumers/tests; D1 `withDatabase` doesn't use these retries.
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
