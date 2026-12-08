<script setup lang="ts">
import { computed } from "vue";
import { useTasksStore } from "@/stores/tasks";
import { formatDue, isDueOn, isOverdue, localDateKey } from "@/lib/date";
import type { TaskDto, Priority } from "../../shared/schemas/tasks";

/**
 * One task line: complete toggle, title, and the meta that matters at a
 * glance (project key, due date, priority, tags, status). Toggling is
 * optimistic (spec §7).
 */
const props = defineProps<{ task: TaskDto }>();
const emit = defineEmits<{ select: [task: TaskDto] }>();

const tasks = useTasksStore();
const toast = useToast();

const done = computed(() => props.task.completedAt !== null);
const overdue = computed(() => !done.value && isOverdue(props.task.dueAt));
const dueToday = computed(() => !done.value && isDueOn(props.task.dueAt));
const dueLabel = computed(() => formatDue(props.task.dueAt, props.task.dueHasTime));

const priorityMeta: Partial<Record<Priority, { icon: string; class: string; label: string }>> = {
  low: { icon: "i-tabler-flag", class: "text-dimmed", label: "Low priority" },
  medium: { icon: "i-tabler-flag", class: "text-info", label: "Medium priority" },
  high: { icon: "i-tabler-flag", class: "text-warning", label: "High priority" },
  urgent: { icon: "i-tabler-flag-filled", class: "text-error", label: "Urgent" },
};
const priority = computed(() => priorityMeta[props.task.priority]);

const visibleTags = computed(() => props.task.tags.slice(0, 3));
const tagOverflow = computed(() => props.task.tags.length - visibleTags.value.length);

async function toggle() {
  const markingComplete = !done.value;
  try {
    await tasks.patch(props.task.id, {
      completed: markingComplete,
      ...(markingComplete ? { completionDate: localDateKey(new Date()) } : {}),
    });
  } catch {
    toast.add({ title: "Could not update the task.", color: "error" });
  }
}
</script>

<template>
  <li
    class="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-elevated"
    :class="done && 'opacity-70'"
  >
    <UCheckbox
      class="mt-0.5 shrink-0"
      :model-value="done"
      :aria-label="(done ? 'Mark incomplete: ' : 'Complete: ') + task.title"
      @click.stop
      @update:model-value="toggle"
    />

    <div class="min-w-0 flex-1 cursor-pointer" @click="emit('select', task)">
      <p class="text-sm leading-snug" :class="done && 'text-muted line-through'">
        {{ task.title }}
      </p>

      <div
        v-if="task.projectKey || dueLabel || priority || visibleTags.length || task.statusName"
        class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
      >
        <span v-if="task.projectKey && task.number" class="text-dimmed" :title="'Project ' + task.projectKey">
          {{ task.projectKey }}-{{ task.number }}
        </span>

        <span
          v-if="dueLabel"
          class="inline-flex items-center gap-1"
          :class="overdue ? 'text-error' : dueToday ? 'text-primary' : 'text-muted'"
          :title="overdue ? 'Overdue' : undefined"
        >
          <UIcon name="i-tabler-calendar" class="size-3.5" />
          {{ dueLabel }}
        </span>

        <span
          v-if="priority"
          :class="priority.class"
          :title="priority.label"
          :aria-label="priority.label"
        >
          <UIcon :name="priority.icon" class="size-3.5" />
        </span>

        <UBadge
          v-for="tag in visibleTags"
          :key="tag.id"
          :label="tag.name"
          color="neutral"
          variant="subtle"
          size="xs"
          class="rounded-full text-[11px]"
        />
        <UBadge
          v-if="tagOverflow > 0"
          :label="`+${tagOverflow}`"
          color="neutral"
          variant="subtle"
          size="xs"
          class="rounded-full text-[11px]"
        />

        <span v-if="task.statusName" class="text-dimmed">{{ task.statusName }}</span>
      </div>
    </div>
  </li>
</template>
