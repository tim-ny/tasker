/**
 * Session tokens (spec §3): a random 256-bit token lives only in the
 * HttpOnly cookie; only its SHA-256 hash is stored in sessions.token_hash.
 */

export const SESSION_COOKIE = "session";
/** Sliding expiry: 30 days. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Refresh the expiry at most once a day to avoid a write per request. */
export const SESSION_TOUCH_INTERVAL_MS = 24 * 60 * 60 * 1000;

export function generateSessionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return toBase64Url(bytes);
}

export async function hashSessionToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
