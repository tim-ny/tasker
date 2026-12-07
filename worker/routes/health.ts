import { Hono } from "hono";
import type { Env } from "../env";

/** Liveness probe — no database access (spec §6). */
export const healthRoutes = new Hono<{ Bindings: Env }>().get("/", (c) =>
  c.json({ status: "ok", time: new Date().toISOString() }),
);
