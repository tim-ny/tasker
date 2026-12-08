<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { CalendarDate, Time, parseDate } from "@internationalized/date";
import type { DateValue } from "reka-ui";
import { useProjectsStore } from "@/stores/projects";
import { useTasksStore } from "@/stores/tasks";
import { localDateKey } from "@/lib/date";
import type { Priority, Recurrence, TaskDto, TaskUpdateInput } from "../../shared/schemas/tasks";

/**
 * Task editor: local changes are committed explicitly with Update. Nothing
 * autosaves; failures leave local values intact so the update can be retried.
 */
const tasks = useTasksStore();
const org = useProjectsStore();
const toast = useToast();

const open = defineModel<boolean>("open", { required: true });

const task = computed(() => tasks.detailTask);

/**
 * Sentinel for "no value" selects. reka-ui rejects `value=""` on
 * `<SelectItem>`, so `""` can't mark an explicit item; a non-empty sentinel
 * stands in and maps back to `null`. Same shape as Nuxt UI's own
 * `nullableValue` but self-contained.
 */
const NONE = "__none__";
const RECURRENCE_REQUIRES_SCHEDULE = "Recurring tasks need a scheduled day or due date.";

type RepeatMode = "none" | Recurrence["frequency"];

const title = ref("");
const description = ref("");
const statusId = ref(NONE); // NONE = the "No status" item
const priority = ref<Priority>("none");
// shallowRef: @internationalized/date values are immutable class instances;
// deep `ref` would strip their private members (nuxt/ui#5965)
const dueDate = shallowRef<DateValue | undefined>(undefined);   // CalendarDate picker value
const dueTime = shallowRef<Time | undefined>(undefined);         // Time picker value (optional)
const renderedDue = shallowRef<{ dueAt: string | null; dueHasTime: boolean }>({ dueAt: null, dueHasTime: false });
const originalSnapshot = shallowRef("");
let lastSyncedId: string | null = null;
const scheduledFor = shallowRef<CalendarDate | undefined>(undefined); // "do date" picker value
const tagsModel = shallowRef<string[]>([]);
const projectId = ref(NONE); // NONE = the "Inbox" item
const repeat = ref<RepeatMode>("none");
const repeatDays = ref(1);
const hasSchedule = computed(() => Boolean(scheduledFor.value || dueDate.value));
const completed = ref(false);
const saving = ref(false);
const showDeleteConfirm = ref(false);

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
  repeat.value = t.recurrence?.frequency ?? "none";
  repeatDays.value = t.recurrence?.frequency === "after_completion" ? t.recurrence.days : 1;
  completed.value = t.completedAt !== null;
  renderedDue.value = currentDue();
  originalSnapshot.value = draftSnapshot();
}

function draftSnapshot(): string {
  return JSON.stringify({
    title: title.value,
    description: description.value,
    statusId: statusId.value,
    priority: priority.value,
    due: currentDue(),
    scheduledFor: scheduledFor.value ? scheduledFor.value.toString() : null,
    tags: currentTags(),
    projectId: projectId.value,
    repeat: repeat.value,
    repeatDays: repeatDays.value,
    completed: completed.value,
  });
}

function hasUnsavedChanges(): boolean {
  return originalSnapshot.value !== "" && draftSnapshot() !== originalSnapshot.value;
}

function onDetailTaskChange(t: TaskDto | null): void {
  if (!t) return;
  const idChanged = lastSyncedId !== t.id;
  if (!idChanged && hasUnsavedChanges()) return; // don't clobber a draft
  syncFromTask(t);
  lastSyncedId = t.id;
}

watch(() => tasks.detailTask, onDetailTaskChange, { immediate: true });

// Statuses/projects are needed by the selects; load once per session
watch(open, (isOpen) => {
  if (isOpen) void org.load();
  else {
    showDeleteConfirm.value = false;
    lastSyncedId = null;
  }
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

const repeatItems = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "after_completion", label: "N days after completion" },
];

const projectItems = computed(() => [
  { value: NONE, label: "Inbox" },
  ...org.projects.map((p) => ({ value: p.id, label: `${p.key} · ${p.name}` })),
]);

function currentRecurrence(): Recurrence | null {
  if (repeat.value === "none") return null;
  if (repeat.value === "after_completion") {
    return {
      frequency: "after_completion",
      days: Math.max(1, Math.min(3650, Math.trunc(repeatDays.value || 1))),
    };
  }
  return { frequency: repeat.value };
}

