<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";

/** Nuxt UI responsive modal: bottom sheet on mobile, centered modal on desktop. */
defineProps<{
  title?: string;
  description?: string;
  dismissible?: boolean;
  contentClass?: string;
}>();

const open = defineModel<boolean>("open", { required: true });
const isMobile = useMediaQuery("(max-width: 639px)");
</script>

<template>
  <UDrawer
    v-if="isMobile"
    v-model:open="open"
    direction="bottom"
    :title="title"
    :description="description"
    :dismissible="true"
    :close="true"
    :ui="{ content: contentClass }"
  >
    <template #body>
      <div class="max-h-[80dvh] overflow-y-auto pb-[env(safe-area-inset-bottom)]">
        <slot name="body" />
      </div>
    </template>
  </UDrawer>

  <UModal
    v-else
    v-model:open="open"
    :title="title"
    :description="description"
    :dismissible="dismissible ?? true"
    :ui="{ content: contentClass }"
  >
    <template #body>
      <slot name="body" />
    </template>
  </UModal>
</template>
