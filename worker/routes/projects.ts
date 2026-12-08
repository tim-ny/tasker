import { Hono } from "hono";
import { z } from "zod";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import {
  projectCreateSchema,
  projectUpdateSchema,
  spaceCreateSchema,
  type ProjectDto,
  type SpaceDto,
  type StatusDto,
} from "../../shared/schemas/tasks";
import { transaction, withDatabase, type Db } from "../db/client";
import { projects, spaces, statuses, tasks, workflows, type Project, type Space } from "../db/schema";
import type { Env } from "../env";
import { logActivity } from "../lib/activity";
import { badRequest, conflict, notFound, RouteError } from "../lib/http";
import { rankAtEnd } from "../lib/rank";
import type { AuthVariables } from "../middleware/auth";

/**
 * Organizing containers (spec §4): spaces (life areas), projects (task
 * groups with a workflow) and the default workflow's statuses.
 * Single-owner instance — no per-user scoping (spec §3).
 */

type Ctx = { Bindings: Env; Variables: AuthVariables };

// ── helpers ────────────────────────────────────────────────────────────────

async function defaultWorkflowId(db: Db): Promise<string | null> {
  const rows = await db
    .select({ id: workflows.id })
    .from(workflows)
    .where(eq(workflows.isDefault, true))
    .limit(1);
  return rows[0]?.id ?? null;
}

async function getSpace(db: Db, id: string): Promise<Space | null> {
  const rows = await db
    .select()
    .from(spaces)
    .where(and(eq(spaces.id, id), isNull(spaces.archivedAt)))
    .limit(1);
  return rows[0] ?? null;
}

function projectDto(p: Project, openCount?: number): ProjectDto {
  return {
    id: p.id,
    key: p.key,
    name: p.name,
    descriptionMd: p.descriptionMd,
    spaceId: p.spaceId,
    workflowId: p.workflowId,
    status: p.status,
    rank: p.rank,
    openCount,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

/** Jira-style key from the name: initials for multi-word, stem for one word. */
function deriveKey(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return "P";
  let key = words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] as string).slice(0, 6);
  if (/^[0-9]/.test(key)) key = `P${key}`;
  return key.slice(0, 10) || "P";
}

/** Appends a counter until the key is free (derived keys only). */
async function uniqueKey(db: Db, base: string): Promise<string> {
  let candidate = base;
  for (let i = 2; i < 1000; i++) {
    const taken = await db
      .select({ key: projects.key })
      .from(projects)
      .where(eq(projects.key, candidate))
      .limit(1);
    if (!taken[0]) return candidate;
    const suffix = String(i);
    candidate = `${base.slice(0, 10 - suffix.length)}${suffix}`;
  }
  throw new RouteError(500, "internal", "Could not derive a unique project key.");
}

async function assertKeyFree(db: Db, key: string): Promise<void> {
  const taken = await db.select({ key: projects.key }).from(projects).where(eq(projects.key, key)).limit(1);
  if (taken[0]) throw conflict("key_taken", "That project key is already in use.");
}

async function endProjectRank(db: Db, spaceId: string | null): Promise<string> {
  const cond = spaceId === null ? isNull(projects.spaceId) : eq(projects.spaceId, spaceId);
  const rows = await db
    .select({ rank: projects.rank })
    .from(projects)
    .where(cond)
    .orderBy(sql`${projects.rank} desc nulls last`)
    .limit(1);
  return rankAtEnd(rows[0]?.rank ?? null);
}

async function endSpaceRank(db: Db): Promise<string> {
  const rows = await db
    .select({ rank: spaces.rank })
    .from(spaces)
    .orderBy(sql`${spaces.rank} desc nulls last`)
    .limit(1);
  return rankAtEnd(rows[0]?.rank ?? null);
}

function isUuid(value: string): boolean {
  return z.uuid().safeParse(value).success;
}

// ── projects ───────────────────────────────────────────────────────────────