function currentDue(): { dueAt: string | null; dueHasTime: boolean } {
  const picked = dueDate.value;
  if (!picked) return { dueAt: null, dueHasTime: false };

  // CalendarDate + Time are LOCAL calendar fields; build a local JS Date
  // (same rule as before: date-only due dates are local midnight, spec §5)
  let due = new Date(picked.year, picked.month - 1, picked.day);
  let hasTime = false;
  if (dueTime.value) {
    due = new Date(picked.year, picked.month - 1, picked.day, dueTime.value.hour, dueTime.value.minute);
    hasTime = true;
  }
  return { dueAt: due.toISOString(), dueHasTime: hasTime };
}

function setRepeatDays(value: number | null) {
  repeatDays.value = Math.max(1, Math.min(3650, Math.trunc(value || 1)));
}

function currentTags(): string[] {
  return [...new Set(tagsModel.value.map((tag) => tag.trim()).filter(Boolean))];
}

async function updateTask() {
  const original = task.value;
  if (!original || saving.value) return;

  // `tasks.patch` rolls back its optimistic copy on failure. Keep the user's
  // in-progress draft separate so a failed Update doesn't discard their edits.
  const draft = {
    title: title.value,
    description: description.value,
    statusId: statusId.value,
    priority: priority.value,
    dueDate: dueDate.value,
    dueTime: dueTime.value,
    renderedDue: { ...renderedDue.value },
    scheduledFor: scheduledFor.value,
    tagsModel: [...tagsModel.value],
    projectId: projectId.value,
    repeat: repeat.value,
    repeatDays: repeatDays.value,
    completed: completed.value,
  };

  const patch: TaskUpdateInput = {};
  const nextTitle = title.value.trim();
  if (!nextTitle) {
    title.value = original.title;
    toast.add({ title: "Task title can't be empty.", color: "error" });
    return;
  }
  if (nextTitle !== original.title) patch.title = nextTitle;

  const nextDescription = description.value.trim();
  if (nextDescription !== (original.contentMd ?? "").trim()) patch.contentMd = nextDescription || null;
  if (priority.value !== original.priority) patch.priority = priority.value;

  const nextStatusId = statusId.value === NONE ? null : statusId.value;
  if (nextStatusId !== original.statusId) patch.statusId = nextStatusId;

  const nextDue = currentDue();
  if (nextDue.dueAt !== renderedDue.value.dueAt || nextDue.dueHasTime !== renderedDue.value.dueHasTime) {
    patch.dueAt = nextDue.dueAt;
    patch.dueHasTime = nextDue.dueHasTime;
  }

  const nextScheduledFor = scheduledFor.value ? scheduledFor.value.toString() : null;
  if (nextScheduledFor !== original.scheduledFor) patch.scheduledFor = nextScheduledFor;

  const nextRecurrence = currentRecurrence();
  if (nextRecurrence && !nextScheduledFor && !nextDue.dueAt) {
    toast.add({ title: RECURRENCE_REQUIRES_SCHEDULE, color: "error" });
    return;
  }
  if (JSON.stringify(nextRecurrence) !== JSON.stringify(original.recurrence)) patch.recurrence = nextRecurrence;

  const nextProjectId = projectId.value === NONE ? null : projectId.value;
  if (nextProjectId !== original.projectId) patch.projectId = nextProjectId;

  const originalTags = original.tags.map((tag) => tag.path);
  const nextTags = currentTags();
  if (nextTags.length !== originalTags.length || !nextTags.every((tag, i) => tag === originalTags[i])) patch.tags = nextTags;

  const originallyCompleted = original.completedAt !== null;
  if (completed.value !== originallyCompleted) patch.completed = completed.value;
  if (Object.keys(patch).length === 0) {
    open.value = false;
    toast.add({ title: "No changes to update.", color: "neutral" });
    return;
  }

  const targetStatusDone =
    nextStatusId !== null && org.statuses.find((status) => status.id === nextStatusId)?.category === "done";
  const willComplete =
    patch.completed === true || (patch.completed === undefined && patch.statusId != null && targetStatusDone);
  if (!originallyCompleted && willComplete) patch.completionDate = localDateKey(new Date());

  saving.value = true;
  try {
    await tasks.patch(original.id, patch);
    open.value = false;
    toast.add({ title: "Task updated.", color: "success" });
  } catch (e) {
    title.value = draft.title;
    description.value = draft.description;
    statusId.value = draft.statusId;
    priority.value = draft.priority;
    dueDate.value = draft.dueDate;
    dueTime.value = draft.dueTime;
    renderedDue.value = draft.renderedDue;
    scheduledFor.value = draft.scheduledFor;
    tagsModel.value = draft.tagsModel;
    projectId.value = draft.projectId;
    repeat.value = draft.repeat;
    repeatDays.value = draft.repeatDays;
    completed.value = draft.completed;
    toast.add({
      title: e instanceof Error ? e.message : "Could not save the change.",
      color: "error",
    });
  } finally {
    saving.value = false;
  }
}

