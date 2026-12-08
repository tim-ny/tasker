<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import ProjectKanban from "@/components/ProjectKanban.vue";
import TaskRow from "@/components/TaskRow.vue";
import { localDateKey } from "@/lib/date";
import { useProjectsStore } from "@/stores/projects";
import { useTasksStore } from "@/stores/tasks";
import type { StatusDto, TaskDto, TaskUpdateInput } from "../../shared/schemas/tasks";

/**
 * Task list with an optional per-context Kanban view. Parents supply cached
 * tasks; `viewKey` enables and namespaces a persistent List / Kanban choice.
 */
const props = defineProps<{
  tasks: TaskDto[];
  loading?: boolean;
  emptyIcon?: string;
  emptyTitle?: string;
  emptyHint?: string;
  viewKey?: string;
  statuses?: StatusDto[];
}>();

const emit = defineEmits<{ select: [task: TaskDto] }>();

type TaskViewType = "list" | "kanban";

const org = useProjectsStore();
const taskStore = useTasksStore();
const toast = useToast();

const viewType = ref<TaskViewType>("list");
const kanbanEnabled = computed(() => Boolean(props.viewKey));
const storageKey = computed(() => `tasker:task-view:${props.viewKey ?? ""}`);
const effectiveStatuses = computed(() => props.statuses ?? org.statuses);

function restoreViewType() {
  let saved = "list";
  try {
    saved = window.localStorage.getItem(storageKey.value) ?? "list";
  } catch {
    // View selection still works in memory when storage is unavailable.
  }
  viewType.value = saved === "kanban" ? "kanban" : "list";
}

function setViewType(value: TaskViewType) {
  viewType.value = value;
  try {
    window.localStorage.setItem(storageKey.value, value);
  } catch {
    // Persistence is optional.
  }
}

async function reorderTask(taskId: string, statusId: string | null, index: number) {
  try {
    await taskStore.reorder(taskId, { statusId, index });
  } catch {
    toast.add({ title: "Could not reorder the task.", color: "error" });
  }
}

async function moveTask(taskId: string, statusId: string | null) {
  const task = props.tasks.find((item) => item.id === taskId);
  if (!task || task.statusId === statusId) return;

  const patch: TaskUpdateInput = { statusId };
  if (statusId === null && task.completedAt !== null) patch.completed = false;
  if (statusId !== null && task.completedAt === null) {
    const targetStatus = effectiveStatuses.value.find((status) => status.id === statusId);
    if (targetStatus?.category === "done") patch.completionDate = localDateKey(new Date());
  }

  try {
    await taskStore.patch(taskId, patch);
  } catch {
    toast.add({ title: "Could not move the task.", color: "error" });
  }
}

onMounted(async () => {
  if (!kanbanEnabled.value) return;
  restoreViewType();
  await org.load();
});
</script>

<template>
  <div>
    <div v-if="kanbanEnabled" class="mb-4 flex justify-end">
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

    <ProjectKanban
      v-if="kanbanEnabled && viewType === 'kanban'"
      :tasks="tasks"
      :statuses="effectiveStatuses"
      :loading="loading"
      @select="emit('select', $event)"
      @move="moveTask"
      @reorder="reorderTask"
    />
    <template v-else>
      <div v-if="loading && tasks.length === 0" class="space-y-2 px-3 sm:px-4" aria-busy="true">
        <USkeleton v-for="i in 4" :key="i" class="h-12 rounded-md" />
      </div>

      <ul
        v-else-if="tasks.length > 0"
        class="divide-y divide-default/60 rounded-xl border border-default bg-default"
      >
        <TaskRow v-for="task in tasks" :key="task.id" :task="task" @select="emit('select', $event)" />
      </ul>

      <UEmpty
        v-else
        :icon="emptyIcon"
        :title="emptyTitle ?? 'Nothing here yet'"
        :description="emptyHint"
      />
    </template>
  </div>
</template>
