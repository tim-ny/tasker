<script setup lang="ts">
import { computed, ref } from "vue";
import { formatDue, formatDayKey } from "@/lib/date";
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
  reorder: [taskId: string, statusId: string | null, index: number];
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

const statusItems = computed(() => [
  { value: NO_STATUS, label: "No status" },
  ...props.statuses.map((status) => ({ value: status.id, label: status.name })),
]);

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

function reorderWithinColumn(taskId: string, columnId: string, direction: -1 | 1): void {
  const list = sortedTasks(columnId);
  const currentIndex = list.findIndex((task) => task.id === taskId);
  if (currentIndex === -1) return;

  const nextIndex = currentIndex + direction;
  if (nextIndex < 0 || nextIndex >= list.length) return;

  emit("reorder", taskId, statusIdForColumn(columnId), nextIndex);
}

function moveToAdjacentColumn(task: TaskDto, columnId: string, direction: -1 | 1): void {
  const currentColumnIndex = columns.value.findIndex((column) => column.id === columnId);
  const target = columns.value[currentColumnIndex + direction];
  if (!target) return;
  emit("move", task.id, statusIdForColumn(target.id));
}

function moveToStatus(taskId: string, value: unknown): void {
  const statusId = value === NO_STATUS || value === null || value === undefined ? null : String(value);
  emit("move", taskId, statusId);
}

function canReorder(task: TaskDto, columnId: string, direction: -1 | 1): boolean {
  const list = sortedTasks(columnId);
  const currentIndex = list.findIndex((item) => item.id === task.id);
  if (currentIndex === -1) return false;
  const nextIndex = currentIndex + direction;
  return nextIndex >= 0 && nextIndex < list.length;
}

function onCardKeydown(event: KeyboardEvent, task: TaskDto, columnId: string): void {
  if (event.target !== event.currentTarget || !event.shiftKey) return;

  if (event.key === "ArrowUp") {
    event.preventDefault();
    reorderWithinColumn(task.id, columnId, -1);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    reorderWithinColumn(task.id, columnId, 1);
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    moveToAdjacentColumn(task, columnId, -1);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    moveToAdjacentColumn(task, columnId, 1);
  }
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
  return task.scheduledFor ? formatDayKey(task.scheduledFor) : "";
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
      class="flex h-[70dvh] min-h-72 max-h-[calc(100dvh-12rem)] w-72 shrink-0 snap-start flex-col overflow-hidden rounded-xl border border-default bg-muted/35 transition-colors sm:w-80"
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

      <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
        <article
          v-for="(task, taskIndex) in sortedTasks(column.id)"
          :key="task.id"
          draggable="true"
          class="group rounded-lg border border-default bg-default p-3 shadow-sm transition-all hover:-translate-y-px hover:border-primary/40 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          :class="draggingId === task.id ? 'opacity-50' : ''"
          :aria-label="`Open task: ${task.title}`"
          @keydown="onCardKeydown($event, task, column.id)"
          @dragstart="onDragStart($event, task.id)"
          @dragend="onDragEnd"
        >
          <button
            type="button"
            class="w-full cursor-pointer text-left focus-visible:outline-none"
            :aria-label="`Open task: ${task.title}`"
            @click="emit('select', task)"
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

          <div class="mt-3 space-y-2 border-t border-default pt-2" @click.stop @keydown.stop>
            <USelect
              :model-value="task.statusId ?? NO_STATUS"
              :items="statusItems"
              value-key="value"
              size="xs"
              class="w-full"
              :aria-label="`Move ${task.title} to status`"
              @update:model-value="(value) => moveToStatus(task.id, value)"
            />

            <div class="flex items-center justify-between gap-1">
              <UButton
                type="button"
                icon="i-tabler-arrow-up"
                color="neutral"
                variant="ghost"
                size="xs"
                square
                aria-label="Move task up"
                :title="`Move up. Card ${taskIndex + 1}; Shift+ArrowUp also works.`"
                :disabled="!canReorder(task, column.id, -1)"
                @click.stop="reorderWithinColumn(task.id, column.id, -1)"
              />
              <UButton
                type="button"
                icon="i-tabler-arrow-down"
                color="neutral"
                variant="ghost"
                size="xs"
                square
                aria-label="Move task down"
                title="Move down. Shift+ArrowDown also works."
                :disabled="!canReorder(task, column.id, 1)"
                @click.stop="reorderWithinColumn(task.id, column.id, 1)"
              />
              <UButton
                type="button"
                icon="i-tabler-arrow-left"
                color="neutral"
                variant="ghost"
                size="xs"
                square
                aria-label="Move task to previous status"
                title="Move to previous column. Shift+ArrowLeft also works."
                :disabled="columns.findIndex((c) => c.id === column.id) === 0"
                @click.stop="moveToAdjacentColumn(task, column.id, -1)"
              />
              <UButton
                type="button"
                icon="i-tabler-arrow-right"
                color="neutral"
                variant="ghost"
                size="xs"
                square
                aria-label="Move task to next status"
                title="Move to next column. Shift+ArrowRight also works."
                :disabled="columns.findIndex((c) => c.id === column.id) === columns.length - 1"
                @click.stop="moveToAdjacentColumn(task, column.id, 1)"
              />
            </div>
          </div>
        </article>

        <div
          v-if="sortedTasks(column.id).length === 0"
          class="w-full rounded-lg border border-dashed border-default px-3 py-8 text-center text-xs text-dimmed"
        >
          Drop tasks here, or move a task here with its status control.
        </div>
      </div>
    </section>
  </div>
</template>
