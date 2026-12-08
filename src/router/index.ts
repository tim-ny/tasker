import { createRouter, createWebHistory } from "vue-router";
import { useAuthStore } from "@/stores/auth";

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: "/setup",
      name: "setup",
      component: () => import("@/views/SetupView.vue"),
      meta: { guestOnly: true },
    },
    {
      path: "/login",
      name: "login",
      component: () => import("@/views/LoginView.vue"),
      meta: { guestOnly: true },
    },
    {
      path: "/",
      component: () => import("@/layouts/AppLayout.vue"),
      meta: { requiresAuth: true },
      children: [
        { path: "", redirect: "/today" },
        {
          path: "today",
          name: "today",
          component: () => import("@/views/TodayView.vue"),
          meta: { title: "Today" },
        },
        {
          path: "inbox",
          name: "inbox",
          component: () => import("@/views/InboxView.vue"),
          meta: { title: "Inbox" },
        },
        {
          path: "upcoming",
          name: "upcoming",
          component: () => import("@/views/UpcomingView.vue"),
          meta: { title: "Upcoming" },
        },
        {
          path: "overdue",
          name: "overdue",
          component: () => import("@/views/OverdueView.vue"),
          meta: { title: "Overdue" },
        },
        {
          path: "recently-completed",
          name: "recently-completed",
          component: () => import("@/views/RecentlyCompletedView.vue"),
          meta: { title: "Recently completed" },
        },
        {
          path: "projects",
          name: "projects",
          component: () => import("@/views/ProjectsView.vue"),
          meta: { title: "Projects" },
        },
        {
          path: "projects/:id",
          name: "project",
          component: () => import("@/views/ProjectView.vue"),
          meta: { title: "Project" },
        },
        {
          path: "search",
          name: "search",
          component: () => import("@/views/SearchView.vue"),
          meta: { title: "Search" },
        },
        {
          path: "notes",
          name: "notes",
          component: () => import("@/views/NotesView.vue"),
          meta: { title: "Notes" },
        },
        {
          path: "settings",
          name: "settings",
          component: () => import("@/views/SettingsView.vue"),
          meta: { title: "Settings" },
        },
      ],
    },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
});

/**
 * Route guard (spec §3): no page is reachable without a session, except
 * first-run setup and login. Bootstrap runs once, before the first decision.
 */
router.beforeEach(async (to) => {
  const auth = useAuthStore();
  if (auth.status === "unknown") await auth.bootstrap();

  const needsSetup = auth.status === "needs-setup";
  const authenticated = auth.status === "authenticated";
  const onGuestPage = Boolean(to.meta.guestOnly);

  if (needsSetup && to.name !== "setup") return { name: "setup" };
  if (authenticated && onGuestPage) return { name: "today" };
  if (!authenticated && !needsSetup && to.matched.some((r) => r.meta.requiresAuth)) {
    return { name: "login" };
  }
  return true;
});

export default router;
