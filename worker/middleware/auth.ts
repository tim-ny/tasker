import { getCookie } from "hono/cookie";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { withDatabase } from "../db/client";
import { sessions, type Session } from "../db/schema";
import type { Env } from "../env";
import { apiError } from "../lib/http";
import {
  SESSION_COOKIE,
  SESSION_TOUCH_INTERVAL_MS,
  SESSION_TTL_MS,
  hashSessionToken,
} from "../lib/session";

export type AuthVariables = {
  session: Session;
};

type AuthContext = Context<{ Bindings: Env; Variables: AuthVariables }>;

/**
 * Look up the session for the cookie, if any: validates hash, expiry and
 * revocation, and slides the expiry at most once a day (spec §3).
 * Returns null when there is no valid session.
 */
async function resolveSession(c: AuthContext): Promise<Session | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;

  const tokenHash = await hashSessionToken(token);
  const now = new Date();

  return withDatabase(c.env, async (db) => {
    const rows = await db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.tokenHash, tokenHash),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now),
        ),
      )
      .limit(1);
    const session = rows[0];
    if (!session) return null;

    const lastSeen = session.lastSeenAt?.getTime() ?? 0;
    if (now.getTime() - lastSeen > SESSION_TOUCH_INTERVAL_MS) {
      const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
      await db
        .update(sessions)
        .set({ lastSeenAt: now, expiresAt })
        .where(eq(sessions.id, session.id));
      session.lastSeenAt = now;
      session.expiresAt = expiresAt;
    }
    return session;
  });
}

/**
 * Requires a valid, unexpired, unrevoked session on /api/* routes (spec §3).
 * Sliding expiry: the expiry is extended once a day at most.
 */
export const requireSession: MiddlewareHandler<{ Bindings: Env; Variables: AuthVariables }> = async (
  c,
  next,
) => {
  const session = await resolveSession(c);
  if (!session) return c.json(apiError("unauthorized", "Authentication required."), 401);
  c.set("session", session);
  await next();
};

/** Attaches the session when one exists, but never rejects (session introspection). */
export const optionalSession: MiddlewareHandler<{ Bindings: Env; Variables: AuthVariables }> = async (
  c,
  next,
) => {
  const session = await resolveSession(c);
  if (session) c.set("session", session);
  await next();
};
