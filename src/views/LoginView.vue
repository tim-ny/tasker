<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { useAuthStore } from "@/stores/auth";

/** PIN login (spec §3): one field, one generic error for every failure. */
const router = useRouter();
const auth = useAuthStore();

const pin = ref("");

function onPinInput(value: string | number | null) {
  pin.value = String(value ?? "").replace(/\D/g, "");
}

async function submit() {
  if (!pin.value || auth.busy) return;
  try {
    await auth.login(pin.value);
    router.push({ name: "today" });
  } catch {
    // Error message lives in the store and renders above the field.
    pin.value = "";
  }
}

async function submitPasskey() {
  if (auth.busy) return;
  try {
    await auth.loginWithPasskey();
    router.push({ name: "today" });
  } catch {
    // Error message lives in the store and renders above the field.
  }
}
</script>

<template>
  <div class="flex min-h-dvh items-center justify-center bg-muted px-4 py-10">
    <UForm class="w-full max-w-sm space-y-5 rounded-xl border border-default bg-default p-6" @submit="submit">
      <div class="space-y-1 text-center">
        <h1 class="text-xl font-semibold tracking-tight">tasker</h1>
        <p class="text-sm text-muted">Enter your PIN or use a passkey to unlock.</p>
      </div>

      <UAlert v-if="auth.error" color="error" variant="subtle" :title="auth.error" />

      <UFormField label="PIN">
        <UInput
          :model-value="pin"
          type="password"
          class="w-full"
          inputmode="numeric"
          pattern="[0-9]*"
          autocomplete="current-password"
          placeholder="••••"
          autofocus
          @update:model-value="onPinInput"
        />
      </UFormField>

      <UButton type="submit" label="Unlock" block :loading="auth.busy" :disabled="!pin" />

      <USeparator label="or" />

      <UButton
        type="button"
        label="Use a passkey"
        icon="i-tabler-fingerprint"
        color="neutral"
        variant="subtle"
        block
        :loading="auth.busy"
        @click="submitPasskey"
      />
    </UForm>
  </div>
</template>
