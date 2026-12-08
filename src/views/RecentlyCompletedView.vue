<script setup lang="ts">
import { computed, onMounted } from "vue";
import TaskList from "@/components/TaskList.vue";
import { useTasksStore } from "@/stores/tasks";

/** Recently completed across Inbox + projects; no Kanban needed for read-only history. */
const tasks = useTasksStore();

const list = computed(() => tasks.lists.completed ?? []);
const loading = computed(() => Boolean(tasks.loading.completed) && list.value.length === 0);

onMounted(() => {
  void tasks.load("completed");
});
</script>

<template>
  <div class="w-full space-y-4 px-4 py-5 sm:px-6 lg:px-8">
    <div class="flex items-baseline justify-between gap-3">
      <h1 class="hidden text-2xl font-semibold tracking-tight lg:block">Recently completed</h1>
      <span class="tabular-nums text-sm text-muted">{{ list.length }} shown</span>
    </div>

    <TaskList
      :tasks="list"
      :loading="loading"
      empty-icon="i-tabler-check"
      empty-title="Nothing completed yet"
      empty-hint="Completed tasks from Inbox + projects will show up here."
      @select="tasks.openDetail($event.id)"
    />
  </div>
</template>
