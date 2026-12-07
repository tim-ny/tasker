import type { MiddlewareHandler } from "hono";

/**
 * Security headers for every response (spec §3 hardening checklist).
 * The SPA is same-origin only; API responses are JSON.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // Vue/Nuxt UI injects scoped styles at runtime
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  c.header("Content-Security-Policy", CSP);
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header("Cross-Origin-Opener-Policy", "same-origin");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
};

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * CSRF guard for state-changing requests (spec §3): same-origin check.
 * The session cookie is SameSite=Strict; this adds defense in depth.
 */
export const csrfGuard: MiddlewareHandler = async (c, next) => {
  if (!UNSAFE_METHODS.has(c.req.method)) return next();
  const origin = c.req.header("Origin");
  if (origin) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(origin).host === new URL(c.req.url).host;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) {
      return c.json({ error: { code: "csrf", message: "Invalid request origin." } }, 403);
    }
  }
  return next();
};
