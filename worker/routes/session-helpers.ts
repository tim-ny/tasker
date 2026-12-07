import type { Context } from "hono";
import { setCookie } from "hono/cookie";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { sessions } from "../db/schema";
import { SESSION_COOKIE } from "../lib/session";

interface CreateSessionInput {
  tokenHash: string;
  method: "pin" | "passkey";
  passkeyId?: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: Date;
}

/** Insert a session row (only the token hash — spec §3) and return its expiry. */
export async function createSession(db: Db, input: CreateSessionInput): Promise<Date> {
  const rows = await db
    .insert(sessions)
    .values({
      tokenHash: input.tokenHash,
      method: input.method,
      passkeyId: input.passkeyId ?? null,
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      lastSeenAt: new Date(),
      expiresAt: input.expiresAt,
    })
    .returning({ expiresAt: sessions.expiresAt });
  const row = rows[0];
  if (!row) throw new Error("failed to create session");
  return row.expiresAt;
}

/** Revoke a session by id; returns true when a live session was revoked. */
export async function revokeSession(db: Db, sessionId: string): Promise<boolean> {
  const rows = await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(eq(sessions.id, sessionId))
    .returning({ id: sessions.id });
  return rows.length > 0;
}

/**
 * Session cookie (spec §3): HttpOnly; Secure; SameSite=Strict.
 * The raw token lives only here — the database stores its hash.
 */
export function setSessionCookie(c: Context, token: string, expiresAt: Date): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    path: "/",
    expires: expiresAt,
  });
}

/** Clear the session cookie (used on logout). */
export function clearSessionCookie(c: Context): void {
  setCookie(c, SESSION_COOKIE, "", {
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    path: "/",
    expires: new Date(0),
  });
}
