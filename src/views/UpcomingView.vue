<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import ProjectKanban from "@/components/ProjectKanban.vue";
import TaskList from "@/components/TaskList.vue";
import { formatDayKey, localDateKey, parseLocalDate } from "@/lib/date";
import { useProjectsStore } from "@/stores/projects";
import { useTasksStore } from "@/stores/tasks";
import type { TaskDto, TaskUpdateInput } from "../../shared/schemas/tasks";

/**
 * Upcoming: future work grouped by day in list view, or by workflow status in
 * Kanban view. Grouping is pure client-side presentation over loaded tasks.
 */
const tasks = useTasksStore();
const org = useProjectsStore();
const toast = useToast();

type TaskViewType = "list" | "kanban";
const viewType = ref<TaskViewType>("list");
const viewStorageKey = "tasker:task-view:upcoming";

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

function restoreViewType() {
  let saved = "list";
  try {
    saved = window.localStorage.getItem(viewStorageKey) ?? "list";
  } catch {
    // View selection still works in memory when storage is unavailable.
  }
  viewType.value = saved === "kanban" ? "kanban" : "list";
}

function setViewType(value: TaskViewType) {
  viewType.value = value;
  try {
    window.localStorage.setItem(viewStorageKey, value);
  } catch {
    // Persistence is optional.
  }
}

async function reorderTask(taskId: string, statusId: string | null, index: number) {
  try {
    await tasks.reorder(taskId, { statusId, index });
  } catch {
    toast.add({ title: "Could not reorder the task.", color: "error" });
  }
}

async function moveTask(taskId: string, statusId: string | null) {
  const task = list.value.find((item) => item.id === taskId);
  if (!task || task.statusId === statusId) return;

  const patch: TaskUpdateInput = { statusId };
  if (statusId === null && task.completedAt !== null) patch.completed = false;
  if (statusId !== null && task.completedAt === null) {
    const targetStatus = org.statuses.find((status) => status.id === statusId);
    if (targetStatus?.category === "done") patch.completionDate = localDateKey(new Date());
  }

  try {
    await tasks.patch(taskId, patch);
  } catch {
    toast.add({ title: "Could not move the task.", color: "error" });
  }
}

onMounted(async () => {
  restoreViewType();
  await Promise.all([tasks.load("upcoming"), org.load()]);
});
</script>

<template>
  <div class="mx-auto w-full max-w-7xl space-y-5 px-4 py-5 sm:px-6 lg:px-8">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="hidden text-2xl font-semibold tracking-tight lg:block">Upcoming</h1>
      <div class="flex flex-wrap items-center gap-3">
        <span class="tabular-nums text-sm text-muted">{{ list.length }} scheduled</span>
        <UFieldGroup>
          <UButton
            type="button"
            icon="i-tabler-list"
            label="List"
            :color="viewType === 'list' ? 'primary' : 'neutral'"
            :variant="viewType === 'list' ? 'solid' : 'ghost'"
            :aria-pressed="viewType === 'list'"
            @click="setViewType('list')"
          />
          <UButton
            type="button"
            icon="i-tabler-layout-kanban"
            label="Kanban"
            :color="viewType === 'kanban' ? 'primary' : 'neutral'"
            :variant="viewType === 'kanban' ? 'solid' : 'ghost'"
            :aria-pressed="viewType === 'kanban'"
            @click="setViewType('kanban')"
          />
        </UFieldGroup>
      </div>
    </div>

    <ProjectKanban
      v-if="viewType === 'kanban'"
      :tasks="list"
      :statuses="org.statuses"
      :loading="loading"
      @select="tasks.openDetail($event.id)"
      @move="moveTask"
      @reorder="reorderTask"
    />
    <template v-else>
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
    </template>
  </div>
</template>
