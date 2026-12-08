import { Hono } from "hono";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import type { PasskeyDto } from "../../shared/schemas/auth";
import {
  passkeyAuthenticationVerificationSchema,
  passkeyRegistrationOptionsSchema,
  passkeyRegistrationVerificationSchema,
  passkeyRenameSchema,
} from "../../shared/schemas/auth";
import { transaction, withDatabase, type Db } from "../db/client";
import { authConfig, authEvents, passkeys, webauthnChallenges, type AuthEventType } from "../db/schema";
import type { Env } from "../env";
import { apiError } from "../lib/http";
import {
  PASSKEY_CHALLENGE_TTL_MS,
  PASSKEY_USER_ID,
  challengeFromClientDataJSON,
  getWebAuthnConfig,
  type WebAuthnPurpose,
} from "../lib/passkeys";
import { SESSION_TTL_MS, generateSessionToken, hashSessionToken } from "../lib/session";
import type { AuthVariables } from "../middleware/auth";
import { createSession, setSessionCookie } from "./session-helpers";

type Ctx = { Bindings: Env; Variables: AuthVariables };

const INVALID_PASSKEY = "Passkey verification failed.";
const PASSKEY_REGISTRATION_FAILED = "Passkey registration failed.";

// ── Protected passkey management + registration ──────────────────────────────

export const passkeyRoutes = new Hono<Ctx>()
  .get("/", async (c) => {
    const rows = await withDatabase(c.env, async (db) => {
      return db.select().from(passkeys).where(isNull(passkeys.revokedAt)).orderBy(passkeys.createdAt);
    });
    const result: PasskeyDto[] = rows.map(toPasskeyDto);
    return c.json({ passkeys: result });
  })

  .patch("/:id", async (c) => {
    const id = await uuidParam(c.req.param("id"));
    if (!id) return c.json(apiError("invalid_request", "Invalid passkey id."), 400);

    const parsed = passkeyRenameSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(apiError("invalid_request", "Enter a passkey name."), 400);

    const rows = await withDatabase(c.env, async (db) => {
      return db
        .update(passkeys)
        .set({ name: parsed.data.name })
        .where(and(eq(passkeys.id, id), isNull(passkeys.revokedAt)))
        .returning();
    });
    const row = rows[0];
    if (!row) return c.json(apiError("not_found", "Passkey not found."), 404);
    return c.json({ passkey: toPasskeyDto(row) });
  })

  .delete("/:id", async (c) => {
    const id = await uuidParam(c.req.param("id"));
    if (!id) return c.json(apiError("invalid_request", "Invalid passkey id."), 400);
    const meta = requestMeta(c);

    const result = await withDatabase(c.env, async (db) => {
      return transaction(db, async (tx) => {
        const targetRows = await tx.select().from(passkeys).where(eq(passkeys.id, id)).limit(1);
        const target = targetRows[0];
        if (!target || target.revokedAt) return "not_found" as const;

        const configRows = await tx.select({ pinEnabled: authConfig.pinEnabled }).from(authConfig).where(eq(authConfig.id, 1)).limit(1);
        const pinEnabled = configRows[0]?.pinEnabled ?? true;
        if (!pinEnabled) {
          const active = await tx.select({ id: passkeys.id }).from(passkeys).where(isNull(passkeys.revokedAt));
          if (active.length <= 1) return "last_login_method" as const;
        }

        await tx.update(passkeys).set({ revokedAt: new Date() }).where(eq(passkeys.id, id));
        await tx.insert(authEvents).values({ eventType: "passkey_revoked", success: true, ...meta });
        return "revoked" as const;
      });
    });

    if (result === "not_found") return c.json(apiError("not_found", "Passkey not found."), 404);
    if (result === "last_login_method") {
      return c.json(apiError("last_login_method", "Keep at least one login method enabled."), 409);
    }

    return c.json({ ok: true });
  })

  .post("/registration/options", async (c) => {
    const session = c.get("session");
    const rawBody = await c.req.json().catch(() => null);
    const parsed = passkeyRegistrationOptionsSchema.safeParse(rawBody ?? {});
    if (!parsed.success) return c.json(apiError("invalid_request", "Invalid request body."), 400);

    const config = getWebAuthnConfig(c.env);
    const existing = await withDatabase(c.env, async (db) => {
      return db
        .select({ credentialId: passkeys.credentialId, transports: passkeys.transports })
        .from(passkeys)
        .where(isNull(passkeys.revokedAt));
    });

    if (existing.length === 0 && session.method !== "pin") {
      return c.json(apiError("pin_required", "Sign in with your PIN to register the first passkey."), 403);
    }

    const options = await generateRegistrationOptions({
      rpName: config.rpName,
      rpID: config.rpID,
      userName: "owner",
      userDisplayName: "Owner",
      userID: PASSKEY_USER_ID,
      attestationType: "none",
      excludeCredentials: existing.map((passkey) => ({
        id: passkey.credentialId,
        transports: (passkey.transports ?? undefined) as string[] | undefined,
      })),
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "required",
      },
    });

    await storeChallenge(c.env, options.challenge, "registration");
    return c.json(options);
  })

  .post("/registration/verify", async (c) => {
    const session = c.get("session");
    const meta = requestMeta(c);
    const parsed = passkeyRegistrationVerificationSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(apiError("invalid_request", "Invalid passkey response."), 400);

    const registrationResponse = parsed.data.response as Partial<RegistrationResponseJSON>;
    const clientDataJSON = registrationResponse.response?.clientDataJSON;
    const challenge = typeof clientDataJSON === "string" ? challengeFromClientDataJSON(clientDataJSON) : null;
    if (!challenge || !(await consumeChallenge(c.env, challenge, "registration"))) {
      return registrationFailed(c.env, meta, 400);
    }

    const config = getWebAuthnConfig(c.env);
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: registrationResponse as RegistrationResponseJSON,
        expectedChallenge: challenge,
        expectedOrigin: config.origin,
        expectedRPID: config.rpID,
        requireUserVerification: true,
      });
    } catch {
      return registrationFailed(c.env, meta, 400);
    }

    if (!verification.verified || !verification.registrationInfo) {
      return registrationFailed(c.env, meta, 400);
    }

    const info = verification.registrationInfo;
    const credential = info.credential;
    const name = parsed.data.name ?? "Passkey";

    const inserted = await withDatabase(c.env, async (db) => {
      return transaction(db, async (tx) => {
        const active = await tx.select({ id: passkeys.id }).from(passkeys).where(isNull(passkeys.revokedAt));
        if (active.length === 0 && session.method !== "pin") return null;

        const duplicate = await tx.select({ id: passkeys.id }).from(passkeys).where(eq(passkeys.credentialId, credential.id)).limit(1);
        if (duplicate.length > 0) return null;

        const rows = await tx
          .insert(passkeys)
          .values({
            name,
            credentialId: credential.id,
            publicKey: isoBase64URL.fromBuffer(credential.publicKey),
            signCount: credential.counter,
            transports: credential.transports ?? null,
            aaguid: info.aaguid || null,
            deviceType: info.credentialDeviceType,
            backedUp: info.credentialBackedUp,
          })
          .returning();

        const insertedPasskey = rows[0];
        if (!insertedPasskey) return null;
        await tx.insert(authEvents).values({ eventType: "passkey_registered", success: true, ...meta });
        return insertedPasskey;
      });
    });

    if (!inserted) return registrationFailed(c.env, meta, 409);
    return c.json({ verified: true, passkey: toPasskeyDto(inserted) }, 201);
  });