async function removeTask() {
  if (!task.value || saving.value) return;
  saving.value = true;
  try {
    await tasks.remove(task.value.id);
    showDeleteConfirm.value = false;
    open.value = false;
    toast.add({ title: "Task deleted.", color: "success" });
  } catch {
    toast.add({ title: "Could not delete the task.", color: "error" });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UModal v-model:open="open" title="Task" :dismissible="false" :ui="{ content: 'sm:max-w-lg' }">
    <template #body>
      <div v-if="task" class="space-y-5">
        <!-- Title + completion -->
        <div class="flex items-center gap-3">
          <UCheckbox
            :model-value="completed"
            aria-label="Completed"
            class="shrink-0"
            @update:model-value="(value) => (completed = value === true)"
          />
          <UInput
            v-model="title"
            class="flex-1"
            size="lg"
            placeholder="Task title"
          />
        </div>

        <!-- Description -->
        <UFormField label="Description">
          <UTextarea
            v-model="description"
            class="w-full"
            :rows="4"
            placeholder="Markdown notes…"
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
            />
          </UFormField>
          <UFormField label="Priority">
            <USelect
              v-model="priority"
              class="w-full"
              :items="priorityItems"
              value-key="value"
            />
          </UFormField>
        </div>

        <!-- Dates -->
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <UFormField label="Due date">
            <UInputDate v-model="dueDate" :range="false" class="w-full" />
          </UFormField>
          <UFormField label="Time (optional)">
            <UInputTime v-model="dueTime" :range="false" class="w-full" />
          </UFormField>
        </div>

        <!-- Scheduling + recurrence -->
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <UFormField label="Scheduled for">
            <UInputDate v-model="scheduledFor" :range="false" class="w-full" />
          </UFormField>
          <UFormField label="Repeat">
            <USelect
              v-model="repeat"
              class="w-full"
              :items="repeatItems"
              value-key="value"
              :disabled="!hasSchedule"
            />
          </UFormField>
        </div>
        <div v-if="repeat === 'after_completion'" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <UFormField label="Days after completion">
            <UInputNumber
              :model-value="repeatDays"
              class="w-full"
              :min="1"
              :max="3650"
              @update:model-value="setRepeatDays"
            />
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
            />
          </UFormField>
          <UFormField label="Tags" hint="Enter or comma to add">
            <UInputTags
              v-model="tagsModel"
              class="w-full"
              placeholder="errands, home"
              delimiter=","
              add-on-paste
            />
          </UFormField>
        </div>

        <!-- Footer -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-default pt-4">
          <span class="text-xs text-dimmed">
            {{ task.projectKey && task.number ? `${task.projectKey}-${task.number}` : "Inbox" }}
          </span>
          <div class="flex flex-wrap items-center gap-2">
            <UButton
              type="button"
              color="error"
              variant="soft"
              icon="i-tabler-trash"
              label="Delete"
              :disabled="saving"
              @click="showDeleteConfirm = true"
            />
            <UButton
              type="button"
              color="primary"
              variant="solid"
              icon="i-tabler-check"
              label="Update"
              :loading="saving"
              @click="updateTask"
            />
          </div>
        </div>
      </div>
      <div v-else class="space-y-3" aria-busy="true">
        <USkeleton class="h-8 w-2/3" />
        <USkeleton class="h-24" />
        <USkeleton class="h-8" />
      </div>
    </template>
  </UModal>

  <UModal
    v-model:open="showDeleteConfirm"
    title="Delete task?"
    description="Are you sure you want to delete this task?"
    :dismissible="false"
  >
    <template #body>
      <div class="flex justify-end gap-2">
        <UButton
          type="button"
          color="neutral"
          variant="ghost"
          label="Cancel"
          :disabled="saving"
          @click="showDeleteConfirm = false"
        />
        <UButton
          type="button"
          color="error"
          variant="solid"
          icon="i-tabler-trash"
          label="Delete"
          :loading="saving"
          @click="removeTask"
        />
      </div>
    </template>
  </UModal>
</template>
