<script setup lang="ts">
import { computed, onMounted } from "vue";
import TaskList from "@/components/TaskList.vue";
import { useTasksStore } from "@/stores/tasks";

/** Today: due today or scheduled for today (client-computed window, spec §5). */
const tasks = useTasksStore();

const list = computed(() => tasks.lists.today ?? []);
const loading = computed(() => Boolean(tasks.loading.today) && list.value.length === 0);

onMounted(() => {
  void tasks.load("today");
});
</script>

<template>
  <div class="mx-auto w-full max-w-7xl space-y-4 px-4 py-5 sm:px-6 lg:px-8">
    <div class="flex items-baseline justify-between gap-3">
      <h1 class="hidden text-2xl font-semibold tracking-tight lg:block">Today</h1>
      <span class="text-sm text-muted">
        {{ new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }) }}
      </span>
    </div>

    <TaskList
      :tasks="list"
      :loading="loading"
      view-key="today"
      empty-icon="i-tabler-calendar-event"
      empty-title="No tasks for today"
      empty-hint="Tasks due or scheduled for today will show up here."
      @select="tasks.openDetail($event.id)"
    />
  </div>
</template>
