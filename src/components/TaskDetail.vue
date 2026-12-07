<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import { CalendarDate, Time, parseDate } from "@internationalized/date";
import type { DateValue } from "reka-ui";
import { useProjectsStore } from "@/stores/projects";
import { useTasksStore } from "@/stores/tasks";
import { localDateKey } from "@/lib/date";
import type { Priority, TaskDto } from "../../shared/schemas/tasks";

/**
 * Task editor (spec §4): title, markdown description, status, priority, due
 * date/time, scheduled day, tags, project and completion. Every save is a
 * PATCH of just the changed field; failures toast and keep the local value
 * so the edit can be retried.
 */
const tasks = useTasksStore();
const org = useProjectsStore();
const toast = useToast();

const open = defineModel<boolean>("open", { required: true });

const task = computed(() => tasks.detailTask);

/**
 * Sentinel for "no value" selects. reka-ui rejects `value=""` on
 * `<SelectItem>`, so `""` can't mark an explicit item; a non-empty sentinel
 * stands in and maps back to `null` on save. Same shape as Nuxt UI's own
 * `nullableValue` but self-contained.
 */
const NONE = "__none__";

// Local mirrors — synced from the server copy whenever it changes (each
// save resolves with the authoritative task, so the fields re-settle).
const title = ref("");
const description = ref("");
const statusId = ref(NONE); // NONE = the "No status" item
const priority = ref<Priority>("none");
// shallowRef: @internationalized/date values are immutable class instances;
// deep `ref` would strip their private members (nuxt/ui#5965)
const dueDate = shallowRef<DateValue | undefined>(undefined);   // CalendarDate picker value
const dueTime = shallowRef<Time | undefined>(undefined);         // Time picker value (optional)
const scheduledFor = shallowRef<CalendarDate | undefined>(undefined); // "do date" picker value
const tagsModel = shallowRef<string[]>([]);
const projectId = ref(NONE); // NONE = the "Inbox" item
const completed = ref(false);
const saving = ref(false);

function syncFromTask(t: TaskDto | null) {
  if (!t) return;
  title.value = t.title;
  description.value = t.contentMd ?? "";
  statusId.value = t.statusId ?? NONE; // NONE = the "No status" item
  priority.value = t.priority;
  if (t.dueAt) {
    const due = new Date(t.dueAt);
    dueDate.value = parseDate(localDateKey(due));
    dueTime.value = t.dueHasTime ? new Time(due.getHours(), due.getMinutes()) : undefined;
  } else {
    dueDate.value = undefined;
    dueTime.value = undefined;
  }
  scheduledFor.value = t.scheduledFor ? parseDate(t.scheduledFor) : undefined;
  tagsModel.value = t.tags.map((tag) => tag.path);
  projectId.value = t.projectId ?? NONE; // NONE = the "Inbox" item
  completed.value = t.completedAt !== null;
}

watch(() => tasks.detailTask, syncFromTask, { immediate: true });

// Statuses/projects are needed by the selects; load once per session
watch(open, (isOpen) => {
  if (isOpen) void org.load();
});

const statusItems = computed(() => [
  { value: NONE, label: "No status" },
  ...org.statuses.map((s) => ({ value: s.id, label: s.name })),
]);

