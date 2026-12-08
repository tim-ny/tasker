import { Hono } from "hono";
import { z } from "zod";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import {
  searchQuerySchema,
  taskCreateSchema,
  taskListQuerySchema,
  taskUpdateSchema,
  type Recurrence,
  type TagDto,
  type TaskDto,
} from "../../shared/schemas/tasks";
import { transaction, withDatabase, type Db } from "../db/client";
import {
  activityLog,
  projects,
  recurrenceRules,
  statuses,
  taggings,
  tags,
  tasks,
  workflows,
  type ActivityAction,
  type StatusCategory,
  type Task,
} from "../db/schema";
import type { Env } from "../env";
import { logActivity } from "../lib/activity";
import { badRequest, notFound, RouteError } from "../lib/http";
import { nextOccurrenceSchedule, recurrenceFromRule, recurrenceToRule } from "../lib/recurrence";
import { padRank, rankAtEnd } from "../lib/rank";
import type { AuthVariables } from "../middleware/auth";

/**
 * Tasks API (spec §4/§6): smart views (Today/Upcoming/Overdue/Inbox), CRUD,
 * tags, completion ↔ status alignment, search and activity history.
 *
 * Timezone rule (spec §5): the server never interprets dates. The CLIENT
 * sends the window bounds (`from`/`to` as instants, `date` as its local
 * calendar date), so all day math happens in the owner's timezone.
 */

type Ctx = { Bindings: Env; Variables: AuthVariables };

type TaskRow = {
  t: Task;
  projectKey: string | null;
  statusName: string | null;
  statusCategory: StatusCategory | null;
};

type Change = { field: string; from: unknown; to: unknown; action?: ActivityAction };

const TASK_SELECT = {
  t: tasks,
  projectKey: projects.key,
  statusName: statuses.name,
  statusCategory: statuses.category,
} as const;

/** Views whose window is a local calendar day — they require client bounds. */
const DATE_VIEWS = new Set(["today", "upcoming", "overdue"]);

// ── helpers ────────────────────────────────────────────────────────────────

async function loadTagsFor(db: Db, taskIds: string[]): Promise<Map<string, TagDto[]>> {
  const map = new Map<string, TagDto[]>();
  if (taskIds.length === 0) return map;
  const rows = await db
    .select({ entityId: taggings.entityId, id: tags.id, name: tags.name, path: tags.path, color: tags.color })
    .from(taggings)
    .innerJoin(tags, eq(taggings.tagId, tags.id))
    .where(and(eq(taggings.entityType, "task"), inArray(taggings.entityId, taskIds)))
    .orderBy(asc(tags.path));
  for (const row of rows) {
    const list = map.get(row.entityId) ?? [];
    list.push({ id: row.id, name: row.name, path: row.path, color: row.color });
    map.set(row.entityId, list);
  }
  return map;
}

