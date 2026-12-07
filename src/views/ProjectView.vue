<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import TaskList from "@/components/TaskList.vue";
import { useProjectsStore } from "@/stores/projects";
import { useTasksStore } from "@/stores/tasks";

/**
 * Project detail: its tasks (open first, completed below), inline capture
 * that lands directly in the project, and the header with key + counts.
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

function refresh() {
  void tasks.load("all", projectId.value);
  void org.load();
}

onMounted(refresh);
watch(projectId, refresh);

async function submit() {
  const title = capture.value.trim();
  if (!title || busy.value) return;
  busy.value = true;
  try {
    await tasks.create({ title, projectId: projectId.value });
    capture.value = "";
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
  <div class="mx-auto w-full max-w-3xl space-y-4 px-4 py-5 sm:px-6 lg:px-8">
    <UButton
      color="neutral"
      variant="ghost"
      icon="i-tabler-arrow-left"
      label="Projects"
      class="-ml-2.5"
      @click="router.push({ name: 'projects' })"
    />

    <div class="flex items-baseline justify-between gap-3">
      <div class="flex items-baseline gap-2">
        <h1 class="text-2xl font-semibold tracking-tight">{{ project?.name ?? "Project" }}</h1>
        <span v-if="project" class="text-sm text-dimmed">{{ project.key }}</span>
      </div>
      <span class="tabular-nums text-sm text-muted">{{ openCount }} open</span>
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

    <TaskList
      :tasks="visible"
      :loading="loading"
      empty-icon="i-tabler-folder"
      empty-title="No tasks in this project"
      empty-hint="Capture the first one above — it gets a key like this project's."
      @select="tasks.openDetail($event.id)"
    />
  </div>
</template>
