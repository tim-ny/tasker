import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { loginSchema } from "../../shared/schemas/auth";
import { withDatabase, withDatabaseRetry } from "../db/client";
import { authConfig, authEvents } from "../db/schema";
import type { Env } from "../env";
import { apiError, INVALID_CREDENTIALS } from "../lib/http";
import { clearedState, isLocked, recordFailure, type LockoutState } from "../lib/lockout";
import { verifyPassword } from "../lib/password";
import { optionalSession, type AuthVariables } from "../middleware/auth";
import {
  SESSION_TTL_MS,
  generateSessionToken,
  hashSessionToken,
} from "../lib/session";
import {
  clearSessionCookie,
  createSession,
  revokeSession,
  setSessionCookie,
} from "./session-helpers";

/**
 * PIN login, logout and session introspection (spec §3).
 * Every failed attempt returns the same generic error; failures feed the
 * exponential-backoff lockout in auth_config; all attempts are logged.
 */

type Ctx = { Bindings: Env; Variables: AuthVariables };

export const authRoutes = new Hono<Ctx>()
  // Lets the SPA decide whether to show the login screen
  .use("/session", optionalSession)
  .get("/session", async (c) => c.json({ authenticated: !!c.get("session") }))

  .post("/login", async (c) => {
    const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(apiError("invalid_request", "Invalid request body."), 400);

    const { pin } = parsed.data;
    const now = new Date();
    const meta = requestMeta(c);

    //1. Read auth state on a short-lived connection (spec §3)
    const config = await withDatabaseRetry(c.env, async (db) => {
      const rows = await db.select().from(authConfig).where(eq(authConfig.id, 1)).limit(1);
      return rows[0] ?? null;
    });
    if (!config) return c.json(apiError("internal", "Internal server error."), 500);

    const state: LockoutState = {
      failedAttempts: config.failedAttempts,
      lockedUntil: config.lockedUntil?.getTime() ?? null,
    };

    // Locked: reject before doing any hashing work; do not increment (spec §3)
    if (isLocked(state, now.getTime())) {
      await withDatabaseRetry(c.env, async (db) => {
        await db.insert(authEvents).values({ eventType: "pin_login", success: false, ...meta });
      });
      // Same generic error for every failure (spec §3)
      return c.json(apiError("invalid_credentials", INVALID_CREDENTIALS), 401);
    }

    //2. Verify with NO database connection held: PBKDF2 is CPU-heavy and a
    // Hyperdrive socket idle across it can be dropped silently (spec §3/§10)
    const valid =
      config.pinHash !== null &&
      (await verifyPassword(pin, c.env.PIN_PEPPER, config.pinHash));

    if (!valid) {
      const next = recordFailure(state, now.getTime());
      await withDatabaseRetry(c.env, async (db) => {
        await db
          .update(authConfig)
          .set({ failedAttempts: next.failedAttempts, lockedUntil: toDate(next.lockedUntil), updatedAt: now })
          .where(eq(authConfig.id, 1));
      });
      await withDatabaseRetry(c.env, async (db) => {
        await db.insert(authEvents).values({ eventType: "pin_login", success: false, ...meta });
      });
      // Same generic error for every failure (spec §3)
      return c.json(apiError("invalid_credentials", INVALID_CREDENTIALS), 401);
    }

    //3. Success: clear the lockout, log in, open a session (spec §3)
    const cleared = clearedState();
    const token = generateSessionToken();
    const tokenHash = await hashSessionToken(token);
    await withDatabaseRetry(c.env, async (db) => {
      await db
        .update(authConfig)
        .set({
          failedAttempts: cleared.failedAttempts,
          lockedUntil: null,
          lastLoginAt: now,
          updatedAt: now,
        })
        .where(eq(authConfig.id, 1));
    });
    await withDatabaseRetry(c.env, async (db) => {
      await db.insert(authEvents).values({ eventType: "pin_login", success: true, ...meta });
    });
    const expiresAt = await withDatabaseRetry(c.env, async (db) => {
      return createSession(db, {
        tokenHash,
        method: "pin",
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
        expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
      });
    });

    setSessionCookie(c, token, expiresAt);
    return c.json({ ok: true });
  })

  // Revokes the current session and clears the cookie; safe to call twice
  .use("/logout", optionalSession)
  .post("/logout", async (c) => {
    const session = c.get("session");
    if (session) {
      await withDatabase(c.env, async (db) => {
        await revokeSession(db, session.id);
        await db.insert(authEvents).values({
          eventType: "logout",
          success: true,
          userAgent: session.userAgent,
          ipAddress: session.ipAddress,
        });
      });
    }
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

/** Session cookie helpers and route-local utilities. */
function requestMeta(c: { req: { header: (name: string) => string | undefined } }) {
  return {
    userAgent: c.req.header("User-Agent") ?? null,
    ipAddress: c.req.header("CF-Connecting-IP") ?? null,
  };
}

function toDate(ms: number | null): Date | null {
  return ms === null ? null : new Date(ms);
}