export const projectRoutes = new Hono<Ctx>()
  .get("/", async (c) => {
    const rows = await withDatabase(c.env, async (db) =>
      db
        .select({
          p: projects,
          // SQLite count() is integer; no Postgres ::int cast is needed.
          openCount: sql<number>`coalesce(count(${tasks.id}) filter (where ${tasks.completedAt} is null), 0)`,
        })
        .from(projects)
        .leftJoin(
          tasks,
          and(eq(tasks.projectId, projects.id), isNull(tasks.deletedAt), isNull(tasks.archivedAt)),
        )
        .where(isNull(projects.archivedAt))
        .groupBy(projects.id)
        .orderBy(asc(projects.rank), asc(projects.name)),
    );
    return c.json({ projects: rows.map((r) => projectDto(r.p, r.openCount)) });
  })

  .post("/", async (c) => {
    const parsed = projectCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw badRequest("Invalid request body.");
    const input = parsed.data;

    const dto = await withDatabase(c.env, async (db) =>
      transaction(db, async (tx) => {
        if (input.spaceId) {
          const space = await getSpace(tx, input.spaceId);
          if (!space) throw badRequest("Unknown space.");
        }

        let key: string;
        if (input.key) {
          await assertKeyFree(tx, input.key);
          key = input.key;
        } else {
          key = await uniqueKey(tx, deriveKey(input.name));
        }

        const workflowId = await defaultWorkflowId(tx);
        const rank = await endProjectRank(tx, input.spaceId ?? null);

        const inserted = await tx
          .insert(projects)
          .values({
            spaceId: input.spaceId ?? null,
            workflowId,
            key,
            name: input.name,
            descriptionMd: input.descriptionMd ?? null,
            rank,
          })
          .returning({ id: projects.id });
        const id = inserted[0]?.id;
        if (!id) throw new RouteError(500, "internal", "Internal server error.");

        await logActivity(tx, {
          entityType: "project",
          entityId: id,
          action: "created",
          newValue: { name: input.name, key },
        });
        const fresh = await tx.select().from(projects).where(eq(projects.id, id)).limit(1);
        const row = fresh[0];
        if (!row) throw new RouteError(500, "internal", "Internal server error.");
        return projectDto(row, 0);
      }),
    );

    return c.json({ project: dto }, 201);
  })

  .get("/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) throw notFound("Project not found.");
    const dto = await withDatabase(c.env, async (db) => {
      const rows = await db
        .select({
          p: projects,
          openCount: sql<number>`coalesce(count(${tasks.id}) filter (where ${tasks.completedAt} is null), 0)`,
        })
        .from(projects)
        .leftJoin(
          tasks,
          and(eq(tasks.projectId, projects.id), isNull(tasks.deletedAt), isNull(tasks.archivedAt)),
        )
        .where(and(eq(projects.id, id), isNull(projects.archivedAt)))
        .groupBy(projects.id)
        .limit(1);
      const row = rows[0];
      return row ? projectDto(row.p, row.openCount) : null;
    });
    if (!dto) throw notFound("Project not found.");
    return c.json({ project: dto });
  })

  .patch("/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) throw notFound("Project not found.");
    const parsed = projectUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw badRequest("Invalid request body.");
    const patch = parsed.data;

    const dto = await withDatabase(c.env, async (db) =>
      transaction(db, async (tx) => {
        const rows = await tx.select().from(projects).where(eq(projects.id, id)).limit(1);
        const project = rows[0];
        if (!project) throw notFound("Project not found.");

        const now = new Date();
        const set: Partial<typeof projects.$inferInsert> = {};
        const changes: { field: string; from: unknown; to: unknown }[] = [];
        const note = (field: string, from: unknown, to: unknown) => changes.push({ field, from, to });

        if (patch.name !== undefined && patch.name !== project.name) {
          set.name = patch.name;
          note("name", project.name, patch.name);
        }
        if (patch.descriptionMd !== undefined && patch.descriptionMd !== project.descriptionMd) {
          set.descriptionMd = patch.descriptionMd;
          note("descriptionMd", project.descriptionMd, patch.descriptionMd);
        }
        if (patch.spaceId !== undefined && patch.spaceId !== project.spaceId) {
          if (patch.spaceId) {
            const space = await getSpace(tx, patch.spaceId);
            if (!space) throw badRequest("Unknown space.");
          }
          set.spaceId = patch.spaceId;
          note("spaceId", project.spaceId, patch.spaceId);
          // Re-rank inside the destination space
          set.rank = await endProjectRank(tx, patch.spaceId);
        }
        if (patch.status !== undefined && patch.status !== project.status) {
          set.status = patch.status;
          // The archived flag drives every list query (spec §4)
          set.archivedAt = patch.status === "archived" ? now : null;
          note("status", project.status, patch.status);
        }

        if (Object.keys(set).length > 0) {
          await tx.update(projects).set({ ...set, updatedAt: now }).where(eq(projects.id, id));
          for (const change of changes) {
            await logActivity(tx, {
              entityType: "project",
              entityId: id,
              action: "updated",
              field: change.field,
              oldValue: change.from ?? null,
              newValue: change.to ?? null,
            });
          }
        }

        const fresh = await tx.select().from(projects).where(eq(projects.id, id)).limit(1);
        const row = fresh[0];
        if (!row) throw notFound("Project not found.");
        return projectDto(row);
      }),
    );

    return c.json({ project: dto });
  });

