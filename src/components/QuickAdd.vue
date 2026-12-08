<script setup lang="ts">
import { ref, watch } from "vue";
import { useTasksStore } from "@/stores/tasks";

/**
 * Quick capture (spec §7): title in, task out. The dialog stays open after
 * each add so several items can be captured in a row; `n` opens it anywhere.
 */
const tasks = useTasksStore();
const toast = useToast();

const title = ref("");
const busy = ref(false);
const localError = ref<string | null>(null);

const open = defineModel<boolean>("open", { required: true });

watch(open, (isOpen) => {
  if (isOpen) {
    title.value = "";
    localError.value = null;
  }
});

async function submit() {
  const value = title.value.trim();
  if (!value || busy.value) return;
  busy.value = true;
  localError.value = null;
  try {
    await tasks.create({ title: value });
    title.value = "";
    toast.add({ title: "Task added.", color: "success" });
  } catch (e) {
    localError.value = e instanceof Error ? e.message : "Could not reach the server.";
    toast.add({ title: localError.value, color: "error" });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <ResponsiveModal
    v-model:open="open"
    title="Quick capture"
    description="Tasks without a project land in your Inbox."
    :dismissible="false"
  >
    <template #body>
      <UForm class="space-y-4" @submit="submit">
        <UInput
          v-model="title"
          class="w-full"
          size="xl"
          placeholder="What needs doing?"
          autofocus
          :loading="busy"
        />
        <p v-if="localError" class="text-sm text-error">{{ localError }}</p>
        <div class="flex items-center justify-between gap-3">
          <p class="text-xs text-dimmed">Enter to add · stays open for the next one</p>
          <UButton type="submit" label="Add task" :loading="busy" :disabled="!title.trim()" />
        </div>
      </UForm>
    </template>
  </ResponsiveModal>
</template>
