<script setup lang="ts">
import TaskRow from "@/components/TaskRow.vue";
import type { TaskDto } from "../../shared/schemas/tasks";

/** Simple task list. Kanban is intentionally project-only. */
defineProps<{
  tasks: TaskDto[];
  loading?: boolean;
  emptyIcon?: string;
  emptyTitle?: string;
  emptyHint?: string;
  /** Deprecated layout key retained for callers; list view no longer needs it. */
  viewKey?: string;
}>();

const emit = defineEmits<{ select: [task: TaskDto] }>();
</script>

<template>
  <div>
    <div v-if="loading && tasks.length === 0" class="space-y-2 px-3 sm:px-4" aria-busy="true">
      <USkeleton v-for="i in 4" :key="i" class="h-12 rounded-md" />
    </div>

    <ul
      v-else-if="tasks.length > 0"
      class="divide-y divide-default/60 rounded-xl border border-default bg-default"
    >
      <TaskRow v-for="task in tasks" :key="task.id" :task="task" @select="emit('select', task)" />
    </ul>

    <UEmpty
      v-else
      :icon="emptyIcon"
      :title="emptyTitle ?? 'Nothing here yet'"
      :description="emptyHint"
    />
  </div>
</template>
