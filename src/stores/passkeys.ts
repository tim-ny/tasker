import { defineStore } from "pinia";
import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import type { PasskeyDto } from "../../shared/schemas/auth";
import { ApiError, api } from "@/lib/api";

/** Passkey registration, listing, renaming and revocation (spec §3 Phase 5). */
export const usePasskeysStore = defineStore("passkeys", {
  state: () => ({
    items: [] as PasskeyDto[],
    loading: false,
    busy: false,
    error: null as string | null,
    loaded: false,
  }),
  actions: {
    async load(force = false) {
      if (this.loaded && !force) return;
      this.loading = true;
      this.error = null;
      try {
        const { passkeys } = await api.get<{ passkeys: PasskeyDto[] }>("/api/passkeys");
        this.items = passkeys;
        this.loaded = true;
      } catch (e) {
        this.error = messageFrom(e, "Could not load passkeys.");
        throw e;
      } finally {
        this.loading = false;
      }
    },

    async register(rawName?: string) {
      if (this.busy) return;
      this.busy = true;
      this.error = null;
      const name = (rawName?.trim() || `Passkey ${this.items.length + 1}`).slice(0, 100);
      try {
        if (!browserSupportsWebAuthn()) {
          throw new ApiError("passkeys_unsupported", "This browser does not support passkeys.", 0);
        }

        const optionsJSON = await api.post<PublicKeyCredentialCreationOptionsJSON>(
          "/api/passkeys/registration/options",
          {},
        );
        const response = await startRegistration({ optionsJSON });
        const { passkey } = await api.post<{ passkey: PasskeyDto }>(
          "/api/passkeys/registration/verify",
          { name, response },
        );
        this.items = [...this.items, passkey];
        this.loaded = true;
      } catch (e) {
        this.error = registrationErrorMessage(e);
        throw e;
      } finally {
        this.busy = false;
      }
    },

    async rename(id: string, rawName: string) {
      const name = rawName.trim();
      if (!name) throw new ApiError("invalid_request", "Enter a passkey name.", 400);
      this.busy = true;
      this.error = null;
      try {
        const { passkey } = await api.patch<{ passkey: PasskeyDto }>(`/api/passkeys/${id}`, { name });
        this.items = this.items.map((item) => (item.id === id ? passkey : item));
      } catch (e) {
        this.error = messageFrom(e, "Could not rename the passkey.");
        throw e;
      } finally {
        this.busy = false;
      }
    },

    async revoke(id: string) {
      this.busy = true;
      this.error = null;
      try {
        await api.del(`/api/passkeys/${id}`);
        this.items = this.items.filter((item) => item.id !== id);
      } catch (e) {
        this.error = messageFrom(e, "Could not revoke the passkey.");
        throw e;
      } finally {
        this.busy = false;
      }
    },
  },
});

function messageFrom(e: unknown, fallback: string): string {
  if (e instanceof ApiError || e instanceof Error) return e.message;
  return fallback;
}

function registrationErrorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) {
    if (e.name === "NotAllowedError") return "Passkey registration was cancelled or timed out.";
    if (e.name === "InvalidStateError") return "This passkey is already registered.";
    if (e.name === "NotSupportedError" || e.name === "SecurityError") {
      return "Passkeys are not available in this browser or on this connection.";
    }
  }
  return "Could not register a passkey.";
}
