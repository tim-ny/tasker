<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import TaskList from "@/components/TaskList.vue";
import { useTasksStore } from "@/stores/tasks";

/** Inbox: the capture bucket — tasks with no project (spec §4). */
const tasks = useTasksStore();
const toast = useToast();

const list = computed(() => tasks.lists.inbox ?? []);
const loading = computed(() => Boolean(tasks.loading.inbox) && list.value.length === 0);

const capture = ref("");
const busy = ref(false);

onMounted(() => {
  void tasks.load("inbox");
});

async function submit() {
  const title = capture.value.trim();
  if (!title || busy.value) return;
  busy.value = true;
  try {
    await tasks.create({ title });
    capture.value = "";
    toast.add({ title: "Task added.", color: "success" });
  } catch (e) {
    toast.add({
      title: e instanceof Error ? e.message : "Could not add the task.",
      color: "error",
    });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="mx-auto w-full max-w-7xl space-y-4 px-4 py-5 sm:px-6 lg:px-8">
    <div class="flex items-baseline justify-between gap-3">
      <h1 class="hidden text-2xl font-semibold tracking-tight lg:block">Inbox</h1>
      <span class="tabular-nums text-sm text-muted">{{ list.length }} open</span>
    </div>

    <!-- Inline capture: the Inbox is where quick thoughts land -->
    <UForm class="flex gap-2" @submit="submit">
      <UInput
        v-model="capture"
        class="flex-1"
        placeholder="Add to Inbox — Enter to save"
        :loading="busy"
      />
      <UButton type="submit" label="Add" :loading="busy" :disabled="!capture.trim()" />
    </UForm>

    <TaskList
      :tasks="list"
      :loading="loading"
      view-key="inbox"
      empty-icon="i-tabler-inbox"
      empty-title="Your inbox is empty"
      empty-hint="Tasks without a project land here — capture first, organize later."
      @select="tasks.openDetail($event.id)"
    />
  </div>
</template>
