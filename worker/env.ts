/** Environment bindings for the tasker Worker (see wrangler.jsonc / .dev.vars). */
export interface Env {
  /** Hyperdrive binding to Supabase Postgres (pooler connection). */
  HYPERDRIVE: Hyperdrive;
  /** One-time token required by POST /api/setup. */
  SETUP_TOKEN: string;
  /** Server-side pepper mixed into the PIN hash. */
  PIN_PEPPER: string;
  /** WebAuthn Relying Party ID, e.g. example.com. Required for passkeys. */
  WEBAUTHN_RP_ID?: string;
  /** Comma-separated allowed WebAuthn origins, e.g. https://example.com. Required for passkeys. */
  WEBAUTHN_ORIGIN?: string;
  /** Human-readable WebAuthn Relying Party name. */
  WEBAUTHN_RP_NAME?: string;
  /** Built Vue SPA served for all non-/api routes. */
  ASSETS: Fetcher;
}
