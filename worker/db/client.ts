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
  await client.connect();
  try {
    return await fn(drizzle(client));
  } finally {
    await client.end();
  }
}
