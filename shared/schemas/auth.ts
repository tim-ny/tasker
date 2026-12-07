import { z } from "zod";

/**
 * Shared API contract for auth endpoints.
 * Used by the Worker (validation) and the frontend (form types) — spec §6.
 */

/** First-run setup: set the initial PIN. Requires the SETUP_TOKEN secret. */
export const setupSchema = z.object({
  setupToken: z.string().min(1).max(512),
  /** At least 6 characters; digits or a longer alphanumeric passphrase (spec §3). */
  pin: z.string().min(6).max(128),
});
export type SetupInput = z.infer<typeof setupSchema>;

/** PIN login. The API returns the same generic error for every failure. */
export const loginSchema = z.object({
  pin: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

// ── Passkeys (WebAuthn) ─────────────────────────────────────────────────────

/** Owner-visible label for a passkey. */
export const passkeyNameSchema = z.string().trim().min(1).max(100);
export type PasskeyName = z.infer<typeof passkeyNameSchema>;

/** Optional request body for POST /api/passkeys/registration/options. */
export const passkeyRegistrationOptionsSchema = z.object({
  name: passkeyNameSchema.optional(),
});
export type PasskeyRegistrationOptionsInput = z.infer<typeof passkeyRegistrationOptionsSchema>;

/** Browser response returned by startRegistration(); SimpleWebAuthn checks the ceremony details. */
export const passkeyRegistrationVerificationSchema = z.object({
  name: passkeyNameSchema.optional(),
  response: z.record(z.string(), z.unknown()),
});
export type PasskeyRegistrationVerificationInput = z.infer<typeof passkeyRegistrationVerificationSchema>;

/** Browser response returned by startAuthentication(); SimpleWebAuthn checks the ceremony details. */
export const passkeyAuthenticationVerificationSchema = z.record(z.string(), z.unknown());
export type PasskeyAuthenticationVerificationInput = z.infer<typeof passkeyAuthenticationVerificationSchema>;

/** PATCH /api/passkeys/:id */
export const passkeyRenameSchema = z.object({
  name: passkeyNameSchema,
});
export type PasskeyRenameInput = z.infer<typeof passkeyRenameSchema>;

/** Public passkey metadata; credential IDs, public keys and transports are not exposed. */
export interface PasskeyDto {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  deviceType: string | null;
  backedUp: boolean;
}

/** Consistent error envelope for every API failure (spec §6). */
export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}
