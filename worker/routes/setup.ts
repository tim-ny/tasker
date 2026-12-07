import { Hono } from "hono";
import { and, eq, isNull } from "drizzle-orm";
import { setupSchema } from "../../shared/schemas/auth";
import type { Env } from "../env";
import { withDatabase } from "../db/client";
import { authConfig, authEvents } from "../db/schema";
import { apiError } from "../lib/http";
import { hashPassword } from "../lib/password";
import { SESSION_TTL_MS, generateSessionToken, hashSessionToken } from "../lib/session";
import { constantTimeEquals } from "../lib/timing";
import { createSession, setSessionCookie } from "./session-helpers";

/**
 * First-run setup (spec §3): sets the initial PIN.
 * Requires the SETUP_TOKEN secret and disables itself once pin_hash exists.
 */
export const setupRoutes = new Hono<{ Bindings: Env }>()
  // Public: lets the frontend decide whether to show /setup
  .get("/status", async (c) => {
    const needsSetup = await withDatabase(c.env, async (db) => {
      const rows = await db
        .select({ pinHash: authConfig.pinHash })
        .from(authConfig)
        .where(eq(authConfig.id, 1))
        .limit(1);
      return rows.length === 0 || rows[0]!.pinHash === null;
    });
    return c.json({ needsSetup });
  })

  .post("/", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = setupSchema.safeParse(body);
    if (!parsed.success) return c.json(apiError("invalid_request", "Invalid request body."), 400);

    const { setupToken, pin } = parsed.data;
    if (!constantTimeEquals(setupToken, c.env.SETUP_TOKEN)) {
      return c.json(apiError("invalid_setup_token", "Invalid setup token."), 403);
    }

    // PBKDF2 is CPU-heavy: hash BEFORE opening a database connection so a
    // Hyperdrive socket never sits idle across the hash (spec §3/§10)
    const pinHash = await hashPassword(pin, c.env.PIN_PEPPER);

    const result = await withDatabase(c.env, async (db) => {
      // Atomic: only succeeds while no PIN exists (disables itself, spec §3)
      const updated = await db
        .update(authConfig)
        .set({ pinHash, pinUpdatedAt: new Date(), failedAttempts: 0, lockedUntil: null, updatedAt: new Date() })
        .where(and(eq(authConfig.id, 1), isNull(authConfig.pinHash)))
        .returning({ id: authConfig.id });

      if (updated.length === 0) {
        return c.json(apiError("already_setup", "Setup has already been completed."), 409);
      }

      await db.insert(authEvents).values({ eventType: "pin_changed", success: true, userAgent: userAgent(c) });

      const token = generateSessionToken();
      const expiresAt = await createSession(db, {
        tokenHash: await hashSessionToken(token),
        method: "pin",
        userAgent: userAgent(c),
        ipAddress: ipAddress(c),
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      });
      setSessionCookie(c, token, expiresAt);

      return c.json({ ok: true });
    });
    return result;
  });

/** Small helpers shared by setup/login — kept local to auth routes. */
function userAgent(c: { req: { header: (name: string) => string | undefined } }): string | null {
  return c.req.header("User-Agent") ?? null;
}

function ipAddress(c: { req: { header: (name: string) => string | undefined } }): string | null {
  return c.req.header("CF-Connecting-IP") ?? null;
}
