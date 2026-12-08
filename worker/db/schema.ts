import {
  bigint,
  boolean,
  date,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Drizzle schema (spec §6).
 * Mirrors supabase/migrations/20261206090000_init_schema.sql — keep in sync.
 * Tables are added here as their phases land.
 */

export type AuthEventType =
  | "pin_login"
  | "passkey_login"
  | "passkey_registered"
  | "passkey_revoked"
  | "pin_changed"
  | "logout"
  | "lockout";

/** Singleton row: CHECK (id = 1). */
export const authConfig = pgTable("auth_config", {
  id: smallint("id").primaryKey(),
  pinHash: text("pin_hash"),
  pinEnabled: boolean("pin_enabled").notNull().default(true),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  pinUpdatedAt: timestamp("pin_updated_at", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  method: text("method").$type<"pin" | "passkey">().notNull(),
  passkeyId: uuid("passkey_id"),
  userAgent: text("user_agent"),
  ipAddress: text("ip_address"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const authEvents = pgTable("auth_events", {
  id: bigint("id", { mode: "number" })
    .primaryKey()
    .generatedAlwaysAsIdentity(),
  eventType: text("event_type").$type<AuthEventType>().notNull(),
  success: boolean("success").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const passkeys = pgTable("passkeys", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  credentialId: text("credential_id").notNull().unique(),
  publicKey: text("public_key").notNull(),
  signCount: bigint("sign_count", { mode: "number" }).notNull().default(0),
  transports: jsonb("transports").$type<string[]>(),
  aaguid: text("aaguid"),
  deviceType: text("device_type").$type<"singleDevice" | "multiDevice">(),
  backedUp: boolean("backed_up").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const webauthnChallenges = pgTable("webauthn_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  challenge: text("challenge").notNull().unique(),
  purpose: text("purpose").$type<"registration" | "authentication">().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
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

export const spaces = pgTable("spaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  icon: text("icon"),
  color: text("color"),
  rank: text("rank"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const workflows = pgTable("workflows", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const statuses = pgTable("statuses", {
  id: uuid("id").primaryKey().defaultRandom(),
  workflowId: uuid("workflow_id")
    .notNull()
    .references(() => workflows.id),
  name: text("name").notNull(),
  category: text("category").$type<StatusCategory>().notNull(),
  color: text("color"),
  wipLimit: integer("wip_limit"),
  rank: text("rank").notNull(),
});

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  spaceId: uuid("space_id").references(() => spaces.id),
  workflowId: uuid("workflow_id").references(() => workflows.id),
  key: text("key").notNull(),
  name: text("name").notNull(),
  descriptionMd: text("description_md"),
  icon: text("icon"),
  color: text("color"),
  status: text("status").$type<ProjectStatus>().notNull().default("active"),
  nextTaskNumber: integer("next_task_number").notNull().default(1),
  isFavorite: boolean("is_favorite").notNull().default(false),
  rank: text("rank"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const recurrenceRules = pgTable("recurrence_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  rrule: text("rrule").notNull(),
  mode: text("mode").$type<"fixed" | "after_completion">().notNull().default("fixed"),
  timezone: text("timezone"),
  endsOn: date("ends_on"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").references(() => projects.id),
  number: integer("number"),
  recurrenceId: uuid("recurrence_id").references(() => recurrenceRules.id),
  statusId: uuid("status_id").references(() => statuses.id),
  title: text("title").notNull(),
  contentMd: text("content_md"),
  priority: text("priority").$type<TaskPriority>().notNull().default("none"),
  rank: text("rank"),
  startDate: date("start_date"),
  dueAt: timestamp("due_at", { withTimezone: true }),
  dueHasTime: boolean("due_has_time").notNull().default(false),
  scheduledFor: date("scheduled_for"),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  isPinned: boolean("is_pinned").notNull().default(false),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tags = pgTable("tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  path: text("path").notNull().unique(),
  color: text("color"),
});

export const taggings = pgTable(
  "taggings",
  {
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id),
    entityType: text("entity_type").$type<"task" | "note" | "project">().notNull(),
    entityId: uuid("entity_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.tagId, table.entityType, table.entityId] })],
);

export const activityLog = pgTable("activity_log", {
  id: bigint("id", { mode: "number" })
    .primaryKey()
    .generatedAlwaysAsIdentity(),
  entityType: text("entity_type").$type<"task" | "note" | "project">().notNull(),
  entityId: uuid("entity_id").notNull(),
  action: text("action").$type<ActivityAction>().notNull(),
  field: text("field"),
  oldValue: jsonb("old_value"),
  newValue: jsonb("new_value"),
  source: text("source").$type<ActivitySource>().notNull().default("user"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Space = typeof spaces.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type StatusRow = typeof statuses.$inferSelect;
export type Tag = typeof tags.$inferSelect;
