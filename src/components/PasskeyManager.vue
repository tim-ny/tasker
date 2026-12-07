<script setup lang="ts">
import { reactive, watch, onMounted } from "vue";
import { usePasskeysStore } from "@/stores/passkeys";

const passkeys = usePasskeysStore();
const drafts = reactive<Record<string, string>>({});

watch(
  () => passkeys.items,
  (items) => {
    for (const passkey of items) {
      if (drafts[passkey.id] === undefined) drafts[passkey.id] = passkey.name;
    }
    for (const id of Object.keys(drafts)) {
      if (!items.some((passkey) => passkey.id === id)) delete drafts[id];
    }
  },
  { immediate: true, deep: true },
);

onMounted(() => {
  void passkeys.load().catch(() => undefined); // error renders inline
});

async function addPasskey() {
  try {
    await passkeys.register();
  } catch {
    // error renders inline
  }
}

async function saveName(id: string) {
  const name = drafts[id]?.trim() ?? "";
  if (!name) {
    const current = passkeys.items.find((passkey) => passkey.id === id);
    drafts[id] = current?.name ?? "";
    return;
  }
  try {
    await passkeys.rename(id, name);
  } catch {
    // error renders inline; draft can be corrected
  }
}

async function revokePasskey(id: string) {
  try {
    await passkeys.revoke(id);
  } catch {
    // error renders inline
  }
}
</script>

<template>
  <section class="space-y-3">
    <div class="flex items-center justify-between gap-3">
      <div>
        <h2 class="text-sm font-medium text-highlighted">Passkeys</h2>
        <p class="text-sm text-muted">Sign in with Touch ID, Face ID, Windows Hello, or a security key.</p>
      </div>
      <UButton
        type="button"
        label="Add passkey"
        icon="i-tabler-key"
        color="neutral"
        variant="soft"
        :loading="passkeys.busy"
        @click="addPasskey"
      />
    </div>

    <UAlert v-if="passkeys.error" color="error" variant="subtle" :title="passkeys.error" />

    <div v-if="passkeys.loading && !passkeys.loaded" class="space-y-2">
      <USkeleton class="h-12 rounded-lg" />
    </div>

    <ul v-else-if="passkeys.items.length > 0" class="divide-y divide-default rounded-lg border border-default">
      <li v-for="passkey in passkeys.items" :key="passkey.id" class="flex items-center gap-3 p-3">
        <UIcon name="i-tabler-fingerprint" class="size-5 shrink-0 text-dimmed" />
        <UFormField class="min-w-0 flex-1" :name="`passkey-${passkey.id}`">
          <UInput
            v-model="drafts[passkey.id]"
            class="w-full"
            :aria-label="`Rename ${passkey.name}`"
            @blur="saveName(passkey.id)"
            @keydown.enter.prevent="saveName(passkey.id)"
          />
        </UFormField>
        <UBadge v-if="passkey.backedUp" label="Synced" color="neutral" variant="subtle" size="sm" />
        <UButton
          type="button"
          color="error"
          variant="ghost"
          icon="i-tabler-trash"
          aria-label="Revoke passkey"
          :title="`Revoke ${passkey.name}`"
          :loading="passkeys.busy"
          @click="revokePasskey(passkey.id)"
        />
      </li>
    </ul>

    <UEmpty
      v-else
      icon="i-tabler-key"
      title="No passkeys yet"
      description="Add a passkey to sign in without your PIN on devices that support it."
    />
  </section>
</template>
