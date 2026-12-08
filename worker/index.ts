import { Hono } from "hono";
import type { Env } from "./env";
import { RouteError } from "./lib/http";
import { serverErrorLog } from "./lib/logging";
import { requireSession, type AuthVariables } from "./middleware/auth";
import { csrfGuard, securityHeaders } from "./middleware/security";
import { authRoutes } from "./routes/auth";
import { healthRoutes } from "./routes/health";
import { passkeyAuthenticationRoutes, passkeyRoutes } from "./routes/passkeys";
import { projectRoutes, spaceRoutes, statusRoutes } from "./routes/projects";
import { setupRoutes } from "./routes/setup";
import { taskRoutes } from "./routes/tasks";

const app = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

// Security headers on every response — API and SPA alike (spec §3)
app.use("*", securityHeaders);
// Origin check on state-changing requests (spec §3); SameSite=Strict is the rest
app.use("*", csrfGuard);

app.route("/api/health", healthRoutes);
app.route("/api/setup", setupRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/auth/passkeys", passkeyAuthenticationRoutes);

// Everything below needs a valid session (spec §3). `/api/tasks/*` also
// matches the bare `/api/tasks` path, so the list endpoint is covered too.
app.use("/api/passkeys/*", requireSession);
app.route("/api/passkeys", passkeyRoutes);
app.use("/api/tasks/*", requireSession);
app.use("/api/projects/*", requireSession);
app.use("/api/spaces/*", requireSession);
app.use("/api/statuses/*", requireSession);
app.route("/api/tasks", taskRoutes);
app.route("/api/projects", projectRoutes);
app.route("/api/spaces", spaceRoutes);
app.route("/api/statuses", statusRoutes);

// With run_worker_first, every request enters the Worker:
// unknown /api/* paths get a JSON 404, everything else is served by assets
// (the assets binding applies the SPA fallback for client-side routes).
app.notFound(async (c) => {
  const path = new URL(c.req.url).pathname;
  if (path.startsWith("/api/")) {
    return c.json({ error: { code: "not_found", message: "Not found." } }, 404);
  }

  const response = await c.env.ASSETS.fetch(c.req.raw);
  const contentType = response.headers.get("Content-Type") ?? "";
  if (!contentType.includes("text/html")) return response;

  // Keep the strict no-third-party scripts CSP honest: stop Cloudflare's
  // edge from injecting analytics into HTML. No app functionality needs
  // response transformation.
  const headers = new Headers(response.headers);
  const cacheControl = headers.get("Cache-Control");
  headers.set("Cache-Control", cacheControl ? `${cacheControl}, no-transform` : "no-transform");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});

// Never leak internals; API callers always get the standard error envelope.
// RouteError carries the status/code the handler chose (spec §6).
app.onError((err, c) => {
  const path = new URL(c.req.url).pathname;
  if (err instanceof RouteError) {
    return c.json({ error: { code: err.code, message: err.message } }, err.status);
  }
  console.error(serverErrorLog(err));
  if (path.startsWith("/api/")) {
    return c.json({ error: { code: "internal", message: "Internal server error." } }, 500);
  }
  return c.text("Internal server error", 500);
});

export default app;
