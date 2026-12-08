<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import QuickAdd from "@/components/QuickAdd.vue";
import TaskDetail from "@/components/TaskDetail.vue";
import { isRouteActive } from "@/lib/navigation";
import { useTasksStore } from "@/stores/tasks";

/**
 * App shell: sidebar on desktop, header + bottom navigation on phones
 * (spec §7 — mobile-first PWA with bottom navigation), plus the global
 * quick capture (button + `n`), search entry and task detail modal.
 */
const route = useRoute();
const router = useRouter();
const tasks = useTasksStore();
const online = ref(typeof navigator === "undefined" ? true : navigator.onLine);

const pageTitle = computed(() => String(route.meta.title ?? "tasker"));
const searchBox = ref("");

const primaryNav = [
  { to: "/today", label: "Today", icon: "i-tabler-calendar-event" },
  { to: "/inbox", label: "Inbox", icon: "i-tabler-inbox" },
  { to: "/upcoming", label: "Upcoming", icon: "i-tabler-calendar-month" },
  { to: "/overdue", label: "Overdue", icon: "i-tabler-alert-circle" },
  { to: "/recently-completed", label: "Recently completed", icon: "i-tabler-check" },
  { to: "/projects", label: "Projects", icon: "i-tabler-folder" },
  { to: "/notes", label: "Notes", icon: "i-tabler-note" },
];

const mobileNav = [
  { to: "/today", label: "Today", icon: "i-tabler-calendar-event", iconActive: "i-tabler-calendar-event-filled" },
  { to: "/inbox", label: "Inbox", icon: "i-tabler-inbox", iconActive: "i-tabler-inbox-filled" },
  { to: "/projects", label: "Projects", icon: "i-tabler-folder", iconActive: "i-tabler-folder-filled" },
  { to: "/upcoming", label: "Upcoming", icon: "i-tabler-calendar-month", iconActive: "i-tabler-calendar-month-filled" },
  { to: "/settings", label: "Settings", icon: "i-tabler-settings", iconActive: "i-tabler-settings-filled" },
];

function submitSearch() {
  const q = searchBox.value.trim();
  router.push({ name: "search", query: q ? { q } : {} });
}

function onOffline(): void {
  online.value = false;
}

function onOnline(): void {
  online.value = true;
  void tasks.refreshAll();
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

/** `n` opens quick capture anywhere (spec §7 keyboard shortcut). */
function onKeydown(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (isTypingTarget(event.target)) return;
  if (event.key === "n" || event.key === "N") {
    event.preventDefault();
    tasks.quickAddOpen = true;
  }
}

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  window.addEventListener("offline", onOffline);
  window.addEventListener("online", onOnline);
});
onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  window.removeEventListener("offline", onOffline);
  window.removeEventListener("online", onOnline);
});
</script>

