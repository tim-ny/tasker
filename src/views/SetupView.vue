<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { useAuthStore } from "@/stores/auth";

/**
 * First-run setup (spec §3): sets the initial PIN with the SETUP_TOKEN
 * secret. The API disables itself once a PIN exists.
 */
const router = useRouter();
const auth = useAuthStore();

const setupToken = ref("");
const pin = ref("");
const confirmPin = ref("");
const localError = ref<string | null>(null);

async function submit() {
  localError.value = null;
  if (pin.value.length < 6) {
    localError.value = "The PIN must be at least 6 characters.";
    return;
  }
  if (pin.value !== confirmPin.value) {
    localError.value = "The PINs do not match.";
    return;
  }
  try {
    await auth.setup(setupToken.value, pin.value);
    router.push({ name: "today" });
  } catch {
    if (auth.status === "anonymous") {
      // Setup already completed elsewhere (409) — send the user to login.
      router.push({ name: "login" });
    }
  }
}
</script>

<template>
  <div class="flex min-h-dvh items-center justify-center bg-muted px-4 py-10">
    <div class="w-full max-w-sm rounded-xl border border-default bg-default p-6 shadow-sm">
      <div class="mb-6 space-y-1 text-center">
        <h1 class="text-xl font-semibold">tasker</h1>
        <p class="text-sm text-muted">First-run setup — choose the PIN that unlocks this app.</p>
      </div>

      <UForm class="space-y-4" @submit="submit">
        <UAlert v-if="auth.error || localError" color="error" variant="subtle" :title="auth.error ?? localError ?? ''" />

        <UFormField label="Setup token">
          <UInput
            v-model="setupToken"
            type="password"
            class="w-full"
            autocomplete="off"
            placeholder="From .setup-token.txt"
            required
          />
        </UFormField>

        <UFormField label="PIN">
          <UInput
            v-model="pin"
            type="password"
            class="w-full"
            autocomplete="new-password"
            placeholder="At least 6 characters"
            required
          />
        </UFormField>

        <UFormField label="Confirm PIN">
          <UInput
            v-model="confirmPin"
            type="password"
            class="w-full"
            autocomplete="new-password"
            placeholder="Repeat the PIN"
            required
          />
        </UFormField>

        <UButton type="submit" label="Set up & unlock" block :loading="auth.busy" />
      </UForm>
    </div>
  </div>
</template>