const priorityItems = [
  { value: "none", label: "No priority" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];

const projectItems = computed(() => [
  { value: NONE, label: "Inbox" },
  ...org.projects.map((p) => ({ value: p.id, label: `${p.key} · ${p.name}` })),
]);

async function save(patch: Parameters<typeof tasks.patch>[1]) {
  if (!task.value || saving.value) return;
  saving.value = true;
  try {
    await tasks.patch(task.value.id, patch);
  } catch (e) {
    toast.add({
      title: e instanceof Error ? e.message : "Could not save the change.",
      color: "error",
    });
  } finally {
    saving.value = false;
  }
}

function saveTitle() {
  const value = title.value.trim();
  if (!task.value || !value || value === task.value.title) {
    syncFromTask(task.value); // reset a blanked field
    return;
  }
  void save({ title: value });
}

function saveDescription() {
  if (!task.value) return;
  const value = description.value.trim();
  const current = task.value.contentMd ?? "";
  if (value === current) return;
  void save({ contentMd: value || null });
}

function saveDue() {
  if (!task.value) return;
  const picked = dueDate.value;
  if (!picked) {
    void save({ dueAt: null, dueHasTime: false });
    return;
  }
  // CalendarDate + Time are LOCAL calendar fields; build a local JS Date
  // (same rule as before: date-only due dates are local midnight, spec §5)
  let due: Date = new Date(picked.year, picked.month - 1, picked.day);
  let hasTime = false;
  if (dueTime.value) {
    due = new Date(picked.year, picked.month - 1, picked.day, dueTime.value.hour, dueTime.value.minute);
    hasTime = true;
  }
  const iso = due.toISOString();
  if (iso === task.value.dueAt && hasTime === task.value.dueHasTime) return;
  void save({ dueAt: iso, dueHasTime: hasTime });
}

function saveScheduled() {
  if (!task.value) return;
  const next = scheduledFor.value ? scheduledFor.value.toString() : null; // CalendarDate -> yyyy-mm-dd
  if (next === task.value.scheduledFor) return;
  void save({ scheduledFor: next });
}

function saveTags(payload?: string[]) {
  if (!task.value) return;
  const next = [
    ...new Set((payload ?? tagsModel.value).map((tag) => tag.trim()).filter(Boolean)),
  ];
  const current = task.value.tags.map((tag) => tag.path);
  if (next.length === current.length && next.every((tag, i) => tag === current[i])) return;
  void save({ tags: next });
}

function saveProject() {
  // nextTick: the select's v-model may land after this handler
  void nextTick(() => {
    if (!task.value) return;
    const next = projectId.value === NONE ? null : projectId.value;
    if (next === task.value.projectId) return;
    void save({ projectId: next });
  });
}

function saveStatus() {
  void nextTick(() => {
    if (!task.value) return;
    const next = statusId.value === NONE ? null : statusId.value;
    if (next === task.value.statusId) return;
    void save({ statusId: next });
  });
}

function savePriority() {
  void nextTick(() => {
    if (!task.value) return;
    if (priority.value === task.value.priority) return;
    void save({ priority: priority.value });
  });
}

async function toggleCompleted() {
  if (!task.value) return;
  try {
    await tasks.patch(task.value.id, { completed: !completed.value });
  } catch {
    completed.value = task.value.completedAt !== null; // revert the switch
    toast.add({ title: "Could not update the task.", color: "error" });
  }
}

async function removeTask() {
  if (!task.value) return;
  try {
    await tasks.remove(task.value.id);
    open.value = false;
  } catch {
    toast.add({ title: "Could not delete the task.", color: "error" });
  }
}
</script>

<template>
  <UModal v-model:open="open" title="Task" :ui="{ content: 'sm:max-w-lg' }">
    <template #body>
      <div v-if="task" class="space-y-5">
        <!-- Title + completion -->
        <div class="flex items-start gap-3">
          <UCheckbox
            :model-value="completed"
            aria-label="Completed"
            class="mt-1"
            @update:model-value="toggleCompleted"
          />
          <UInput
            v-model="title"
            class="flex-1"
            size="lg"
            placeholder="Task title"
            @blur="saveTitle"
            @keydown.enter.prevent="saveTitle"
          />
        </div>

        <!-- Description -->
        <UFormField label="Description">
          <UTextarea
            v-model="description"
            class="w-full"
            :rows="4"
            placeholder="Markdown notes…"
            @blur="saveDescription"
          />
        </UFormField>

        <!-- Status + priority -->
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <UFormField label="Status">
            <USelect
              v-model="statusId"
              class="w-full"
              :items="statusItems"
              value-key="value"
              @update:model-value="saveStatus"
            />
          </UFormField>
          <UFormField label="Priority">
            <USelect
              v-model="priority"
              class="w-full"
              :items="priorityItems"
              value-key="value"
              @update:model-value="savePriority"
            />
          </UFormField>
        </div>

        <!-- Dates -->
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <UFormField label="Due date">
            <UInputDate v-model="dueDate" :range="false" class="w-full" @update:model-value="saveDue" />
          </UFormField>
          <UFormField label="Time (optional)">
            <UInputTime v-model="dueTime" :range="false" class="w-full" @update:model-value="saveDue" />
          </UFormField>
          <UFormField label="Scheduled for">
            <UInputDate v-model="scheduledFor" :range="false" class="w-full" @update:model-value="saveScheduled" />
          </UFormField>
        </div>

        <!-- Project + tags -->
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <UFormField label="Project">
            <USelect
              v-model="projectId"
              class="w-full"
              :items="projectItems"
              value-key="value"
              @update:model-value="saveProject"
            />
          </UFormField>
          <UFormField label="Tags" hint="Enter or comma to add">
            <UInputTags
              v-model="tagsModel"
              class="w-full"
              placeholder="errands, home"
              delimiter=","
              add-on-paste
              @update:model-value="saveTags"
            />
          </UFormField>
        </div>

        <!-- Footer -->
        <div class="flex items-center justify-between border-t border-default pt-4">
          <span class="text-xs text-dimmed">
            {{ task.projectKey && task.number ? `${task.projectKey}-${task.number}` : "Inbox" }}
            · saved automatically
          </span>
          <UButton
            color="error"
            variant="soft"
            icon="i-tabler-trash"
            label="Delete"
            @click="removeTask"
          />
        </div>
      </div>
      <div v-else class="space-y-3" aria-busy="true">
        <USkeleton class="h-8 w-2/3" />
        <USkeleton class="h-24" />
        <USkeleton class="h-8" />
      </div>
    </template>
  </UModal>
</template>
