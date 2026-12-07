<script setup lang="ts">
import { computed, onMounted } from "vue";
import TaskList from "@/components/TaskList.vue";
import { useTasksStore } from "@/stores/tasks";
import { formatDayKey, localDateKey, parseLocalDate } from "@/lib/date";
import type { TaskDto } from "../../shared/schemas/tasks";

/**
 * Upcoming: future work grouped by day. The server sorts by due/scheduled;
 * grouping is pure client-side presentation over the local calendar dates.
 */
const tasks = useTasksStore();

const list = computed(() => tasks.lists.upcoming ?? []);
const loading = computed(() => Boolean(tasks.loading.upcoming) && list.value.length === 0);

interface DayGroup {
  key: string;
  label: string;
  items: TaskDto[];
}

/** Anchor date per task: due instant in local time, else the scheduled day. */
function anchorKey(task: TaskDto): string {
  if (task.dueAt) return localDateKey(new Date(task.dueAt));
  if (task.scheduledFor) {
    const parsed = parseLocalDate(task.scheduledFor);
    return parsed ? localDateKey(parsed) : task.scheduledFor;
  }
  return "9999-99-99"; // no date — pinned to the bottom
}

const groups = computed<DayGroup[]>(() => {
  const byKey = new Map<string, DayGroup>();
  for (const task of list.value) {
    const key = anchorKey(task);
    let group = byKey.get(key);
    if (!group) {
      group = { key, label: key === "9999-99-99" ? "No date" : formatDayKey(key), items: [] };
      byKey.set(key, group);
    }
    group.items.push(task);
  }
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
});

onMounted(() => {
  void tasks.load("upcoming");
});
</script>

<template>
  <div class="mx-auto w-full max-w-3xl space-y-5 px-4 py-5 sm:px-6 lg:px-8">
    <div class="flex items-baseline justify-between gap-3">
      <h1 class="hidden text-2xl font-semibold tracking-tight lg:block">Upcoming</h1>
      <span class="tabular-nums text-sm text-muted">{{ list.length }} scheduled</span>
    </div>

    <div v-if="groups.length > 0" class="space-y-5">
      <section v-for="group in groups" :key="group.key" class="space-y-2">
        <h2 class="px-1 text-xs font-semibold uppercase tracking-wide text-muted">
          {{ group.label }}
        </h2>
        <TaskList
          :tasks="group.items"
          @select="tasks.openDetail($event.id)"
        />
      </section>
    </div>

    <TaskList
      v-else
      :tasks="[]"
      :loading="loading"
      empty-icon="i-tabler-calendar-month"
      empty-title="Nothing upcoming"
      empty-hint="Tasks with a due date or scheduled day in the future are grouped here."
      @select="tasks.openDetail($event.id)"
    />
  </div>
</template>
