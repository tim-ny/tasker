<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import PasskeyManager from "@/components/PasskeyManager.vue";
import { useAuthStore } from "@/stores/auth";
import { setTheme, themeMode } from "@/lib/theme";

const router = useRouter();
const auth = useAuthStore();
const showLogoutConfirm = ref(false);
const loggingOut = ref(false);

const modes = [
  { id: "system", label: "System", icon: "i-tabler-device-desktop" },
  { id: "light", label: "Light", icon: "i-tabler-sun" },
  { id: "dark", label: "Dark", icon: "i-tabler-moon" },
] as const;

async function logout() {
  if (loggingOut.value) return;
  loggingOut.value = true;
  try {
    await auth.logout();
    showLogoutConfirm.value = false;
    await router.push({ name: "login" });
  } finally {
    loggingOut.value = false;
  }
}
</script>

<template>
  <div class="w-full space-y-8 px-4 py-8 lg:px-8">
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
        color="error"
        variant="solid"
        icon="i-tabler-logout"
        @click="showLogoutConfirm = true"
      />
    </section>

    <ResponsiveModal
      v-model:open="showLogoutConfirm"
      title="Log out?"
      description="Are you sure you want to log out? You’ll need to sign in again."
      :dismissible="false"
    >
      <template #body>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            :disabled="loggingOut"
            @click="showLogoutConfirm = false"
          />
          <UButton
            color="error"
            variant="solid"
            icon="i-tabler-logout"
            label="Log out"
            :loading="loggingOut"
            @click="logout()"
          />
        </div>
      </template>
    </ResponsiveModal>
  </div>
</template>
