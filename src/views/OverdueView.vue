<script setup lang="ts">
import { computed, onMounted } from "vue";
import TaskList from "@/components/TaskList.vue";
import { useTasksStore } from "@/stores/tasks";

/** Overdue: anything due before the start of the local day (spec §5). */
const tasks = useTasksStore();

const list = computed(() => tasks.lists.overdue ?? []);
const loading = computed(() => Boolean(tasks.loading.overdue) && list.value.length === 0);

onMounted(() => {
  void tasks.load("overdue");
});
</script>

<template>
  <div class="mx-auto w-full max-w-7xl space-y-4 px-4 py-5 sm:px-6 lg:px-8">
    <div class="flex items-baseline justify-between gap-3">
      <h1 class="hidden text-2xl font-semibold tracking-tight lg:block">Overdue</h1>
      <span v-if="list.length > 0" class="tabular-nums text-sm text-error">{{ list.length }} past due</span>
    </div>

    <TaskList
      :tasks="list"
      :loading="loading"
      view-key="overdue"
      empty-icon="i-tabler-alert-circle"
      empty-title="Nothing overdue"
      empty-hint="Past-due tasks appear here until they are done or rescheduled."
      @select="tasks.openDetail($event.id)"
    />
  </div>
</template>
