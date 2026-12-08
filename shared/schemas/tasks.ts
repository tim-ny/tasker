import { z } from "zod";

/**
 * Shared API contract for tasks, projects and spaces (spec §6).
 * Used by the Worker (validation) and the frontend (form types).
 */

export const prioritySchema = z.enum(["none", "low", "medium", "high", "urgent"]);
export type Priority = z.infer<typeof prioritySchema>;

export type StatusCategory = "todo" | "in_progress" | "done";

/** Repeat schedule for a recurring task. `after_completion.days` counts calendar days. */
export const recurrenceSchema = z.discriminatedUnion("frequency", [
  z.object({ frequency: z.literal("daily") }),
  z.object({ frequency: z.literal("weekly") }),
  z.object({ frequency: z.literal("monthly") }),
  z.object({
    frequency: z.literal("after_completion"),
    days: z.number().int().min(1).max(3650),
  }),
]);
export type Recurrence = z.infer<typeof recurrenceSchema>;

const isoDateTime = z.iso.datetime({ offset: true });
const isoDate = z.iso.date();

/** POST /api/tasks — quick capture needs nothing but a title. */
export const taskCreateSchema = z.object({
  title: z.string().trim().min(1).max(500),
  /** Omitted/null = Inbox (spec §4). */
  projectId: z.uuid().nullish(),
  contentMd: z.string().max(100_000).nullish(),
  priority: prioritySchema.default("none"),
  /** Defaults to the workflow's first `todo` status when the task has a project. */
  statusId: z.uuid().nullish(),
  dueAt: isoDateTime.nullish(),
  dueHasTime: z.boolean().default(false),
  /** The day I plan to work on it ("do date"), a plain calendar date. */
  scheduledFor: isoDate.nullish(),
  /** Repeat schedule; null/omitted creates a one-off task. */
  recurrence: recurrenceSchema.nullish(),
  /** Tag paths (e.g. `errands` or `work/clients/acme`); created on demand. */
  tags: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
});
export type TaskCreateInput = z.input<typeof taskCreateSchema>;
export type TaskCreateData = z.output<typeof taskCreateSchema>;

/**
 * PATCH /api/tasks/:id — any subset. `projectId: null` moves the task to the
 * Inbox; `completed` toggles done state (and aligns the status, see routes).
 */
export const taskUpdateSchema = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  projectId: z.uuid().nullish(),
  contentMd: z.string().max(100_000).nullish(),
  priority: prioritySchema.optional(),
  statusId: z.uuid().nullish(),
  dueAt: isoDateTime.nullish(),
  dueHasTime: z.boolean().optional(),
  scheduledFor: isoDate.nullish(),
  recurrence: recurrenceSchema.nullish(),
  isPinned: z.boolean().optional(),
  completed: z.boolean().optional(),
  /** Owner's local calendar date used to schedule `after_completion` repeats. */
  completionDate: isoDate.optional(),
  tags: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
});
export type TaskUpdateInput = z.input<typeof taskUpdateSchema>;

/**
 * GET /api/tasks — smart views filter on a window the CLIENT computes in its
 * own timezone (spec §5: keep the owner's timezone at the edges).
 * `from`/`to` bound `due_at`; `date` is the client's local calendar date for
 * `scheduled_for`.
 */
export const taskListQuerySchema = z.object({
  view: z.enum(["today", "upcoming", "overdue", "inbox", "all", "completed"]).default("all"),
  projectId: z.uuid().optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  date: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type TaskListQuery = z.output<typeof taskListQuerySchema>;

/** POST /api/projects — `key` is derived from the name when omitted. */
export const projectCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  spaceId: z.uuid().nullish(),
  key: z
    .string()
    .trim()
    .min(2)
    .max(10)
    .regex(/^[A-Za-z][A-Za-z0-9]*$/, "Keys are letters and digits, starting with a letter")
    .optional(),
  descriptionMd: z.string().max(100_000).nullish(),
});
export type ProjectCreateInput = z.input<typeof projectCreateSchema>;

/** PATCH /api/projects/:id — any subset; `status: "archived"` archives it. */
export const projectUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  descriptionMd: z.string().max(100_000).nullish(),
  spaceId: z.uuid().nullish(),
  status: z.enum(["planned", "active", "paused", "completed", "archived"]).optional(),
});
export type ProjectUpdateInput = z.input<typeof projectUpdateSchema>;

export const spaceCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
});

// ── DTOs returned by the API ────────────────────────────────────────────────

export interface TagDto {
  id: string;
  name: string;
  path: string;
  color: string | null;
}

export interface TaskDto {
  id: string;
  title: string;
  contentMd: string | null;
  priority: Priority;
  projectId: string | null;
  projectKey: string | null;
  statusId: string | null;
  statusName: string | null;
  statusCategory: StatusCategory | null;
  dueAt: string | null;
  dueHasTime: boolean;
  scheduledFor: string | null;
  recurrence: Recurrence | null;
  isPinned: boolean;
  completedAt: string | null;
  number: number | null;
  rank: string | null;
  tags: TagDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDto {
  id: string;
  key: string;
  name: string;
  descriptionMd: string | null;
  spaceId: string | null;
  workflowId: string | null;
  status: string;
  rank: string | null;
  /** Open (not completed, not deleted/archived) task count. */
  openCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SpaceDto {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  rank: string | null;
  createdAt: string;
}

export interface StatusDto {
  id: string;
  name: string;
  category: StatusCategory;
  color: string | null;
  rank: string;
}

export interface SearchHitDto {
  id: string;
  title: string;
  projectId: string | null;
  projectKey: string | null;
  priority: Priority;
  completedAt: string | null;
  dueAt: string | null;
}
