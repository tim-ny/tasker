<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import ProjectKanban from "@/components/ProjectKanban.vue";
import TaskList from "@/components/TaskList.vue";
import { api } from "@/lib/api";
import { localDateKey } from "@/lib/date";
import { useProjectsStore } from "@/stores/projects";
import { useTasksStore } from "@/stores/tasks";
import type { StatusDto, TaskUpdateInput } from "../../shared/schemas/tasks";

/**
 * Per-project task board: list or Kanban view, inline capture, project key
 * and counts. View preference is remembered independently for each project.
 */
const route = useRoute();
const router = useRouter();
const tasks = useTasksStore();
const org = useProjectsStore();
const toast = useToast();

const projectId = computed(() => String(route.params.id));
const project = computed(() => org.projectById(projectId.value));

const capture = ref("");
const busy = ref(false);

type ProjectViewType = "list" | "kanban";
const viewType = ref<ProjectViewType>("list");
const projectStatuses = ref<StatusDto[]>([]);

const viewStorageKey = computed(() => `tasker:project-view:${projectId.value}`);

const list = computed(() => tasks.lists[`project:${projectId.value}`] ?? []);
const loading = computed(
  () => Boolean(tasks.loading[`project:${projectId.value}`]) && list.value.length === 0,
);

// Open tasks first (rank order), completed sunk to the bottom
const visible = computed(() => [
  ...list.value.filter((t) => t.completedAt === null),
  ...list.value.filter((t) => t.completedAt !== null),
]);
const openCount = computed(() => list.value.filter((t) => t.completedAt === null).length);

function restoreViewType() {
  let saved = "list";
  try {
    saved = window.localStorage.getItem(viewStorageKey.value) ?? "list";
  } catch {
    // Storage can be unavailable; the per-project view still works in memory.
  }
  viewType.value = saved === "kanban" ? "kanban" : "list";
}

function setViewType(value: ProjectViewType) {
  viewType.value = value;
  try {
    window.localStorage.setItem(viewStorageKey.value, value);
  } catch {
    // Persistence is optional; don't block changing views.
  }
}

async function loadProjectStatuses() {
  const workflowId = project.value?.workflowId;
  if (!workflowId) {
    projectStatuses.value = org.statuses;
    return;
  }
  const result = await api.get<{ statuses: StatusDto[] }>(
    `/api/statuses?workflowId=${encodeURIComponent(workflowId)}`,
  );
  projectStatuses.value = result.statuses;
}

async function refresh() {
  await org.load();
  await Promise.all([tasks.load("all", projectId.value), loadProjectStatuses()]);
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
    const targetStatus = projectStatuses.value.find((status) => status.id === statusId);
    if (targetStatus?.category === "done") patch.completionDate = localDateKey(new Date());
  }

  try {
    await tasks.patch(taskId, patch);
  } catch {
    toast.add({ title: "Could not move the task.", color: "error" });
  }
}

onMounted(() => {
  restoreViewType();
  void refresh();
});
watch(projectId, () => {
  restoreViewType();
  void refresh();
});

async function submit() {
  const title = capture.value.trim();
  if (!title || busy.value) return;
  busy.value = true;
  try {
    await tasks.create({ title, projectId: projectId.value });
    capture.value = "";
    toast.add({ title: "Task added.", color: "success" });
  } catch (e) {
    toast.add({
      title: e instanceof Error ? e.message : "Could not add the task.",
      color: "error",
    });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="mx-auto w-full max-w-7xl space-y-4 px-4 py-5 sm:px-6 lg:px-8">
    <UButton
      color="neutral"
      variant="ghost"
      icon="i-tabler-arrow-left"
      label="Projects"
      class="-ml-2.5"
      @click="router.push({ name: 'projects' })"
    />

    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-baseline gap-2">
        <h1 class="text-2xl font-semibold tracking-tight">{{ project?.name ?? "Project" }}</h1>
        <span v-if="project" class="text-sm text-dimmed">{{ project.key }}</span>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <span class="tabular-nums text-sm text-muted">{{ openCount }} open</span>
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

    <UForm class="flex gap-2" @submit="submit">
      <UInput
        v-model="capture"
        class="flex-1"
        :placeholder="`Add to ${project?.name ?? 'project'} — Enter to save`"
        :loading="busy"
      />
      <UButton type="submit" label="Add" :loading="busy" :disabled="!capture.trim()" />
    </UForm>

    <ProjectKanban
      v-if="viewType === 'kanban'"
      :tasks="list"
      :statuses="projectStatuses"
      :loading="loading"
      @select="tasks.openDetail($event.id)"
      @move="moveTask"
      @reorder="reorderTask"
    />
    <TaskList
      v-else
      :tasks="visible"
      :loading="loading"
      empty-icon="i-tabler-folder"
      empty-title="No tasks in this project"
      empty-hint="Capture the first one above — it gets a key like this project's."
      @select="tasks.openDetail($event.id)"
    />
  </div>
</template>
