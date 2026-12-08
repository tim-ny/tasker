<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import TaskList from "@/components/TaskList.vue";
import { useTasksStore } from "@/stores/tasks";

/** Task search across titles and descriptions (spec §4). */
const route = useRoute();
const router = useRouter();
const tasks = useTasksStore();

const query = ref(String(route.query.q ?? ""));
const searching = ref(false);
let debounce: ReturnType<typeof setTimeout> | null = null;

const results = computed(() => tasks.searchResults);

async function runSearch(q: string) {
  if (!q.trim()) {
    tasks.searchResults = [];
    return;
  }
  searching.value = true;
  try {
    await tasks.search(q);
  } finally {
    searching.value = false;
  }
}

onMounted(() => {
  if (query.value) void runSearch(query.value);
});

watch(query, (value) => {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => {
    // Keep the URL shareable without spamming history
    router.replace({ name: "search", query: value ? { q: value } : {} });
    void runSearch(value);
  }, 300);
});

watch(
  () => route.query.q,
  (q) => {
    const next = String(q ?? "");
    if (next !== query.value) query.value = next;
  },
);
</script>

<template>
  <div class="mx-auto w-full max-w-7xl space-y-4 px-4 py-5 sm:px-6 lg:px-8">
    <h1 class="hidden text-2xl font-semibold tracking-tight lg:block">Search</h1>

    <UInput
      v-model="query"
      class="w-full"
      size="lg"
      icon="i-tabler-search"
      placeholder="Search tasks…"
      autofocus
    />

    <p v-if="query.trim() && results && !searching" class="text-sm text-muted">
      {{ results.length }} result{{ results.length === 1 ? "" : "s" }} for “{{ query.trim() }}”
    </p>

    <TaskList
      v-if="results && results.length > 0"
      :tasks="results"
      view-key="search"
      @select="tasks.openDetail($event.id)"
    />
    <TaskList
      v-else-if="results && !searching && query.trim()"
      :tasks="[]"
      view-key="search"
      empty-icon="i-tabler-search-off"
      empty-title="No matching tasks"
      empty-hint="Try a different word — titles and descriptions are both searched."
      @select="tasks.openDetail($event.id)"
    />
    <div v-else-if="!query.trim()" class="px-1 text-sm text-dimmed">
      Start typing to search every task.
    </div>
  </div>
</template>
