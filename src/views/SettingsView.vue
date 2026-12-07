<script setup lang="ts">
import { useRouter } from "vue-router";
import PasskeyManager from "@/components/PasskeyManager.vue";
import { useAuthStore } from "@/stores/auth";
import { setTheme, themeMode } from "@/lib/theme";

const router = useRouter();
const auth = useAuthStore();

const modes = [
  { id: "system", label: "System", icon: "i-tabler-device-desktop" },
  { id: "light", label: "Light", icon: "i-tabler-sun" },
  { id: "dark", label: "Dark", icon: "i-tabler-moon" },
] as const;

async function logout() {
  await auth.logout();
  router.push({ name: "login" });
}
</script>

<template>
  <div class="mx-auto w-full max-w-2xl space-y-8 px-4 py-8 lg:px-8">
    <h1 class="hidden text-2xl font-semibold tracking-tight lg:block">Settings</h1>

    <section class="space-y-3">
      <div>
        <h2 class="text-sm font-medium text-highlighted">Appearance</h2>
        <p class="text-sm text-muted">Follows your system preference by default.</p>
      </div>
      <UFieldGroup>
        <UButton
          v-for="m in modes"
          :key="m.id"
          type="button"
          color="neutral"
          :variant="themeMode === m.id ? 'soft' : 'ghost'"
          :icon="m.icon"
          :label="m.label"
          @click="setTheme(m.id)"
        />
      </UFieldGroup>
    </section>

    <PasskeyManager />

    <section class="space-y-3">
      <div>
        <h2 class="text-sm font-medium text-highlighted">Account</h2>
        <p class="text-sm text-muted">This instance has a single owner: you.</p>
      </div>
      <UButton
        label="Log out"
        color="neutral"
        variant="soft"
        icon="i-tabler-logout"
        :loading="auth.busy"
        @click="logout()"
      />
    </section>
  </div>
</template>