// ── Public passkey authentication ───────────────────────────────────────────

export const passkeyAuthenticationRoutes = new Hono<Ctx>()
  .post("/options", async (c) => {
    const config = getWebAuthnConfig(c.env);
    const active = await withDatabase(c.env, async (db) => {
      return db
        .select({ credentialId: passkeys.credentialId, transports: passkeys.transports })
        .from(passkeys)
        .where(isNull(passkeys.revokedAt));
    });

    const options = await generateAuthenticationOptions({
      rpID: config.rpID,
      userVerification: "required",
      allowCredentials: active.map((passkey) => ({
        id: passkey.credentialId,
        transports: (passkey.transports ?? undefined) as string[] | undefined,
      })),
    });

    await storeChallenge(c.env, options.challenge, "authentication");
    return c.json(options);
  })

  .post("/verify", async (c) => {
    const meta = requestMeta(c);
    const parsed = passkeyAuthenticationVerificationSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return passkeyLoginFailed(c.env, meta);

    const response = parsed.data as unknown as AuthenticationResponseJSON;
    const credentialId = typeof response.id === "string" ? response.id : "";
    const responseDetail: Record<string, unknown> = isRecord(response.response)
      ? response.response as Record<string, unknown>
      : {};
    const clientDataJSON = typeof responseDetail.clientDataJSON === "string" ? responseDetail.clientDataJSON : "";
    const challenge = clientDataJSON ? challengeFromClientDataJSON(clientDataJSON) : null;
    if (!credentialId || !challenge) return passkeyLoginFailed(c.env, meta);

    // Atomically consume first: a challenge can never be replayed, even if
    // verification fails or two requests race.
    if (!(await consumeChallenge(c.env, challenge, "authentication"))) {
      return passkeyLoginFailed(c.env, meta);
    }

    const passkey = await withDatabase(c.env, async (db) => {
      const rows = await db
        .select()
        .from(passkeys)
        .where(and(eq(passkeys.credentialId, credentialId), isNull(passkeys.revokedAt)))
        .limit(1);
      return rows[0] ?? null;
    });
    if (!passkey) return passkeyLoginFailed(c.env, meta);

    const config = getWebAuthnConfig(c.env);
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: config.origin,
        expectedRPID: config.rpID,
        credential: {
          id: passkey.credentialId,
          publicKey: isoBase64URL.toBuffer(passkey.publicKey),
          counter: Number(passkey.signCount ?? 0),
          transports: (passkey.transports ?? undefined) as string[] | undefined,
        },
        requireUserVerification: true,
      });
    } catch {
      return passkeyLoginFailed(c.env, meta);
    }

    if (!verification.verified) return passkeyLoginFailed(c.env, meta);

    const now = new Date();
    const token = generateSessionToken();
    const tokenHash = await hashSessionToken(token);
    const expiresAt = await withDatabase(c.env, async (db) => {
      return transaction(db, async (tx) => {
        await tx
          .update(passkeys)
          .set({ signCount: verification.authenticationInfo.newCounter, lastUsedAt: now })
          .where(eq(passkeys.id, passkey.id));
        await tx
          .update(authConfig)
          .set({ failedAttempts: 0, lockedUntil: null, lastLoginAt: now, updatedAt: now })
          .where(eq(authConfig.id, 1));
        await tx.insert(authEvents).values({ eventType: "passkey_login", success: true, ...meta });
        return createSession(tx, {
          tokenHash,
          method: "passkey",
          passkeyId: passkey.id,
          userAgent: meta.userAgent,
          ipAddress: meta.ipAddress,
          expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
        });
      });
    });

    setSessionCookie(c, token, expiresAt);
    return c.json({ ok: true, verified: true });
  });