// ── spaces ─────────────────────────────────────────────────────────────────

export const spaceRoutes = new Hono<Ctx>()
  .get("/", async (c) => {
    const rows = await withDatabase(c.env, async (db) =>
      db
        .select()
        .from(spaces)
        .where(isNull(spaces.archivedAt))
        .orderBy(asc(spaces.rank), asc(spaces.name)),
    );
    const result: SpaceDto[] = rows.map((s) => ({
      id: s.id,
      name: s.name,
      icon: s.icon,
      color: s.color,
      rank: s.rank,
      createdAt: s.createdAt.toISOString(),
    }));
    return c.json({ spaces: result });
  })

  .post("/", async (c) => {
    const parsed = spaceCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw badRequest("Invalid request body.");

    const dto = await withDatabase(c.env, async (db) => {
      const rank = await endSpaceRank(db);
      const inserted = await db
        .insert(spaces)
        .values({ name: parsed.data.name, rank })
        .returning();
      const row = inserted[0];
      if (!row) throw new RouteError(500, "internal", "Internal server error.");
      return {
        id: row.id,
        name: row.name,
        icon: row.icon,
        color: row.color,
        rank: row.rank,
        createdAt: row.createdAt.toISOString(),
      } satisfies SpaceDto;
    });

    return c.json({ space: dto }, 201);
  });

// ── statuses (workflow columns) ────────────────────────────────────────────

export const statusRoutes = new Hono<Ctx>().get("/", async (c) => {
  const workflowParam = c.req.query("workflowId");
  const rows = await withDatabase(c.env, async (db) => {
    let workflowId: string | null = null;
    if (workflowParam !== undefined && workflowParam !== "") {
      if (!isUuid(workflowParam)) throw badRequest("Invalid workflowId.");
      const exists = await db
        .select({ id: workflows.id })
        .from(workflows)
        .where(eq(workflows.id, workflowParam))
        .limit(1);
      if (!exists[0]) throw notFound("Workflow not found.");
      workflowId = workflowParam;
    } else {
      workflowId = await defaultWorkflowId(db);
    }
    if (!workflowId) return [];
    return db
      .select()
      .from(statuses)
      .where(eq(statuses.workflowId, workflowId))
      .orderBy(asc(statuses.rank));
  });

  const result: StatusDto[] = rows.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    color: s.color,
    rank: s.rank,
  }));
  return c.json({ statuses: result });
});
