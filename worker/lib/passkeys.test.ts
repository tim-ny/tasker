import { describe, expect, it } from "vitest";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import type { Env } from "../env";
import { RouteError } from "./http";
import {
  challengeFromClientDataJSON,
  getWebAuthnConfig,
  parseAllowedOrigins,
} from "./passkeys";

describe("challengeFromClientDataJSON", () => {
  it("reads a base64url-encoded WebAuthn challenge", () => {
    const clientDataJSON = isoBase64URL.fromUTF8String(
      JSON.stringify({ challenge: "one-time-challenge", type: "webauthn.get" }),
    );
    expect(challengeFromClientDataJSON(clientDataJSON)).toBe("one-time-challenge");
  });

  it("returns null for malformed, missing, or non-string challenges", () => {
    expect(challengeFromClientDataJSON("not base64url!")).toBeNull();
    expect(challengeFromClientDataJSON(isoBase64URL.fromUTF8String("{}"))).toBeNull();
    expect(challengeFromClientDataJSON(isoBase64URL.fromUTF8String(JSON.stringify({ challenge: 42 })))).toBeNull();
  });
});

describe("parseAllowedOrigins", () => {
  it("supports one origin or a comma-separated allowlist and trims trailing slashes", () => {
    expect(parseAllowedOrigins("https://example.com/")).toEqual(["https://example.com"]);
    expect(parseAllowedOrigins(" https://example.com/, http://localhost:5173 ,, ")).toEqual([
      "https://example.com",
      "http://localhost:5173",
    ]);
    expect(parseAllowedOrigins(undefined)).toEqual([]);
  });
});

describe("getWebAuthnConfig", () => {
  it("reads relying-party settings from the environment", () => {
    const env = {
      WEBAUTHN_RP_ID: "example.com",
      WEBAUTHN_ORIGIN: "https://example.com",
      WEBAUTHN_RP_NAME: "Owner OS",
    } as Env;
    expect(getWebAuthnConfig(env)).toEqual({
      rpID: "example.com",
      origin: ["https://example.com"],
      rpName: "Owner OS",
    });
  });

  it("requires an RP ID and at least one allowed origin", () => {
    expect(() => getWebAuthnConfig({ WEBAUTHN_RP_ID: "example.com" } as Env)).toThrow(RouteError);
    expect(() => getWebAuthnConfig({ WEBAUTHN_ORIGIN: "https://example.com" } as Env)).toThrow(RouteError);
  });
});
