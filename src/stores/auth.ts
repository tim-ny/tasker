import { defineStore } from "pinia";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { ApiError, api } from "@/lib/api";
import { clearPrivateDataCaches } from "@/lib/pwa";

/**
 * Session state for the single owner (spec §3).
 * Bootstrap order: first-run check (/api/setup/status), then session check.
 */

export type AuthStatus = "unknown" | "needs-setup" | "anonymous" | "authenticated";

export const useAuthStore = defineStore("auth", {
  state: () => ({
    /** unknown until bootstrap() has checked setup + session. */
    status: "unknown" as AuthStatus,
    busy: false,
    /** Last auth error message, shown by the login/setup forms. */
    error: null as string | null,
  }),
  actions: {
    async bootstrap() {
      if (this.status !== "unknown") return;
      try {
        const { needsSetup } = await api.get<{ needsSetup: boolean }>("/api/setup/status");
        if (needsSetup) {
          this.status = "needs-setup";
          return;
        }
        const { authenticated } = await api.get<{ authenticated: boolean }>("/api/auth/session");
        this.status = authenticated ? "authenticated" : "anonymous";
      } catch {
        // API unreachable — land on login; a real attempt will surface the error.
        this.status = "anonymous";
      }
    },

    async login(pin: string) {
      this.busy = true;
      this.error = null;
      try {
        await api.post("/api/auth/login", { pin });
        this.status = "authenticated";
      } catch (e) {
        this.error = e instanceof ApiError ? e.message : "Could not reach the server.";
        throw e;
      } finally {
        this.busy = false;
      }
    },

    async loginWithPasskey() {
      this.busy = true;
      this.error = null;
      try {
        if (!browserSupportsWebAuthn()) {
          throw new ApiError("passkeys_unsupported", "This browser does not support passkeys.", 0);
        }
        const optionsJSON = await api.post<PublicKeyCredentialRequestOptionsJSON>("/api/auth/passkeys/options");
        const response = await startAuthentication({ optionsJSON });
        await api.post("/api/auth/passkeys/verify", response);
        this.status = "authenticated";
      } catch (e) {
        this.error = passkeyErrorMessage(e, "Could not sign in with a passkey.");
        throw e;
      } finally {
        this.busy = false;
      }
    },

    async setup(setupToken: string, pin: string) {
      this.busy = true;
      this.error = null;
      try {
        await api.post("/api/setup", { setupToken, pin });
        // Setup opens a session directly (worker/routes/setup.ts)
        this.status = "authenticated";
      } catch (e) {
        this.error = e instanceof ApiError ? e.message : "Could not reach the server.";
        if (e instanceof ApiError && e.status === 409) {
          // Someone else already completed setup — send the UI to login.
          this.status = "anonymous";
        }
        throw e;
      } finally {
        this.busy = false;
      }
    },

    async logout() {
      try {
        await api.post("/api/auth/logout");
      } catch {
        // Session may already be gone server-side; the cookie is cleared regardless.
      }
      clearPrivateDataCaches();
      this.status = "anonymous";
      this.error = null;
    },
  },
});

function passkeyErrorMessage(e: unknown, fallback: string): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) {
    if (e.name === "NotAllowedError") return "Passkey sign-in was cancelled or timed out.";
    if (e.name === "NotSupportedError" || e.name === "SecurityError") {
      return "Passkeys are not available in this browser or on this connection.";
    }
  }
  return fallback;
}
