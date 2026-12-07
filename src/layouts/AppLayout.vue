<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import QuickAdd from "@/components/QuickAdd.vue";
import TaskDetail from "@/components/TaskDetail.vue";
import { useAuthStore } from "@/stores/auth";
import { useTasksStore } from "@/stores/tasks";
import { cycleTheme, themeMode } from "@/lib/theme";

/**
 * App shell: sidebar on desktop, header + bottom navigation on phones
 * (spec §7 — mobile-first PWA with bottom navigation), plus the global
 * quick capture (button + `n`), search entry and task detail modal.
 */
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const tasks = useTasksStore();

const pageTitle = computed(() => String(route.meta.title ?? "tasker"));
const searchBox = ref("");

const primaryNav = [
  { to: "/today", label: "Today", icon: "i-tabler-calendar-event" },
  { to: "/inbox", label: "Inbox", icon: "i-tabler-inbox" },
  { to: "/upcoming", label: "Upcoming", icon: "i-tabler-calendar-month" },
  { to: "/overdue", label: "Overdue", icon: "i-tabler-alert-circle" },
  { to: "/projects", label: "Projects", icon: "i-tabler-folder" },
  { to: "/notes", label: "Notes", icon: "i-tabler-note" },
];

const mobileNav = [
  { to: "/today", label: "Today", icon: "i-tabler-calendar-event" },
  { to: "/inbox", label: "Inbox", icon: "i-tabler-inbox" },
  { to: "/projects", label: "Projects", icon: "i-tabler-folder" },
  { to: "/upcoming", label: "Upcoming", icon: "i-tabler-calendar-month" },
  { to: "/settings", label: "Settings", icon: "i-tabler-settings" },
];

const themeIcon = computed(() =>
  themeMode.value === "system"
    ? "i-tabler-device-desktop"
    : themeMode.value === "dark"
      ? "i-tabler-moon"
      : "i-tabler-sun",
);
const themeLabel = computed(() =>
  themeMode.value === "system"
    ? "Theme: system"
    : themeMode.value === "dark"
      ? "Theme: dark — click for light"
      : "Theme: light — click for dark",
);

function submitSearch() {
  const q = searchBox.value.trim();
  router.push({ name: "search", query: q ? { q } : {} });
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

onMounted(() => window.addEventListener("keydown", onKeydown));
onUnmounted(() => window.removeEventListener("keydown", onKeydown));

async function logout() {
  await auth.logout();
  router.push({ name: "login" });
}
</script>

<template>
  <div class="flex min-h-dvh bg-default text-default">
    <!-- Desktop sidebar -->
    <aside class="hidden w-60 shrink-0 flex-col border-r border-default bg-muted/60 lg:flex">
      <div class="flex h-14 items-center border-b border-default px-4">
        <span class="text-sm font-semibold tracking-tight">tasker</span>
      </div>

      <div class="p-2">
        <UButton
          block
          color="neutral"
          variant="soft"
          icon="i-tabler-plus"
          label="Quick capture"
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
          v-slot="{ href, navigate, isActive }"
        >
          <ULink
            :href="href"
            class="flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-elevated hover:text-highlighted"
            :class="
              isActive ? 'bg-elevated font-medium text-highlighted' : 'text-muted'
            "
            :aria-current="isActive ? 'page' : undefined"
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
          v-slot="{ href, navigate, isActive }"
        >
          <ULink
            :href="href"
            class="flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-elevated hover:text-highlighted"
            :class="
              isActive ? 'bg-elevated font-medium text-highlighted' : 'text-muted'
            "
            :aria-current="isActive ? 'page' : undefined"
            @click="navigate"
          >
            <UIcon name="i-tabler-settings" class="size-4 shrink-0" />
            Settings
          </ULink>
        </RouterLink>
        <UButton
          block
          color="neutral"
          variant="ghost"
          :icon="themeIcon"
          label="Appearance"
          :title="themeLabel"
          class="justify-start"
          @click="cycleTheme()"
        />
        <UButton
          block
          color="neutral"
          variant="ghost"
          icon="i-tabler-logout"
          label="Log out"
          class="justify-start"
          @click="logout()"
        />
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
          <UButton
            color="neutral"
            variant="ghost"
            square
            :aria-label="themeLabel"
            :title="themeLabel"
            @click="cycleTheme()"
          >
            <UIcon :name="themeIcon" class="size-5" />
          </UButton>
        </div>
      </header>

      <main class="min-w-0 flex-1 pb-24 lg:pb-8">
        <RouterView />
      </main>
    </div>

    <!-- Mobile quick-capture FAB (above the bottom nav) -->
    <UButton
      class="fixed bottom-20 right-4 z-30 size-14 rounded-full shadow-lg transition-transform active:scale-95 lg:hidden"
      icon="i-tabler-plus"
      square
      aria-label="Quick capture"
      @click="tasks.quickAddOpen = true"
    />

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
          v-slot="{ href, navigate, isActive }"
        >
          <ULink
            :href="href"
            class="flex flex-col items-center justify-center gap-1 text-[11px] transition-colors"
            :class="isActive ? 'font-medium text-highlighted' : 'text-muted'"
            :aria-current="isActive ? 'page' : undefined"
            @click="navigate"
          >
            <UIcon :name="item.icon" class="size-5" />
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
