import { isoBase64URL } from "@simplewebauthn/server/helpers";
import type { Env } from "../env";
import { RouteError } from "./http";

/** Short-lived, single-use WebAuthn challenge lifetime. */
export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60 * 1000;

export type WebAuthnPurpose = "registration" | "authentication";

export interface WebAuthnConfig {
  rpID: string;
  rpName: string;
  origin: string[];
}

/** Parse WEBAUTHN_ORIGIN: one origin or a comma-separated allowed-origin list. */
export function parseAllowedOrigins(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

/** WebAuthn relying-party settings come from the deployment environment, never a hardcoded domain. */
export function getWebAuthnConfig(env: Env): WebAuthnConfig {
  const rpID = env.WEBAUTHN_RP_ID?.trim() ?? "";
  const origin = parseAllowedOrigins(env.WEBAUTHN_ORIGIN);
  if (!rpID || origin.length === 0) {
    throw new RouteError(
      500,
      "passkeys_not_configured",
      "Passkeys need WEBAUTHN_RP_ID and WEBAUTHN_ORIGIN.",
    );
  }
  return {
    rpID,
    origin,
    rpName: env.WEBAUTHN_RP_NAME?.trim() || "tasker",
  };
}

/**
 * Read (but do not verify here) the challenge from a browser WebAuthn response.
 * `verifyRegistrationResponse` / `verifyAuthenticationResponse` verify it after
 * the matching challenge has atomically been consumed from Postgres.
 */
export function challengeFromClientDataJSON(clientDataJSON: string): string | null {
  try {
    const clientData = JSON.parse(isoBase64URL.toUTF8String(clientDataJSON)) as { challenge?: unknown };
    return typeof clientData.challenge === "string" && clientData.challenge.length > 0
      ? clientData.challenge
      : null;
  } catch {
    return null;
  }
}

/** Stable single-owner user handle; this app has no per-user accounts. */
export const PASSKEY_USER_ID: Uint8Array<ArrayBuffer> = Uint8Array.from(new TextEncoder().encode("personal-os-owner"));
