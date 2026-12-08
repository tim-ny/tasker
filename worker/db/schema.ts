import { sql } from "drizzle-orm";
import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

/**
 * Drizzle schema for Cloudflare D1 (SQLite).
 * Keep migration `d1/migrations/0001_init.sql` in sync.
 */

function uuidPrimaryKey(name = "id") {
  return text(name)
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
}

function timestamp(name: string) {
  return integer(name, { mode: "timestamp_ms" });
}

function createdAt(name = "created_at") {
  return timestamp(name).notNull().default(sql`(unixepoch() * 1000)`);
}

function updatedAt(name = "updated_at") {
  return timestamp(name).notNull().default(sql`(unixepoch() * 1000)`);
}

export type AuthEventType =
  | "pin_login"
  | "passkey_login"
  | "passkey_registered"
  | "passkey_revoked"
  | "pin_changed"
  | "logout"
  | "lockout";

/** Singleton row: CHECK (id = 1). */
export const authConfig = sqliteTable("auth_config", {
  id: integer("id").primaryKey(),
  pinHash: text("pin_hash"),
  pinEnabled: integer("pin_enabled", { mode: "boolean" }).notNull().default(true),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until"),
  pinUpdatedAt: timestamp("pin_updated_at"),
  lastLoginAt: timestamp("last_login_at"),
  updatedAt: updatedAt(),
});

export const sessions = sqliteTable("sessions", {
  id: uuidPrimaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  method: text("method").$type<"pin" | "passkey">().notNull(),
  passkeyId: text("passkey_id"),
  userAgent: text("user_agent"),
  ipAddress: text("ip_address"),
  createdAt: createdAt(),
  lastSeenAt: timestamp("last_seen_at"),
  expiresAt: timestamp("expires_at").notNull(),
  revokedAt: timestamp("revoked_at"),
});

export const authEvents = sqliteTable("auth_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  eventType: text("event_type").$type<AuthEventType>().notNull(),
  success: integer("success", { mode: "boolean" }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
});

export const passkeys = sqliteTable("passkeys", {
  id: uuidPrimaryKey(),
  name: text("name").notNull(),
  credentialId: text("credential_id").notNull().unique(),
  publicKey: text("public_key").notNull(),
  signCount: integer("sign_count").notNull().default(0),
  transports: text("transports", { mode: "json" }).$type<string[]>(),
  aaguid: text("aaguid"),
  deviceType: text("device_type").$type<"singleDevice" | "multiDevice">(),
  backedUp: integer("backed_up", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
});

export const webauthnChallenges = sqliteTable("webauthn_challenges", {
  id: uuidPrimaryKey(),
  challenge: text("challenge").notNull().unique(),
  purpose: text("purpose").$type<"registration" | "authentication">().notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: createdAt(),
});

export type AuthConfig = typeof authConfig.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Passkey = typeof passkeys.$inferSelect;

// ── Phase 1: spaces, projects, tasks, tags, activity ────────────────────────

export type TaskPriority = "none" | "low" | "medium" | "high" | "urgent";
export type StatusCategory = "todo" | "in_progress" | "done";
export type ProjectStatus = "planned" | "active" | "paused" | "completed" | "archived";
export type ActivityAction = "created" | "updated" | "moved" | "completed" | "deleted" | "restored";
export type ActivitySource = "user" | "automation" | "recurrence" | "api";

export const spaces = sqliteTable("spaces", {
  id: uuidPrimaryKey(),
  name: text("name").notNull(),
  icon: text("icon"),
  color: text("color"),
  rank: text("rank"),
  archivedAt: timestamp("archived_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const workflows = sqliteTable("workflows", {
  id: uuidPrimaryKey(),
  name: text("name").notNull(),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
});

export const statuses = sqliteTable("statuses", {
  id: uuidPrimaryKey(),
  workflowId: text("workflow_id")
    .notNull()
    .references(() => workflows.id),
  name: text("name").notNull(),
  category: text("category").$type<StatusCategory>().notNull(),
  color: text("color"),
  wipLimit: integer("wip_limit"),
  rank: text("rank").notNull(),
});

export const projects = sqliteTable("projects", {
  id: uuidPrimaryKey(),
  spaceId: text("space_id").references(() => spaces.id),
  workflowId: text("workflow_id").references(() => workflows.id),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  descriptionMd: text("description_md"),
  icon: text("icon"),
  color: text("color"),
  status: text("status").$type<ProjectStatus>().notNull().default("active"),
  nextTaskNumber: integer("next_task_number").notNull().default(1),
  isFavorite: integer("is_favorite", { mode: "boolean" }).notNull().default(false),
  rank: text("rank"),
  archivedAt: timestamp("archived_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const recurrenceRules = sqliteTable("recurrence_rules", {
  id: uuidPrimaryKey(),
  rrule: text("rrule").notNull(),
  mode: text("mode").$type<"fixed" | "after_completion">().notNull().default("fixed"),
  timezone: text("timezone"),
  endsOn: text("ends_on"), // ISO calendar date, matching SQLite DATE-as-text
  createdAt: createdAt(),
});

export const tasks = sqliteTable("tasks", {
  id: uuidPrimaryKey(),
  projectId: text("project_id").references(() => projects.id),
  number: integer("number"),
  recurrenceId: text("recurrence_id").references(() => recurrenceRules.id),
  statusId: text("status_id").references(() => statuses.id),
  title: text("title").notNull(),
  contentMd: text("content_md"),
  priority: text("priority").$type<TaskPriority>().notNull().default("none"),
  rank: text("rank"),
  startDate: text("start_date"), // ISO calendar date
  dueAt: timestamp("due_at"),
  dueHasTime: integer("due_has_time", { mode: "boolean" }).notNull().default(false),
  scheduledFor: text("scheduled_for"), // ISO calendar date
  completedAt: timestamp("completed_at"),
  isPinned: integer("is_pinned", { mode: "boolean" }).notNull().default(false),
  archivedAt: timestamp("archived_at"),
  deletedAt: timestamp("deleted_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const tags = sqliteTable("tags", {
  id: uuidPrimaryKey(),
  name: text("name").notNull(),
  path: text("path").notNull().unique(),
  color: text("color"),
});

export const taggings = sqliteTable(
  "taggings",
  {
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id),
    entityType: text("entity_type").$type<"task" | "note" | "project">().notNull(),
    entityId: text("entity_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.tagId, table.entityType, table.entityId] })],
);

export const activityLog = sqliteTable("activity_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  entityType: text("entity_type").$type<"task" | "note" | "project">().notNull(),
  entityId: text("entity_id").notNull(),
  action: text("action").$type<ActivityAction>().notNull(),
  field: text("field"),
  oldValue: text("old_value", { mode: "json" }),
  newValue: text("new_value", { mode: "json" }),
  source: text("source").$type<ActivitySource>().notNull().default("user"),
  createdAt: createdAt(),
});

export type Space = typeof spaces.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type StatusRow = typeof statuses.$inferSelect;
export type Tag = typeof tags.$inferSelect;