function toDto(row: TaskRow, tagList: TagDto[], recurrence: Recurrence | null): TaskDto {
  const t = row.t;
  return {
    id: t.id,
    title: t.title,
    contentMd: t.contentMd,
    priority: t.priority,
    projectId: t.projectId,
    projectKey: row.projectKey,
    statusId: t.statusId,
    statusName: row.statusName,
    statusCategory: row.statusCategory,
    dueAt: t.dueAt?.toISOString() ?? null,
    dueHasTime: t.dueHasTime,
    scheduledFor: t.scheduledFor,
    recurrence,
    isPinned: t.isPinned,
    completedAt: t.completedAt?.toISOString() ?? null,
    number: t.number,
    rank: t.rank,
    tags: tagList,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

async function toTaskDtos(db: Db, rows: TaskRow[]): Promise<TaskDto[]> {
  const tagMap = await loadTagsFor(
    db,
    rows.map((r) => r.t.id),
  );

  const recurrenceIds = [...new Set(rows.map((r) => r.t.recurrenceId).filter((id): id is string => id !== null))];
  const recurrenceMap = new Map<string, Recurrence>();
  if (recurrenceIds.length > 0) {
    const rules = await db
      .select({ id: recurrenceRules.id, rrule: recurrenceRules.rrule, mode: recurrenceRules.mode })
      .from(recurrenceRules)
      .where(inArray(recurrenceRules.id, recurrenceIds));
    for (const rule of rules) {
      const recurrence = recurrenceFromRule(rule.rrule, rule.mode);
      if (recurrence) recurrenceMap.set(rule.id, recurrence);
    }
  }

  return rows.map((r) =>
    toDto(
      r,
      tagMap.get(r.t.id) ?? [],
      r.t.recurrenceId ? (recurrenceMap.get(r.t.recurrenceId) ?? null) : null,
    ),
  );
}

async function loadTask(db: Db, id: string): Promise<TaskDto | null> {
  const rows = await db
    .select(TASK_SELECT)
    .from(tasks)
    .leftJoin(projects, eq(tasks.projectId, projects.id))
    .leftJoin(statuses, eq(tasks.statusId, statuses.id))
    .where(and(eq(tasks.id, id), isNull(tasks.deletedAt)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return (await toTaskDtos(db, [row]))[0] ?? null;
}

function scopeConds(projectId: string | null, statusId: string | null): SQL[] {
  return [
    projectId === null ? isNull(tasks.projectId) : eq(tasks.projectId, projectId),
    statusId === null ? isNull(tasks.statusId) : eq(tasks.statusId, statusId),
  ];
}

/** Rank that appends a task to the end of its (project, status) scope. */
async function endRank(db: Db, projectId: string | null, statusId: string | null): Promise<string> {
  const rows = await db
    .select({ rank: tasks.rank })
    .from(tasks)
    .where(and(...scopeConds(projectId, statusId), isNull(tasks.deletedAt)))
    .orderBy(sql`${tasks.rank} desc nulls last`)
    .limit(1);
  return rankAtEnd(rows[0]?.rank ?? null);
}

async function defaultWorkflowId(db: Db): Promise<string | null> {
  const rows = await db
    .select({ id: workflows.id })
    .from(workflows)
    .where(eq(workflows.isDefault, true))
    .limit(1);
  return rows[0]?.id ?? null;
}

async function getStatus(
  db: Db,
  statusId: string,
): Promise<{ workflowId: string; category: StatusCategory } | null> {
  const rows = await db
    .select({ workflowId: statuses.workflowId, category: statuses.category })
    .from(statuses)
    .where(eq(statuses.id, statusId))
    .limit(1);
  return rows[0] ?? null;
}

/** First status of a workflow in a category (by rank). */
async function firstStatus(
  db: Db,
  workflowId: string,
  category: StatusCategory,
): Promise<string | null> {
  const rows = await db
    .select({ id: statuses.id })
    .from(statuses)
    .where(and(eq(statuses.workflowId, workflowId), eq(statuses.category, category)))
    .orderBy(asc(statuses.rank))
    .limit(1);
  return rows[0]?.id ?? null;
}

const RECURRENCE_REQUIRES_SCHEDULE = "Recurring tasks need a scheduled day or due date.";

function hasSchedule(scheduledFor: string | null, dueAt: Date | string | null): boolean {
  return scheduledFor !== null && scheduledFor !== "" ? true : dueAt !== null;
}

/** Rejects a status that does not belong to the effective workflow. */
async function validateStatus(
  db: Db,
  statusId: string,
  projectWorkflowId: string | null,
): Promise<string> {
  const status = await getStatus(db, statusId);
  if (!status) throw badRequest("Unknown status.");
  const effective = projectWorkflowId ?? (await defaultWorkflowId(db));
  if (effective === null || status.workflowId !== effective) {
    throw badRequest("Status belongs to another workflow.");
  }
  return statusId;
}

/** `includeArchived` — workflow resolution reads the task's current project. */
async function getProject(db: Db, id: string, includeArchived: boolean) {
  const cond = includeArchived ? eq(projects.id, id) : and(eq(projects.id, id), isNull(projects.archivedAt));
  const rows = await db.select().from(projects).where(cond).limit(1);
  return rows[0] ?? null;
}

async function createRecurrenceRule(db: Db, recurrence: Recurrence): Promise<string> {
  const inserted = await db.insert(recurrenceRules).values(recurrenceToRule(recurrence)).returning({ id: recurrenceRules.id });
  const id = inserted[0]?.id;
  if (!id) throw new RouteError(500, "internal", "Internal server error.");
  return id;
}

/** Find-or-create tags by path; returns tag ids in input order. */
async function resolveTags(db: Db, paths: string[]): Promise<string[]> {
  const unique = [...new Set(paths.map((p) => p.trim()).filter(Boolean))];
  const ids: string[] = [];
  for (const path of unique) {
    const existing = await db.select({ id: tags.id }).from(tags).where(eq(tags.path, path)).limit(1);
    if (existing[0]) {
      ids.push(existing[0].id);
      continue;
    }
    const name = path.split("/").pop() ?? path;
    const inserted = await db.insert(tags).values({ name, path }).returning({ id: tags.id });
    const newId = inserted[0]?.id;
    if (!newId) throw new RouteError(500, "internal", "Internal server error.");
    ids.push(newId);
  }
  return ids;
}

async function replaceTags(db: Db, taskId: string, paths: string[]): Promise<void> {
  await db
    .delete(taggings)
    .where(and(eq(taggings.entityType, "task"), eq(taggings.entityId, taskId)));
  const tagIds = await resolveTags(db, paths);
  if (tagIds.length > 0) {
    await db.insert(taggings).values(
      tagIds.map((tagId) => ({ tagId, entityType: "task" as const, entityId: taskId })),
    );
  }
}

async function createNextOccurrence(
  db: Db,
  originalId: string,
  source: {
    title: string;
    contentMd: string | null;
    priority: Task["priority"];
    projectId: string | null;
    scheduledFor: string | null;
    dueAt: Date | null;
    dueHasTime: boolean;
  },
  recurrenceId: string,
  recurrence: Recurrence,
  completedAt: Date,
  completionDate: string,
): Promise<void> {
  // Legacy unscheduled recurring tasks can complete, but cannot spawn more.
  if (!source.scheduledFor && !source.dueAt) return;

  const schedule = nextOccurrenceSchedule(
    { scheduledFor: source.scheduledFor, dueAt: source.dueAt },
    recurrence,
    completedAt,
    completionDate,
  );
  const project = source.projectId ? await getProject(db, source.projectId, true) : null;
  const statusId = project?.workflowId ? await firstStatus(db, project.workflowId, "todo") : null;
  const number = project ? await mintTaskNumber(db, project.id) : null;
  const rank = await endRank(db, source.projectId, statusId);

  const inserted = await db
    .insert(tasks)
    .values({
      projectId: source.projectId,
      number,
      statusId,
      recurrenceId,
      title: source.title,
      contentMd: source.contentMd,
      priority: source.priority,
      scheduledFor: schedule.scheduledFor,
      dueAt: schedule.dueAt,
      dueHasTime: source.dueHasTime,
      rank,
    })
    .returning({ id: tasks.id });
  const nextId = inserted[0]?.id;
  if (!nextId) throw new RouteError(500, "internal", "Internal server error.");

  const currentTags = await db
    .select({ tagId: taggings.tagId })
    .from(taggings)
    .where(and(eq(taggings.entityType, "task"), eq(taggings.entityId, originalId)));
  if (currentTags.length > 0) {
    await db.insert(taggings).values(
      currentTags.map((tag) => ({ tagId: tag.tagId, entityType: "task" as const, entityId: nextId })),
    );
  }

  await logActivity(db, {
    entityType: "task",
    entityId: nextId,
    action: "created",
    newValue: { title: source.title },
    source: "recurrence",
  });
}

/** Atomic bump of the project's task counter; returns the minted number. */
async function mintTaskNumber(db: Db, projectId: string): Promise<number> {
  const bumped = await db
    .update(projects)
    .set({ nextTaskNumber: sql`${projects.nextTaskNumber} + 1`, updatedAt: new Date() })
    .where(eq(projects.id, projectId))
    .returning({ n: projects.nextTaskNumber });
  const next = bumped[0]?.n;
  if (next === undefined) throw badRequest("Unknown project.");
  return next - 1;
}

function isUuid(value: string): boolean {
  return z.uuid().safeParse(value).success;
}

const sameInstant = (a: unknown, b: unknown): boolean =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;

// ── routes ─────────────────────────────────────────────────────────────────

export const taskRoutes = new Hono<Ctx>()
  // Static path first: /search must not be swallowed by /:id
  .get("/search", async (c) => {
    const parsed = searchQuerySchema.safeParse({ q: c.req.query("q") });
    if (!parsed.success) throw badRequest("Provide a search query (q).");
    // Escape LIKE wildcards so user input matches literally
    const pattern = `%${parsed.data.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

    const results = await withDatabase(c.env, async (db) => {
      const rows = await db
        .select(TASK_SELECT)
        .from(tasks)
        .leftJoin(projects, eq(tasks.projectId, projects.id))
        .leftJoin(statuses, eq(tasks.statusId, statuses.id))
        .where(
          and(
            isNull(tasks.deletedAt),
            isNull(tasks.archivedAt),
            or(
              sql`${tasks.title} LIKE ${pattern} ESCAPE '\\'`,
              sql`${tasks.contentMd} LIKE ${pattern} ESCAPE '\\'`,
            ),
          ),
        )
        // Open tasks first (NULLS FIRST under DESC), then most recent
        .orderBy(desc(tasks.completedAt), desc(tasks.updatedAt))
        .limit(50);
      return toTaskDtos(db, rows);
    });
    return c.json({ tasks: results });
  })

  .get("/", async (c) => {
    const parsed = taskListQuerySchema.safeParse({
      view: c.req.query("view") ?? undefined,
      projectId: c.req.query("projectId") ?? undefined,
      from: c.req.query("from") ?? undefined,
      to: c.req.query("to") ?? undefined,
      date: c.req.query("date") ?? undefined,
      limit: c.req.query("limit") ?? undefined,
    });
    if (!parsed.success) throw badRequest("Invalid query parameters.");
    const q = parsed.data;

    const conds: (SQL | undefined)[] = [isNull(tasks.deletedAt), isNull(tasks.archivedAt)];
    if (q.projectId) conds.push(eq(tasks.projectId, q.projectId));

    switch (q.view) {
      case "inbox":
        // Inbox = capture bucket: no project, still open (spec §4)
        conds.push(isNull(tasks.projectId), isNull(tasks.completedAt));
        break;
      case "today": {
        if (!q.from || !q.to || !q.date) {
          throw badRequest("The today view requires from, to and date.");
        }
        const from = new Date(q.from);
        const to = new Date(q.to);
        conds.push(
          isNull(tasks.completedAt),
          or(
            and(gte(tasks.dueAt, from), lt(tasks.dueAt, to)),
            eq(tasks.scheduledFor, q.date),
          )!,
        );
        break;
      }
      case "overdue": {
        // from = start of the client's local day: anything due before it
        if (!q.from) throw badRequest("The overdue view requires from.");
        const dueBeforeStartOfDay = lt(tasks.dueAt, new Date(q.from));
        conds.push(
          isNull(tasks.completedAt),
          q.date
            ? or(
                dueBeforeStartOfDay,
                and(lt(tasks.scheduledFor, q.date), isNull(tasks.dueAt)),
              )!
            : dueBeforeStartOfDay,
        );
        break;
      }
      case "upcoming": {
        // to = start of the client's tomorrow: everything due after today
        if (!q.to || !q.date) throw badRequest("The upcoming view requires to and date.");
        conds.push(
          isNull(tasks.completedAt),
          or(gte(tasks.dueAt, new Date(q.to)), gt(tasks.scheduledFor, q.date))!,
        );
        break;
      }
      case "all":
        break;
      case "completed":
        // Recently completed across Inbox + projects; completed_at ordering below.
        conds.push(isNotNull(tasks.completedAt));
        break;
    }

    const dateView = DATE_VIEWS.has(q.view);
    const order: SQL[] =
      q.view === "completed"
        ? [desc(tasks.completedAt), desc(tasks.updatedAt)]
        : dateView
          ? [desc(tasks.isPinned), asc(tasks.dueAt), asc(tasks.scheduledFor), asc(tasks.rank)]
          : [desc(tasks.isPinned), asc(tasks.rank), desc(tasks.createdAt)];

    const results = await withDatabase(c.env, async (db) => {
      const rows = await db
        .select(TASK_SELECT)
        .from(tasks)
        .leftJoin(projects, eq(tasks.projectId, projects.id))
        .leftJoin(statuses, eq(tasks.statusId, statuses.id))
        .where(and(...conds))
        .orderBy(...order)
        .limit(q.limit);
      return toTaskDtos(db, rows);
    });
    return c.json({ tasks: results });
  })

  .post("/", async (c) => {
    const parsed = taskCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw badRequest("Invalid request body.");
    const input = parsed.data;

    if (input.recurrence && !hasSchedule(input.scheduledFor ?? null, input.dueAt ?? null)) {
      throw badRequest(RECURRENCE_REQUIRES_SCHEDULE);
    }

    const dto = await withDatabase(c.env, async (db) =>
      transaction(db, async (tx) => {
        const project = input.projectId ? await getProject(tx, input.projectId, false) : null;
        if (input.projectId && !project) throw badRequest("Unknown project.");

        // Status: explicit → validated; with a project → first todo status;
        // Inbox → none (spec §4)
        let statusId: string | null = null;
        if (input.statusId) {
          statusId = await validateStatus(tx, input.statusId, project?.workflowId ?? null);
        } else if (project?.workflowId) {
          statusId = await firstStatus(tx, project.workflowId, "todo");
        }

        const number = project ? await mintTaskNumber(tx, project.id) : null;
        const rank = await endRank(tx, input.projectId ?? null, statusId);
        const recurrenceId = input.recurrence ? await createRecurrenceRule(tx, input.recurrence) : null;

        const inserted = await tx
          .insert(tasks)
          .values({
            projectId: input.projectId ?? null,
            number,
            statusId,
            recurrenceId,
            title: input.title,
            contentMd: input.contentMd ?? null,
            priority: input.priority,
            dueAt: input.dueAt ? new Date(input.dueAt) : null,
            dueHasTime: input.dueHasTime,
            scheduledFor: input.scheduledFor ?? null,
            rank,
          })
          .returning({ id: tasks.id });
        const id = inserted[0]?.id;
        if (!id) throw new RouteError(500, "internal", "Internal server error.");

        if (input.tags.length > 0) await replaceTags(tx, id, input.tags);
        await logActivity(tx, {
          entityType: "task",
          entityId: id,
          action: "created",
          newValue: { title: input.title },
        });
        return loadTask(tx, id);
      }),
    );

    return c.json({ task: dto }, 201);
  })

  .get("/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) throw notFound("Task not found.");
    const dto = await withDatabase(c.env, (db) => loadTask(db, id));
    if (!dto) throw notFound("Task not found.");
    return c.json({ task: dto });
  })

  .patch("/:id/reorder", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) throw notFound("Task not found.");

    const reorderSchema = z.object({
      statusId: z.uuid().nullable(),
      index: z.number().int().min(0).max(10_000),
    });
    const parsed = reorderSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw badRequest("Invalid reorder request.");

    const dto = await withDatabase(c.env, async (db) =>
      transaction(db, async (tx) => {
        const rows = await tx
          .select()
          .from(tasks)
          .where(and(eq(tasks.id, id), isNull(tasks.deletedAt)))
          .limit(1);
        const task = rows[0];
        if (!task) throw notFound("Task not found.");

        const targetStatusId = parsed.data.statusId;
        const project = task.projectId ? await getProject(tx, task.projectId, true) : null;
        if (targetStatusId) await validateStatus(tx, targetStatusId, project?.workflowId ?? null);

        const scopeRows = await tx
          .select()
          .from(tasks)
          .where(
            and(
              ...scopeConds(task.projectId, targetStatusId),
              isNull(tasks.deletedAt),
              isNull(tasks.archivedAt),
            ),
          )
          .orderBy(asc(tasks.rank), asc(tasks.createdAt));

        const withoutMoved = scopeRows.filter((row) => row.id !== id);
        const insertionIndex = Math.max(0, Math.min(parsed.data.index, withoutMoved.length));
        const ordered = [...withoutMoved];
        ordered.splice(insertionIndex, 0, task);

        const now = new Date();
        let newRank = task.rank;
        for (let i = 0; i < ordered.length; i++) {
          const item = ordered[i];
          if (!item) continue;
          const rank = padRank(i + 1);
          if (item.id === id) newRank = rank;
          const patchRank =
            item.id === id ? { rank, updatedAt: now } : { rank };
          if (item.rank !== rank || item.id === id) {
            await tx.update(tasks).set(patchRank).where(eq(tasks.id, item.id));
          }
        }

        await logActivity(tx, {
          entityType: "task",
          entityId: id,
          action: "moved",
          field: "rank",
          oldValue: task.rank,
          newValue: newRank,
        });

        return loadTask(tx, id);
      }),
    );

    if (!dto) throw notFound("Task not found.");
    return c.json({ task: dto });
  })

  .patch("/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) throw notFound("Task not found.");
    const parsed = taskUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw badRequest("Invalid request body.");
    const patch = parsed.data;

    const dto = await withDatabase(c.env, async (db) =>
      transaction(db, async (tx) => {
        const rows = await tx
          .select()
          .from(tasks)
          .where(and(eq(tasks.id, id), isNull(tasks.deletedAt)))
          .limit(1);
        const task = rows[0];
        if (!task) throw notFound("Task not found.");

        const recurrenceRemains =
          patch.recurrence === null ? false : patch.recurrence !== undefined ? true : task.recurrenceId !== null;
        if (recurrenceRemains) {
          const scheduledFor = patch.scheduledFor !== undefined ? patch.scheduledFor : task.scheduledFor;
          const dueAt = patch.dueAt !== undefined ? patch.dueAt : task.dueAt;
          const scheduleCleared = patch.scheduledFor === null || patch.dueAt === null;
          const recurrenceSet = patch.recurrence != null;
          if (!hasSchedule(scheduledFor, dueAt) && (recurrenceSet || scheduleCleared)) {
            throw badRequest(RECURRENCE_REQUIRES_SCHEDULE);
          }
        }

        const now = new Date();
        const set: Partial<typeof tasks.$inferInsert> = {};
        const changes: Change[] = [];
        let scopeChanged = false;

        const note = (field: string, from: unknown, to: unknown, action?: ActivityAction) => {
          changes.push({ field, from, to, action });
        };

        // — simple fields —
        if (patch.title !== undefined && patch.title !== task.title) {
          set.title = patch.title;
          note("title", task.title, patch.title);
        }
        if (patch.contentMd !== undefined && patch.contentMd !== task.contentMd) {
          set.contentMd = patch.contentMd;
          note("contentMd", task.contentMd, patch.contentMd);
        }
        if (patch.priority !== undefined && patch.priority !== task.priority) {
          set.priority = patch.priority;
          note("priority", task.priority, patch.priority);
        }
        if (patch.isPinned !== undefined && patch.isPinned !== task.isPinned) {
          set.isPinned = patch.isPinned;
          note("isPinned", task.isPinned, patch.isPinned);
        }

        // — dates (client sends instants / local dates; see header comment) —
        if (patch.dueAt !== undefined) {
          const next = patch.dueAt === null ? null : new Date(patch.dueAt);
          if (!sameInstant(next, task.dueAt)) {
            set.dueAt = next;
            note("dueAt", task.dueAt, next);
          }
        }
        if (patch.dueHasTime !== undefined && patch.dueHasTime !== task.dueHasTime) {
          set.dueHasTime = patch.dueHasTime;
          note("dueHasTime", task.dueHasTime, patch.dueHasTime);
        }
        if (patch.scheduledFor !== undefined && patch.scheduledFor !== task.scheduledFor) {
          set.scheduledFor = patch.scheduledFor;
          note("scheduledFor", task.scheduledFor, patch.scheduledFor);
        }

        if (patch.recurrence !== undefined) {
          if (patch.recurrence === null) {
            if (task.recurrenceId !== null) {
              set.recurrenceId = null;
              note("recurrence", task.recurrenceId, null);
            }
          } else {
            // Copy-on-write: neither earlier/later occurrences nor another
            // reference may have their repeat schedule changed accidentally.
            set.recurrenceId = await createRecurrenceRule(tx, patch.recurrence);
            note("recurrence", task.recurrenceId, patch.recurrence);
          }
        }

        // — project move: re-mint number, re-scope status & rank —
        const projectChanged = patch.projectId !== undefined && patch.projectId !== task.projectId;
        if (projectChanged) {
          const nextProject = patch.projectId ? await getProject(tx, patch.projectId, false) : null;
          if (patch.projectId && !nextProject) throw badRequest("Unknown project.");
          set.projectId = patch.projectId;
          note("projectId", task.projectId, patch.projectId, "moved");
          set.number = nextProject ? await mintTaskNumber(tx, nextProject.id) : null;
          scopeChanged = true;

          if (patch.statusId === undefined) {
            // Status must belong to the destination workflow: reset to its
            // first todo status (Inbox has no workflow → no status).
            const nextStatus = nextProject?.workflowId
              ? await firstStatus(tx, nextProject.workflowId, "todo")
              : null;
            if (nextStatus !== task.statusId) {
              set.statusId = nextStatus;
              note("statusId", task.statusId, nextStatus, "moved");
            }
          }
        }

        // — explicit status: validate against the (new) workflow and keep
        // completedAt in sync, unless `completed` decides it below —
        let completing = patch.completed === true && task.completedAt === null;
        if (patch.statusId !== undefined) {
          const nextProjectId = set.projectId !== undefined ? set.projectId : task.projectId;
          const nextProject = nextProjectId ? await getProject(tx, nextProjectId, true) : null;
          const validated =
            patch.statusId === null ? null : await validateStatus(tx, patch.statusId, nextProject?.workflowId ?? null);
          if (validated !== task.statusId) {
            set.statusId = validated;
            note("statusId", task.statusId, validated, "moved");
            scopeChanged = true;

            if (patch.completed === undefined && validated) {
              const status = await getStatus(tx, validated);
              if (status?.category === "done" && task.completedAt === null) {
                set.completedAt = now;
                completing = true;
                note("completedAt", null, now, "completed");
              } else if (status && status.category !== "done" && task.completedAt !== null) {
                set.completedAt = null;
                note("completedAt", task.completedAt, null);
              }
            }
          }
        }

        // — completion ↔ status alignment (spec §4) —
        if (patch.completed !== undefined && patch.completed !== (task.completedAt !== null)) {
          set.completedAt = patch.completed ? now : null;
          note("completedAt", task.completedAt, set.completedAt, patch.completed ? "completed" : undefined);

          const effectiveStatusId = set.statusId !== undefined ? set.statusId : task.statusId;
          const flowProjectId = set.projectId !== undefined ? set.projectId : task.projectId;
          let workflowId: string | null = null;
          let currentCategory: StatusCategory | null = null;
          if (effectiveStatusId) {
            const status = await getStatus(tx, effectiveStatusId);
            workflowId = status?.workflowId ?? null;
            currentCategory = status?.category ?? null;
          } else if (flowProjectId) {
            const project = await getProject(tx, flowProjectId, true);
            workflowId = project?.workflowId ?? null;
          }

          if (workflowId) {
            const targetId = await firstStatus(tx, workflowId, completing ? "done" : "todo");
            const needsMove = completing
              ? currentCategory !== "done"
              : currentCategory === "done";
            if (targetId && needsMove && targetId !== effectiveStatusId) {
              set.statusId = targetId;
              note("statusId", effectiveStatusId, targetId, "moved");
              scopeChanged = true;
            }
          }
        }

        // — tags: replace the whole set —
        if (patch.tags !== undefined) {
          await replaceTags(tx, id, patch.tags);
          note("tags", null, patch.tags);
        }

        // Moving between scopes appends to the destination's end
        if (scopeChanged) {
          const nextProjectId = set.projectId !== undefined ? set.projectId : task.projectId;
          const nextStatusId = set.statusId !== undefined ? set.statusId : task.statusId;
          set.rank = await endRank(tx, nextProjectId, nextStatusId);
        }

        if (Object.keys(set).length > 0 || patch.tags !== undefined) {
          await tx.update(tasks).set({ ...set, updatedAt: now }).where(eq(tasks.id, id));
        }

        if (completing) {
          const recurrenceId = set.recurrenceId !== undefined ? set.recurrenceId : task.recurrenceId;
          if (recurrenceId) {
            const recurrenceRows = await tx
              .select({ rrule: recurrenceRules.rrule, mode: recurrenceRules.mode })
              .from(recurrenceRules)
              .where(eq(recurrenceRules.id, recurrenceId))
              .limit(1);
            const recurrenceRow = recurrenceRows[0];
            const recurrence = recurrenceRow ? recurrenceFromRule(recurrenceRow.rrule, recurrenceRow.mode) : null;
            if (recurrence) {
              const scheduledFor = set.scheduledFor !== undefined ? set.scheduledFor : task.scheduledFor;
              const dueAt = set.dueAt !== undefined ? set.dueAt : task.dueAt;
              await createNextOccurrence(
                tx,
                id,
                {
                  title: set.title ?? task.title,
                  contentMd: set.contentMd !== undefined ? set.contentMd : task.contentMd,
                  priority: set.priority ?? task.priority,
                  projectId: set.projectId !== undefined ? set.projectId : task.projectId,
                  scheduledFor: scheduledFor ?? null,
                  dueAt: dueAt ? new Date(dueAt) : null,
                  dueHasTime: set.dueHasTime ?? task.dueHasTime,
                },
                recurrenceId,
                recurrence,
                now,
                patch.completionDate ?? now.toISOString().slice(0, 10),
              );
            }
          }
        }

        for (const change of changes) {
          await logActivity(tx, {
            entityType: "task",
            entityId: id,
            action: change.action ?? "updated",
            field: change.field,
            oldValue: change.from ?? null,
            newValue: change.to ?? null,
          });
        }
        return loadTask(tx, id);
      }),
    );

    if (!dto) throw notFound("Task not found.");
    return c.json({ task: dto });
  })

  // Soft delete → trash (spec §4); restore comes with the trash view
  .delete("/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) throw notFound("Task not found.");
    await withDatabase(c.env, async (db) =>
      transaction(db, async (tx) => {
        const rows = await tx
          .select({ id: tasks.id })
          .from(tasks)
          .where(and(eq(tasks.id, id), isNull(tasks.deletedAt)))
          .limit(1);
        if (!rows[0]) throw notFound("Task not found.");
        const now = new Date();
        await tx.update(tasks).set({ deletedAt: now, updatedAt: now }).where(eq(tasks.id, id));
        await logActivity(tx, { entityType: "task", entityId: id, action: "deleted" });
      }),
    );
    return c.json({ ok: true });
  })

  .get("/:id/activity", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) throw notFound("Task not found.");
    const activity = await withDatabase(c.env, async (db) => {
      const exists = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.id, id), isNull(tasks.deletedAt)))
        .limit(1);
      if (!exists[0]) throw notFound("Task not found.");
      const rows = await db
        .select()
        .from(activityLog)
        .where(and(eq(activityLog.entityType, "task"), eq(activityLog.entityId, id)))
        .orderBy(desc(activityLog.id))
        .limit(100);
      return rows.map((r) => ({
        id: r.id,
        action: r.action,
        field: r.field,
        oldValue: r.oldValue,
        newValue: r.newValue,
        source: r.source,
        createdAt: r.createdAt.toISOString(),
      }));
    });
    return c.json({ activity });
  });
