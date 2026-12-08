import { Client } from "pg";

interface Env {
  HYPERDRIVE?: Hyperdrive;
  DIRECT_URL?: string;
}

async function probe(connectionString: string | undefined) {
  if (!connectionString) return { ok: false, error: "connection string not configured", ms: 0 };
  const started = Date.now();
  const client = new Client({ connectionString, query_timeout: 12_000, connectionTimeoutMillis: 10_000, statement_timeout: 12_000 });
  try {
    await client.connect();
    await client.query("select id from auth_config where id = 1 limit 1");
    return { ok: true, ms: Date.now() - started };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "unknown error", ms: Date.now() - started };
  } finally {
    await client.end().catch(() => undefined);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/hyperdrive") return Response.json(await probe(env.HYPERDRIVE?.connectionString));
    if (path === "/direct") return Response.json(await probe(env.DIRECT_URL));
    return Response.json({ ok: true });
  },
};
