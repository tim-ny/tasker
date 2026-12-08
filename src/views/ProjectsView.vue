<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useProjectsStore } from "@/stores/projects";
import type { ProjectDto, SpaceDto } from "../../shared/schemas/tasks";

/** Spaces group projects; each project links to its task list (spec §4). */
/** Sentinel for the "No space" select — reka-ui rejects `value=""`. */
const NO_SPACE = "__none__";
const router = useRouter();
const org = useProjectsStore();
const toast = useToast();

const showProjectModal = ref(false);
const showSpaceModal = ref(false);
const newProjectName = ref("");
const newProjectSpace = ref(NO_SPACE);
const newSpaceName = ref("");
const busy = ref(false);

onMounted(() => {
  void org.load();
});

interface SpaceGroup {
  space: SpaceDto | null;
  projects: ProjectDto[];
}

const groups = computed<SpaceGroup[]>(() => {
  const unassigned = org.projects.filter((p) => !p.spaceId);
  const result: SpaceGroup[] = [];
  for (const space of org.spaces) {
    result.push({ space, projects: org.projects.filter((p) => p.spaceId === space.id) });
  }
  if (unassigned.length > 0 || result.length === 0) {
    result.push({ space: null, projects: unassigned });
  }
  return result;
});

function openProjectModal() {
  newProjectName.value = "";
  newProjectSpace.value = NO_SPACE;
  showProjectModal.value = true;
}

async function createProject() {
  const name = newProjectName.value.trim();
  if (!name || busy.value) return;
  busy.value = true;
  try {
    const project = await org.createProject({
      name,
      spaceId: newProjectSpace.value === NO_SPACE ? null : newProjectSpace.value,
    });
    showProjectModal.value = false;
    toast.add({ title: "Project created.", color: "success" });
    router.push({ name: "project", params: { id: project.id } });
  } catch (e) {
    toast.add({
      title: e instanceof Error ? e.message : "Could not create the project.",
      color: "error",
    });
  } finally {
    busy.value = false;
  }
}

async function createSpace() {
  const name = newSpaceName.value.trim();
  if (!name || busy.value) return;
  busy.value = true;
  try {
    await org.createSpace(name);
    showSpaceModal.value = false;
    toast.add({ title: "Space created.", color: "success" });
  } catch (e) {
    toast.add({
      title: e instanceof Error ? e.message : "Could not create the space.",
      color: "error",
    });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="w-full space-y-6 px-4 py-5 sm:px-6 lg:px-8">
    <div class="flex items-center justify-between gap-3">
      <h1 class="hidden text-2xl font-semibold tracking-tight lg:block">Projects</h1>
      <div class="flex gap-2">
        <UButton
          color="neutral"
          variant="soft"
          icon="i-tabler-layout-grid"
          label="Space"
          @click="showSpaceModal = true"
        />
        <UButton icon="i-tabler-plus" label="Project" @click="openProjectModal" />
      </div>
    </div>

    <div v-if="org.loading && !org.loaded" class="space-y-2">
      <USkeleton v-for="i in 3" :key="i" class="h-14 rounded-lg" />
    </div>

    <div v-else class="space-y-6">
      <section v-for="(group, i) in groups" :key="group.space?.id ?? `none-${i}`" class="space-y-2">
        <h2 class="px-1 text-xs font-semibold uppercase tracking-wide text-muted">
          {{ group.space?.name ?? "Unassigned" }}
        </h2>

        <ul
          v-if="group.projects.length > 0"
          class="divide-y divide-default/60 rounded-lg border border-default bg-default"
        >
          <li
            v-for="project in group.projects"
            :key="project.id"
            class="flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-elevated/60"
            @click="router.push({ name: 'project', params: { id: project.id } })"
          >
            <span
              class="flex size-8 shrink-0 items-center justify-center rounded-md bg-elevated text-xs font-semibold text-muted"
            >
              {{ project.key.slice(0, 2) }}
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium">{{ project.name }}</p>
              <p class="text-xs text-dimmed">{{ project.key }}</p>
            </div>
            <UBadge v-if="project.status !== 'active'" color="warning" variant="subtle">
              {{ project.status }}
            </UBadge>
            <span class="tabular-nums text-sm text-muted">{{ project.openCount ?? 0 }} open</span>
            <UIcon name="i-tabler-chevron-right" class="size-4 text-dimmed" />
          </li>
        </ul>

        <p v-else class="px-1 text-sm text-dimmed">No projects here yet.</p>
      </section>
    </div>

    <!-- New project -->
    <ResponsiveModal
      v-model:open="showProjectModal"
      title="New project"
      description="Projects mint their own key, e.g. APP-12."
      :dismissible="false"
    >
      <template #body>
        <UForm class="space-y-4" @submit="createProject">
          <UFormField label="Name">
            <UInput
              v-model="newProjectName"
              class="w-full"
              placeholder="Website redesign"
              autofocus
              required
            />
          </UFormField>
          <UFormField label="Space">
            <USelect
              v-model="newProjectSpace"
              class="w-full"
              :items="[
                { value: NO_SPACE, label: 'No space' },
                ...org.spaces.map((s) => ({ value: s.id, label: s.name })),
              ]"
              value-key="value"
            />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="showProjectModal = false" />
            <UButton type="submit" label="Create" :loading="busy" :disabled="!newProjectName.trim()" />
          </div>
        </UForm>
      </template>
    </ResponsiveModal>

    <!-- New space -->
    <ResponsiveModal
      v-model:open="showSpaceModal"
      title="New space"
      description="A space groups projects by life area, e.g. Work, Personal."
      :dismissible="false"
    >
      <template #body>
        <UForm class="space-y-4" @submit="createSpace">
          <UFormField label="Name">
            <UInput v-model="newSpaceName" class="w-full" placeholder="Work" autofocus required />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="showSpaceModal = false" />
            <UButton type="submit" label="Create" :loading="busy" :disabled="!newSpaceName.trim()" />
          </div>
        </UForm>
      </template>
    </ResponsiveModal>
  </div>
</template>
