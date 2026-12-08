import { defineStore } from "pinia";
import { api } from "@/lib/api";
import { dayBounds } from "@/lib/date";
import type { TaskCreateInput, TaskDto, TaskUpdateInput } from "../../shared/schemas/tasks";

/**
 * Task lists and mutations (spec §4/§7).
 *
 * Lists are cached in memory keyed by view (or `project:<id>`), so navigating
 * back renders instantly while a background refresh reconciles ranks and
 * server-computed fields. Toggling/completing is optimistic: the UI updates
 * first, the API confirms after, and a failure rolls back by refetching.
 */

export type TaskView = "today" | "upcoming" | "overdue" | "inbox" | "all";

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export const useTasksStore = defineStore("tasks", {
  state: () => ({
    lists: {} as Record<string, TaskDto[]>,
    /** Query string per list key, kept so refreshAll() can refetch silently. */
    queries: {} as Record<string, string>,
    loading: {} as Record<string, boolean>,
    detailTaskId: null as string | null,
    detailTask: null as TaskDto | null,
    quickAddOpen: false,
    searchResults: null as TaskDto[] | null,
    searchQuery: "",
  }),

  actions: {
    buildQuery(view: TaskView, projectId?: string): string {
      const params = new URLSearchParams({ view });
      if (projectId) params.set("projectId", projectId);
      if (view === "today" || view === "upcoming" || view === "overdue") {
        // Day boundaries are computed in the owner's timezone (spec §5)
        const bounds = dayBounds();
        params.set("from", bounds.from);
        params.set("to", bounds.to);
        params.set("date", bounds.date);
      }
      return params.toString();
    },

    async load(view: TaskView, projectId?: string) {
      const key = projectId ? `project:${projectId}` : view;
      const qs = this.buildQuery(view, projectId);
      this.queries[key] = qs;
      await this.fetchList(key, qs, true);
    },

    async fetchList(key: string, qs: string, showLoading: boolean) {
      if (showLoading) this.loading[key] = true;
      try {
        const { tasks } = await api.get<{ tasks: TaskDto[] }>(`/api/tasks?${qs}`);
        this.lists[key] = tasks;
      } finally {
        if (showLoading) this.loading[key] = false;
      }
    },

    /** Refetch every list already in memory — silent, no loading flags. */
    async refreshAll() {
      await Promise.allSettled(
        Object.entries(this.queries).map(([key, qs]) => this.fetchList(key, qs, false)),
      );
    },

    findTask(id: string): TaskDto | null {
      for (const list of Object.values(this.lists)) {
        const found = list.find((t) => t.id === id);
        if (found) return found;
      }
      return null;
    },

    replaceTask(next: TaskDto) {
      for (const [key, list] of Object.entries(this.lists)) {
        const index = list.findIndex((t) => t.id === next.id);
        if (index !== -1) {
          const copy = [...list];
          copy[index] = next;
          this.lists[key] = copy;
        }
      }
      if (this.searchResults) this.searchResults = this.searchResults.map((t) => (t.id === next.id ? next : t));
      if (this.detailTask?.id === next.id) this.detailTask = next;
    },

    /** Optimistic local apply. `tags` are skipped — the refresh reconciles them. */
    applyLocal(id: string, patch: TaskUpdateInput) {
      const defined: Record<string, unknown> = {};
      for (const [field, value] of Object.entries(patch)) {
        if (field === "completed" || field === "completionDate" || field === "tags" || value === undefined) continue;
        defined[field] = value;
      }
      const completed = patch.completed;

      const apply = (t: TaskDto): TaskDto => {
        if (t.id !== id) return t;
        const merged = { ...t, ...defined } as TaskDto;
        if (completed !== undefined) {
          merged.completedAt = completed ? new Date().toISOString() : null;
        }
        return merged;
      };

      for (const [key, list] of Object.entries(this.lists)) this.lists[key] = list.map(apply);
      if (this.searchResults) this.searchResults = this.searchResults.map(apply);
      if (this.detailTask) this.detailTask = apply(this.detailTask);
    },

    async create(input: TaskCreateInput) {
      await api.post("/api/tasks", input);
      await this.refreshAll();
    },

    async patch(id: string, patch: TaskUpdateInput) {
      const beforeLists = clone(this.lists);
      const beforeDetail = this.detailTask;
      const beforeSearchResults = clone(this.searchResults);
      this.applyLocal(id, patch);
      try {
        const { task } = await api.patch<{ task: TaskDto }>(`/api/tasks/${id}`, patch);
        this.replaceTask(task);
        void this.refreshAll();
      } catch (e) {
        this.lists = beforeLists;
        this.detailTask = beforeDetail;
        this.searchResults = beforeSearchResults;
        throw e;
      }
    },

    async reorder(id: string, target: { statusId: string | null; index: number }) {
      try {
        await api.patch(`/api/tasks/${id}/reorder`, target);
        await this.refreshAll();
      } catch (e) {
        await this.refreshAll().catch(() => undefined); // reconcile failed local DnD
        throw e;
      }
    },

    async remove(id: string) {
      const beforeLists = clone(this.lists);
      const beforeDetail = this.detailTask;
      for (const [key, list] of Object.entries(this.lists)) {
        this.lists[key] = list.filter((t) => t.id !== id);
      }
      if (this.detailTask?.id === id) this.detailTask = null;
      try {
        await api.del(`/api/tasks/${id}`);
        void this.refreshAll();
      } catch (e) {
        this.lists = beforeLists;
        this.detailTask = beforeDetail;
        throw e;
      }
    },

    async openDetail(id: string) {
      const toast = useToast();
      this.detailTaskId = id;
      // Show the cached copy immediately, then reconcile with the server
      this.detailTask = this.findTask(id);
      try {
        const { task } = await api.get<{ task: TaskDto }>(`/api/tasks/${id}`);
        if (this.detailTaskId === id) {
          this.detailTask = task;
          toast.add({ title: "Task opened.", color: "neutral" });
        }
      } catch {
        toast.add({ title: "Could not load the task.", color: "error" });
        if (!this.detailTask) this.closeDetail();
      }
    },

    closeDetail() {
      this.detailTaskId = null;
      this.detailTask = null;
    },

    async search(q: string) {
      this.searchQuery = q;
      if (!q.trim()) {
        this.searchResults = [];
        return;
      }
      const { tasks } = await api.get<{ tasks: TaskDto[] }>(
        `/api/tasks/search?q=${encodeURIComponent(q.trim())}`,
      );
      this.searchResults = tasks;
    },
  },
});
