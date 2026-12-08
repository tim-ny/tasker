<script setup lang="ts">
import { computed, ref } from "vue";
import { formatDue } from "@/lib/date";
import type { Priority, StatusCategory, StatusDto, TaskDto } from "../../shared/schemas/tasks";

/** Per-project Kanban board backed by the project's workflow statuses. */
const props = defineProps<{
  tasks: TaskDto[];
  statuses: StatusDto[];
  loading?: boolean;
}>();

const emit = defineEmits<{
  select: [task: TaskDto];
  move: [taskId: string, statusId: string | null];
}>();

const NO_STATUS = "__no_status__";

interface KanbanColumn {
  id: string;
  name: string;
  category: StatusCategory;
  color: string | null;
}

const draggingId = ref<string | null>(null);
const dropTargetId = ref<string | null>(null);

const columns = computed<KanbanColumn[]>(() => {
  const result: KanbanColumn[] = props.statuses.map((status) => ({
    id: status.id,
    name: status.name,
    category: status.category,
    color: status.color,
  }));

  const knownStatusIds = new Set(props.statuses.map((status) => status.id));
  const hasUnplacedTasks = props.tasks.some((task) => task.statusId === null || !knownStatusIds.has(task.statusId));
  const noStatus: KanbanColumn = { id: NO_STATUS, name: "No status", category: "todo", color: null };

  if (hasUnplacedTasks) result.unshift(noStatus);
  if (result.length === 0) result.push(noStatus);
  return result;
});

function tasksFor(columnId: string): TaskDto[] {
  if (columnId === NO_STATUS) {
    const knownStatusIds = new Set(props.statuses.map((status) => status.id));
    return props.tasks.filter((task) => task.statusId === null || !knownStatusIds.has(task.statusId));
  }
  return props.tasks.filter((task) => task.statusId === columnId);
}

function sortedTasks(columnId: string): TaskDto[] {
  return [...tasksFor(columnId)].sort((a, b) => {
    const rank = (a.rank ?? "").localeCompare(b.rank ?? "");
    return rank || a.createdAt.localeCompare(b.createdAt);
  });
}

function statusIdForColumn(columnId: string): string | null {
  return columnId === NO_STATUS ? null : columnId;
}

function onDragStart(event: DragEvent, taskId: string) {
  draggingId.value = taskId;
  if (event.dataTransfer) {
    event.dataTransfer.setData("text/plain", taskId);
    event.dataTransfer.effectAllowed = "move";
  }
}

function onDrop(event: DragEvent, columnId: string) {
  event.preventDefault();
  dropTargetId.value = null;
  const taskId = event.dataTransfer?.getData("text/plain") || draggingId.value;
  draggingId.value = null;
  if (taskId) emit("move", taskId, statusIdForColumn(columnId));
}

function onDragLeave(columnId: string) {
  if (dropTargetId.value === columnId) dropTargetId.value = null;
}

function onDragEnd() {
  draggingId.value = null;
  dropTargetId.value = null;
}

const priorityClasses: Record<Priority, string> = {
  none: "bg-muted text-muted",
  low: "bg-info/10 text-info",
  medium: "bg-primary/10 text-primary",
  high: "bg-warning/15 text-warning",
  urgent: "bg-error/10 text-error",
};

function dueLabel(task: TaskDto): string {
  if (task.dueAt) return formatDue(task.dueAt, task.dueHasTime) ?? "";
  return task.scheduledFor ?? "";
}
</script>

<template>
  <div v-if="loading && tasks.length === 0" class="flex gap-4 overflow-x-auto pb-4">
    <USkeleton v-for="i in 3" :key="i" class="h-72 w-72 shrink-0 rounded-xl" />
  </div>

  <div v-else class="flex snap-x gap-4 overflow-x-auto pb-4">
    <section
      v-for="column in columns"
      :key="column.id"
      class="flex min-h-72 w-72 shrink-0 snap-start flex-col rounded-xl border border-default bg-muted/35 transition-colors sm:w-80"
      :class="dropTargetId === column.id ? 'border-primary bg-primary/5' : ''"
      :aria-label="`${column.name} tasks`"
      @dragenter.prevent="dropTargetId = column.id"
      @dragover.prevent="dropTargetId = column.id"
      @dragleave="onDragLeave(column.id)"
      @drop="onDrop($event, column.id)"
    >
      <header class="flex items-center justify-between gap-3 border-b border-default px-3 py-3">
        <div class="flex min-w-0 items-center gap-2">
          <span
            class="size-2.5 shrink-0 rounded-full"
            :style="{ backgroundColor: column.color ?? '#94A3B8' }"
            aria-hidden="true"
          />
          <h2 class="truncate text-sm font-semibold text-highlighted">{{ column.name }}</h2>
        </div>
        <span class="rounded-full bg-elevated px-2 py-0.5 text-xs tabular-nums text-muted">
          {{ sortedTasks(column.id).length }}
        </span>
      </header>

      <div class="flex flex-1 flex-col gap-2 p-2">
        <button
          v-for="task in sortedTasks(column.id)"
          :key="task.id"
          type="button"
          draggable="true"
          class="group w-full cursor-grab rounded-lg border border-default bg-default p-3 text-left shadow-sm transition-all hover:-translate-y-px hover:border-primary/40 hover:shadow active:cursor-grabbing"
          :class="draggingId === task.id ? 'opacity-50' : ''"
          :aria-label="`Open task: ${task.title}`"
          @click="emit('select', task)"
          @dragstart="onDragStart($event, task.id)"
          @dragend="onDragEnd"
        >
          <div class="flex items-start justify-between gap-2">
            <p class="min-w-0 text-sm font-medium leading-snug text-highlighted" :class="task.completedAt && 'text-muted'">
              {{ task.title }}
            </p>
            <UIcon
              v-if="task.completedAt"
              name="i-tabler-circle-check-filled"
              class="size-4 shrink-0 text-success"
              aria-hidden="true"
            />
          </div>

          <div v-if="task.projectKey && task.number" class="mt-1 text-[11px] font-medium text-dimmed">
            {{ task.projectKey }}-{{ task.number }}
          </div>

          <div v-if="task.priority !== 'none' || dueLabel(task) || task.tags.length" class="mt-3 flex flex-wrap items-center gap-1.5">
            <UBadge
              v-if="task.priority !== 'none'"
              :label="task.priority"
              :class="priorityClasses[task.priority]"
              variant="subtle"
              size="xs"
            />
            <span v-if="dueLabel(task)" class="inline-flex items-center gap-1 text-[11px] text-muted">
              <UIcon name="i-tabler-calendar" class="size-3.5" aria-hidden="true" />
              {{ dueLabel(task) }}
            </span>
            <UBadge
              v-for="tag in task.tags.slice(0, 2)"
              :key="tag.id"
              :label="tag.name"
              color="neutral"
              variant="subtle"
              size="xs"
            />
            <span v-if="task.tags.length > 2" class="text-[11px] text-dimmed">+{{ task.tags.length - 2 }}</span>
          </div>
        </button>

        <div
          v-if="sortedTasks(column.id).length === 0"
          class="flex flex-1 items-center justify-center rounded-lg border border-dashed border-default px-3 py-8 text-center text-xs text-dimmed"
        >
          Drop tasks here
        </div>
      </div>
    </section>
  </div>
</template>