<template>
  <div class="flex min-h-dvh bg-default text-default">
    <!-- Desktop sidebar -->
    <aside class="hidden w-60 shrink-0 flex-col border-r border-default bg-muted/60 lg:flex">
      <div class="flex h-14 items-center gap-3 border-b border-default px-4">
        <img src="/favicon.svg" alt="" class="size-8 shrink-0 rounded-md" />
        <span class="text-base font-bold tracking-tight">Tasker</span>
      </div>

      <div class="p-2">
        <UButton
          block
          color="primary"
          variant="solid"
          icon="i-tabler-plus"
          label="Quick capture"
          class="justify-start shadow-sm"
          @click="tasks.quickAddOpen = true"
        />
        <UInput
          v-model="searchBox"
          class="mt-2 w-full"
          size="sm"
          icon="i-tabler-search"
          placeholder="Search  ( / )"
          @keydown.enter="submitSearch"
        />
      </div>

      <nav class="flex-1 space-y-0.5 overflow-y-auto p-2">
        <RouterLink
          v-for="item in primaryNav"
          :key="item.to"
          :to="item.to"
          custom
          v-slot="{ href, navigate }"
        >
          <ULink
            :href="href"
            class="flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-elevated hover:text-highlighted"
            :class="
              isRouteActive(item.to, route.path) ? 'bg-elevated font-medium text-highlighted' : 'text-muted'
            "
            :active="isRouteActive(item.to, route.path)"
            :aria-current="isRouteActive(item.to, route.path) ? 'page' : undefined"
            @click="navigate"
          >
            <UIcon :name="item.icon" class="size-4 shrink-0" />
            {{ item.label }}
          </ULink>
        </RouterLink>
      </nav>

      <div class="space-y-0.5 border-t border-default p-2">
        <RouterLink
          to="/settings"
          custom
          v-slot="{ href, navigate }"
        >
          <ULink
            :href="href"
            class="flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-elevated hover:text-highlighted"
            :class="
              isRouteActive('/settings', route.path) ? 'bg-elevated font-medium text-highlighted' : 'text-muted'
            "
            :active="isRouteActive('/settings', route.path)"
            :aria-current="isRouteActive('/settings', route.path) ? 'page' : undefined"
            @click="navigate"
          >
            <UIcon name="i-tabler-settings" class="size-4 shrink-0" />
            Settings
          </ULink>
        </RouterLink>
      </div>
    </aside>

    <!-- Content column -->
    <div class="flex min-w-0 flex-1 flex-col">
      <!-- Mobile header -->
      <header
        class="sticky top-0 z-10 flex h-14 shrink-0 items-center justify-between border-b border-default bg-default/85 px-4 backdrop-blur lg:hidden"
      >
        <span class="text-base font-semibold">{{ pageTitle }}</span>
        <div class="flex items-center gap-1">
          <UButton
            color="neutral"
            variant="ghost"
            square
            aria-label="Search"
            @click="router.push({ name: 'search' })"
          >
            <UIcon name="i-tabler-search" class="size-5" />
          </UButton>
        </div>
      </header>

      <div
        v-if="!online"
        role="status"
        class="mx-4 mt-3 rounded-lg border border-warning bg-warning/10 px-4 py-2 text-sm text-warning lg:mx-6"
      >
        <strong>Offline.</strong> Cached content may be shown; changes need a connection.
      </div>

      <main class="min-w-0 flex-1 pb-24 lg:pb-8">
        <RouterView />
      </main>
    </div>

    <!-- Mobile quick-capture FAB (above the bottom nav) -->
    <button
      type="button"
      class="fixed bottom-20 right-4 z-30 flex size-14 items-center justify-center rounded-full bg-primary p-0 text-inverted shadow-lg transition-transform active:scale-95 lg:hidden"
      aria-label="Quick capture"
      @click="tasks.quickAddOpen = true"
    >
      <UIcon name="i-tabler-plus" class="size-6 shrink-0" aria-hidden="true" />
    </button>

    <!-- Mobile bottom navigation -->
    <nav
      class="fixed inset-x-0 bottom-0 z-30 border-t border-default bg-default/90 backdrop-blur lg:hidden"
      style="padding-bottom: env(safe-area-inset-bottom)"
      aria-label="Primary"
    >
      <div class="grid h-16 grid-cols-5">
        <RouterLink
          v-for="item in mobileNav"
          :key="item.to"
          :to="item.to"
          custom
          v-slot="{ href, navigate }"
        >
          <ULink
            :href="href"
            class="flex flex-col items-center justify-center gap-1 text-[11px] transition-colors"
            :class="isRouteActive(item.to, route.path) ? 'font-medium text-highlighted' : 'text-muted'"
            :active="isRouteActive(item.to, route.path)"
            :aria-current="isRouteActive(item.to, route.path) ? 'page' : undefined"
            @click="navigate"
          >
            <UIcon
              :name="isRouteActive(item.to, route.path) ? item.iconActive : item.icon"
              class="size-5"
            />
            <span>{{ item.label }}</span>
          </ULink>
        </RouterLink>
      </div>
    </nav>

    <!-- Global overlays -->
    <QuickAdd v-model:open="tasks.quickAddOpen" />
    <TaskDetail
      :open="tasks.detailTaskId !== null"
      @update:open="(isOpen) => !isOpen && tasks.closeDetail()"
    />
  </div>
</template>