// ── Helpers ─────────────────────────────────────────────────────────────────

function toPasskeyDto(row: typeof passkeys.$inferSelect): PasskeyDto {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    deviceType: row.deviceType,
    backedUp: row.backedUp,
  };
}

async function storeChallenge(env: Env, challenge: string, purpose: WebAuthnPurpose): Promise<void> {
  await withDatabase(env, async (db: Db) => {
    const now = new Date();
    await db.delete(webauthnChallenges).where(lt(webauthnChallenges.expiresAt, now));
    await db.insert(webauthnChallenges).values({
      challenge,
      purpose,
      expiresAt: new Date(now.getTime() + PASSKEY_CHALLENGE_TTL_MS),
    });
  });
}

async function consumeChallenge(env: Env, challenge: string, purpose: WebAuthnPurpose): Promise<boolean> {
  return withDatabase(env, async (db) => {
    const rows = await db
      .delete(webauthnChallenges)
      .where(
        and(
          eq(webauthnChallenges.challenge, challenge),
          eq(webauthnChallenges.purpose, purpose),
          gt(webauthnChallenges.expiresAt, new Date()),
        ),
      )
      .returning({ id: webauthnChallenges.id });
    return rows.length === 1;
  });
}

async function registrationFailed(
  env: Env,
  meta: { userAgent: string | null; ipAddress: string | null },
  status: 400 | 409,
) {
  await insertAuthEvent(env, "passkey_registered", false, meta);
  return new Response(JSON.stringify(apiError("invalid_passkey", PASSKEY_REGISTRATION_FAILED)), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function passkeyLoginFailed(env: Env, meta: { userAgent: string | null; ipAddress: string | null }) {
  await insertAuthEvent(env, "passkey_login", false, meta);
  return new Response(JSON.stringify(apiError("invalid_credentials", INVALID_PASSKEY)), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
}

async function insertAuthEvent(
  env: Env,
  eventType: AuthEventType,
  success: boolean,
  meta: { userAgent: string | null; ipAddress: string | null },
): Promise<void> {
  await withDatabase(env, async (db) => {
    await db.insert(authEvents).values({ eventType, success, ...meta });
  });
}

function requestMeta(c: { req: { header: (name: string) => string | undefined } }) {
  return {
    userAgent: c.req.header("User-Agent") ?? null,
    ipAddress: c.req.header("CF-Connecting-IP") ?? null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function uuidParam(value: string): Promise<string | null> {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null;
}
