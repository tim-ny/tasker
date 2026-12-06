-- Initial schema for Personal OS.
-- Generated from personal_os.dbml (source of truth for tables and relationships).
-- Conventions per PROJECT_SPEC.md §5 (Supabase / PostgreSQL):
--   * uuid primary keys with gen_random_uuid() defaults
--   * enums as TEXT + CHECK (no native PG enum types)
--   * timestamptz for instants, DATE for plain dates, BOOLEAN, JSONB native
--   * updated_at is set by the application on write
--   * FKs are NO ACTION: the app deletes dependent rows in the same transaction
--   * polymorphic (entity_type, entity_id) references have no FKs - enforce in code
--   * search_tsv generated columns keep full-text search in sync automatically
--   * RLS is intentionally OFF: nothing queries Supabase directly; the Vue app
--     only talks to /api/* and the service-role key never reaches the browser.

-- ─────────────────────────────── AUTH ───────────────────────────────

CREATE TABLE auth_config (
  id              SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  pin_hash        TEXT,
  pin_enabled     BOOLEAN NOT NULL DEFAULT true,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until    TIMESTAMPTZ,
  pin_updated_at  TIMESTAMPTZ,
  last_login_at   TIMESTAMPTZ,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE passkeys (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL, -- e.g. "MacBook Touch ID", "YubiKey"
  credential_id TEXT NOT NULL UNIQUE, -- WebAuthn credential ID, base64url
  public_key    TEXT NOT NULL, -- COSE public key, base64url
  sign_count    BIGINT NOT NULL DEFAULT 0,
  transports    JSONB, -- e.g. ["internal","usb","hybrid"]
  aaguid        TEXT,
  device_type   TEXT, -- singleDevice | multiDevice
  backed_up     BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at  TIMESTAMPTZ,
  revoked_at    TIMESTAMPTZ
);

CREATE TABLE webauthn_challenges (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge  TEXT NOT NULL UNIQUE,
  purpose    TEXT NOT NULL CHECK (purpose IN ('registration', 'authentication')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash   TEXT NOT NULL UNIQUE, -- hash of the session token; raw token only lives in the cookie
  method       TEXT NOT NULL CHECK (method IN ('pin', 'passkey')),
  passkey_id   UUID REFERENCES passkeys (id),
  user_agent   TEXT,
  ip_address   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ,
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ
);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE auth_events (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'pin_login', 'passkey_login', 'passkey_registered',
    'passkey_revoked', 'pin_changed', 'logout', 'lockout'
  )),
  success     BOOLEAN NOT NULL,
  ip_address  TEXT,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY, -- e.g. timezone, week_start, theme, default_view, notification prefs
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────── ORGANIZATION (spaces / projects) ───────────────────────

CREATE TABLE spaces (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL, -- Life areas: Work, Personal, Side projects, Health...
  icon        TEXT,
  color       TEXT,
  rank        TEXT,
  archived_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE workflows (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE statuses (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id  UUID NOT NULL REFERENCES workflows (id),
  name         TEXT NOT NULL,
  category     TEXT NOT NULL CHECK (category IN ('todo', 'in_progress', 'done')),
  color        TEXT,
  wip_limit    INTEGER, -- Kanban work-in-progress limit for the board column
  rank         TEXT NOT NULL,
  UNIQUE (workflow_id, name)
);

CREATE TABLE status_transitions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id    UUID NOT NULL REFERENCES workflows (id),
  from_status_id UUID REFERENCES statuses (id), -- NULL = from any status
  to_status_id   UUID NOT NULL REFERENCES statuses (id),
  name           TEXT,
  -- NULLS NOT DISTINCT: only one "any -> X" transition per target status
  UNIQUE NULLS NOT DISTINCT (from_status_id, to_status_id)
);

CREATE TABLE task_types (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         TEXT NOT NULL UNIQUE, -- Task, Bug, Story, Epic, Idea, Errand...
  icon         TEXT,
  color        TEXT,
  is_container BOOLEAN NOT NULL DEFAULT false, -- true for Epic-like types that group other tasks
  rank         TEXT
);

CREATE TABLE projects (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id          UUID REFERENCES spaces (id),
  parent_id         UUID REFERENCES projects (id), -- sub-projects / portfolios
  workflow_id       UUID REFERENCES workflows (id),
  key               TEXT NOT NULL UNIQUE CHECK (length(key) <= 10), -- Jira-style prefix, e.g. APP -> APP-12
  name              TEXT NOT NULL,
  description_md    TEXT,
  icon              TEXT,
  color             TEXT,
  cover_url         TEXT,
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('planned', 'active', 'paused', 'completed', 'archived')),
  next_task_number  INTEGER NOT NULL DEFAULT 1, -- counter used to mint task keys
  start_date        DATE,
  due_date          DATE,
  is_favorite       BOOLEAN NOT NULL DEFAULT false,
  rank              TEXT,
  archived_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX projects_space_id_idx ON projects (space_id);
CREATE INDEX projects_parent_id_idx ON projects (parent_id);

CREATE TABLE sprints (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects (id),
  name       TEXT NOT NULL,
  goal       TEXT,
  state      TEXT NOT NULL DEFAULT 'planned' CHECK (state IN ('planned', 'active', 'closed')),
  starts_on  DATE,
  ends_on    DATE,
  closed_at  TIMESTAMPTZ
);

CREATE TABLE milestones (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   UUID NOT NULL REFERENCES projects (id),
  name         TEXT NOT NULL,
  due_date     DATE,
  completed_at TIMESTAMPTZ
);

-- ───────────────────────────────── TASKS ─────────────────────────────────

CREATE TABLE recurrence_rules (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rrule      TEXT NOT NULL, -- RFC 5545, e.g. FREQ=WEEKLY;BYDAY=MO,TH
  mode       TEXT NOT NULL DEFAULT 'fixed' CHECK (mode IN ('fixed', 'after_completion')),
  timezone   TEXT,
  ends_on    DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE tasks (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id       UUID REFERENCES projects (id), -- NULL = Inbox
  number           INTEGER, -- per-project counter -> key like APP-12; NULL for inbox items
  type_id          UUID REFERENCES task_types (id),
  parent_id        UUID REFERENCES tasks (id), -- subtask, or child of an epic
  status_id        UUID REFERENCES statuses (id),
  sprint_id        UUID REFERENCES sprints (id),
  milestone_id     UUID REFERENCES milestones (id),
  recurrence_id    UUID REFERENCES recurrence_rules (id),

  title            TEXT NOT NULL,
  content_md       TEXT, -- description in markdown (supports [[wikilinks]])
  content_json     JSONB, -- optional rich-editor document (Notion-style blocks)
  priority         TEXT NOT NULL DEFAULT 'none'
                   CHECK (priority IN ('none', 'low', 'medium', 'high', 'urgent')),
  rank             TEXT, -- order within its status column / list

  story_points     NUMERIC(5, 1),
  estimate_minutes INTEGER,
  start_date       DATE,
  due_at           TIMESTAMPTZ,
  due_has_time     BOOLEAN NOT NULL DEFAULT false,
  scheduled_for    DATE, -- the day I plan to work on it (separate from the deadline)
  snoozed_until    TIMESTAMPTZ,
  completed_at     TIMESTAMPTZ,

  cover_url        TEXT,
  is_pinned        BOOLEAN NOT NULL DEFAULT false,
  archived_at      TIMESTAMPTZ,
  deleted_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- NULLS DISTINCT keeps multiple Inbox tasks (project_id NULL, number NULL) legal
  UNIQUE (project_id, number),

  -- full-text search over title + description; generated = always in sync
  search_tsv TSVECTOR GENERATED ALWAYS AS (
    to_tsvector('english'::regconfig, title || ' ' || coalesce(content_md, ''))
  ) STORED
);
CREATE INDEX tasks_status_id_rank_idx ON tasks (status_id, rank);
CREATE INDEX tasks_parent_id_idx ON tasks (parent_id);
CREATE INDEX tasks_sprint_id_idx ON tasks (sprint_id);
CREATE INDEX tasks_due_at_idx ON tasks (due_at);
CREATE INDEX tasks_scheduled_for_idx ON tasks (scheduled_for);
CREATE INDEX tasks_completed_at_idx ON tasks (completed_at);
CREATE INDEX tasks_search_tsv_idx ON tasks USING GIN (search_tsv);
-- hot list queries: default view excludes soft-deleted and archived rows
CREATE INDEX tasks_open_project_status_rank_idx ON tasks (project_id, status_id, rank)
  WHERE deleted_at IS NULL AND archived_at IS NULL;
CREATE INDEX tasks_open_due_at_idx ON tasks (due_at)
  WHERE deleted_at IS NULL AND archived_at IS NULL AND completed_at IS NULL;
CREATE INDEX tasks_open_scheduled_for_idx ON tasks (scheduled_for)
  WHERE deleted_at IS NULL AND archived_at IS NULL AND completed_at IS NULL;

CREATE TABLE checklists (
  id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES tasks (id),
  title   TEXT NOT NULL,
  rank    TEXT
);

CREATE TABLE checklist_items (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  checklist_id  UUID NOT NULL REFERENCES checklists (id),
  content       TEXT NOT NULL,
  is_done       BOOLEAN NOT NULL DEFAULT false,
  done_at       TIMESTAMPTZ,
  due_at        TIMESTAMPTZ,
  rank          TEXT
);

CREATE TABLE contexts (
  id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name   TEXT NOT NULL UNIQUE, -- GTD / Tasker-style: @home, @phone, @errands, @deep-work
  icon   TEXT,
  color  TEXT,
  rule   JSONB -- optional auto-activation: location, wifi, time window
);

CREATE TABLE task_contexts (
  task_id    UUID NOT NULL REFERENCES tasks (id),
  context_id UUID NOT NULL REFERENCES contexts (id),
  PRIMARY KEY (task_id, context_id)
);

CREATE TABLE reminders (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id        UUID NOT NULL REFERENCES tasks (id),
  kind           TEXT NOT NULL CHECK (kind IN ('absolute', 'relative_to_due', 'location')),
  remind_at      TIMESTAMPTZ, -- for absolute reminders; computed for relative ones
  offset_minutes INTEGER, -- before due_at, for relative_to_due
  latitude       NUMERIC(9, 6),
  longitude      NUMERIC(9, 6),
  radius_m       INTEGER,
  sent_at        TIMESTAMPTZ,
  dismissed_at   TIMESTAMPTZ,
  snoozed_until  TIMESTAMPTZ
);
CREATE INDEX reminders_remind_at_sent_at_idx ON reminders (remind_at, sent_at);

CREATE TABLE time_entries (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id          UUID NOT NULL REFERENCES tasks (id),
  kind             TEXT NOT NULL DEFAULT 'timer'
                   CHECK (kind IN ('manual', 'timer', 'pomodoro')),
  started_at       TIMESTAMPTZ NOT NULL,
  ended_at         TIMESTAMPTZ, -- NULL = timer still running
  duration_seconds INTEGER,
  note             TEXT
);
CREATE INDEX time_entries_task_id_started_at_idx ON time_entries (task_id, started_at);

CREATE TABLE habits (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         TEXT NOT NULL,
  icon         TEXT,
  color        TEXT,
  rrule        TEXT, -- schedule, e.g. FREQ=DAILY
  target_count INTEGER NOT NULL DEFAULT 1,
  archived_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE habit_logs (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  habit_id  UUID NOT NULL REFERENCES habits (id),
  log_date  DATE NOT NULL,
  count     INTEGER NOT NULL DEFAULT 1,
  note      TEXT,
  UNIQUE (habit_id, log_date)
);

-- ──────────────────────────── KNOWLEDGE (notes) ────────────────────────────

CREATE TABLE folders (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id  UUID REFERENCES folders (id),
  name       TEXT NOT NULL,
  rank       TEXT,
  -- NULLS NOT DISTINCT: a single root folder may not repeat a name
  UNIQUE NULLS NOT DISTINCT (parent_id, name)
);

CREATE TABLE notes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  folder_id    UUID REFERENCES folders (id),
  parent_id    UUID REFERENCES notes (id), -- nested pages (Notion)
  project_id   UUID REFERENCES projects (id), -- optional: note belongs to a project
  title        TEXT NOT NULL,
  slug         TEXT UNIQUE, -- used to resolve [[wikilinks]]
  aliases      JSONB, -- alternate names that also resolve wikilinks (Obsidian)
  frontmatter  JSONB, -- Obsidian-style properties / YAML front matter
  content_md   TEXT NOT NULL DEFAULT '',
  content_json JSONB,
  icon         TEXT,
  cover_url    TEXT,
  is_daily     BOOLEAN NOT NULL DEFAULT false,
  daily_date   DATE UNIQUE, -- one daily note per date
  is_pinned    BOOLEAN NOT NULL DEFAULT false,
  rank         TEXT,
  archived_at  TIMESTAMPTZ,
  deleted_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),

  search_tsv TSVECTOR GENERATED ALWAYS AS (
    to_tsvector('english'::regconfig, title || ' ' || content_md)
  ) STORED
);
CREATE INDEX notes_folder_id_idx ON notes (folder_id);
CREATE INDEX notes_parent_id_idx ON notes (parent_id);
CREATE INDEX notes_project_id_idx ON notes (project_id);
CREATE INDEX notes_search_tsv_idx ON notes USING GIN (search_tsv);
-- hot list queries: default view excludes soft-deleted and archived rows
CREATE INDEX notes_open_folder_rank_idx ON notes (folder_id, rank)
  WHERE deleted_at IS NULL AND archived_at IS NULL;

CREATE TABLE note_versions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id    UUID NOT NULL REFERENCES notes (id),
  title      TEXT NOT NULL,
  content_md TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX note_versions_note_id_created_at_idx ON note_versions (note_id, created_at);

CREATE TABLE links (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type     TEXT NOT NULL CHECK (source_type IN ('task', 'note', 'project')),
  source_id       UUID NOT NULL,
  target_type     TEXT CHECK (target_type IN ('task', 'note', 'project')),
  target_id       UUID, -- NULL = unresolved wikilink (target does not exist yet)
  target_title    TEXT, -- raw text inside [[...]]; used to resolve later
  type            TEXT NOT NULL DEFAULT 'wikilink'
                  CHECK (type IN ('wikilink', 'embed', 'blocks', 'relates', 'duplicates')),
  alias_text      TEXT, -- [[target|alias]]
  context_snippet TEXT, -- surrounding text, shown in the backlinks panel
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX links_source_idx ON links (source_type, source_id);
CREATE INDEX links_target_idx ON links (target_type, target_id); -- backlinks + graph view

-- ──────────────────────────── CROSS-CUTTING ────────────────────────────

CREATE TABLE tags (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id UUID REFERENCES tags (id), -- nested tags: work/clients/acme
  name      TEXT NOT NULL,
  path      TEXT NOT NULL UNIQUE, -- full path, e.g. work/clients/acme
  color     TEXT
);

CREATE TABLE taggings (
  tag_id      UUID NOT NULL REFERENCES tags (id),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task', 'note', 'project')),
  entity_id   UUID NOT NULL,
  PRIMARY KEY (tag_id, entity_type, entity_id)
);
CREATE INDEX taggings_entity_idx ON taggings (entity_type, entity_id);

CREATE TABLE attachments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type  TEXT NOT NULL CHECK (entity_type IN ('task', 'note', 'project')),
  entity_id    UUID NOT NULL,
  filename     TEXT NOT NULL,
  mime_type    TEXT,
  size_bytes   BIGINT,
  storage_path TEXT NOT NULL,
  sha256       TEXT, -- dedupe identical files
  is_cover     BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX attachments_entity_idx ON attachments (entity_type, entity_id);

CREATE TABLE comments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task', 'note', 'project')),
  entity_id   UUID NOT NULL,
  parent_id   UUID REFERENCES comments (id),
  body_md     TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  edited_at   TIMESTAMPTZ
);
CREATE INDEX comments_entity_created_at_idx ON comments (entity_type, entity_id, created_at);

CREATE TABLE activity_log (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task', 'note', 'project')),
  entity_id   UUID NOT NULL,
  action      TEXT NOT NULL, -- created | updated | moved | completed | deleted | restored
  field       TEXT,
  old_value   JSONB,
  new_value   JSONB,
  source      TEXT NOT NULL DEFAULT 'user'
              CHECK (source IN ('user', 'automation', 'recurrence', 'api')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX activity_log_entity_created_at_idx ON activity_log (entity_type, entity_id, created_at);
CREATE INDEX activity_log_created_at_idx ON activity_log (created_at);

CREATE TABLE custom_fields (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  UUID REFERENCES projects (id), -- NULL = global field
  applies_to  TEXT NOT NULL DEFAULT 'task'
              CHECK (applies_to IN ('task', 'note', 'project')),
  name        TEXT NOT NULL,
  type        TEXT NOT NULL
              CHECK (type IN ('text', 'number', 'checkbox', 'date', 'select', 'multi_select', 'url', 'relation')),
  options     JSONB, -- select options, number format, relation target...
  is_required BOOLEAN NOT NULL DEFAULT false,
  rank        TEXT,
  -- NULLS NOT DISTINCT: global fields (project_id NULL) also need unique names
  UNIQUE NULLS NOT DISTINCT (project_id, applies_to, name)
);

CREATE TABLE custom_field_values (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  field_id    UUID NOT NULL REFERENCES custom_fields (id),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task', 'note', 'project')),
  entity_id   UUID NOT NULL,
  value       JSONB,
  UNIQUE (field_id, entity_id)
);
CREATE INDEX custom_field_values_entity_idx ON custom_field_values (entity_type, entity_id);

CREATE TABLE views (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     UUID REFERENCES projects (id), -- NULL = global view (Today, Upcoming, All tasks...)
  name           TEXT NOT NULL,
  entity_type    TEXT NOT NULL DEFAULT 'task'
                 CHECK (entity_type IN ('task', 'note', 'project')),
  layout         TEXT NOT NULL DEFAULT 'list'
                 CHECK (layout IN ('list', 'board', 'table', 'calendar', 'timeline', 'gantt', 'graph')),
  filter         JSONB, -- structured filter tree
  query          TEXT, -- optional JQL-like text query
  sort           JSONB,
  group_by       TEXT, -- status | priority | due | tag | custom field id...
  visible_fields JSONB,
  is_default     BOOLEAN NOT NULL DEFAULT false,
  is_pinned      BOOLEAN NOT NULL DEFAULT false,
  rank           TEXT
);

CREATE TABLE templates (
  kind        TEXT NOT NULL CHECK (kind IN ('task', 'note', 'project', 'checklist')),
  name        TEXT NOT NULL,
  content     JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- the DBML defines no id for templates; composite key also enforces unique names
  PRIMARY KEY (kind, name)
);

-- ───────────────────── AUTOMATION (Tasker-style) ─────────────────────

CREATE TABLE automations (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           TEXT NOT NULL,
  is_enabled     BOOLEAN NOT NULL DEFAULT true,
  trigger        TEXT NOT NULL CHECK (trigger IN (
    'task_created', 'status_changed', 'due_approaching', 'overdue',
    'schedule', 'time_of_day', 'location_enter', 'location_exit', 'manual'
  )),
  trigger_config JSONB, -- cron, location + radius, status id, minutes before due...
  conditions     JSONB, -- all/any rules: project, tag, priority, context, time window...
  last_run_at    TIMESTAMPTZ,
  run_count      INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE automation_actions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id   UUID NOT NULL REFERENCES automations (id),
  position        INTEGER NOT NULL,
  type            TEXT NOT NULL CHECK (type IN (
    'set_field', 'change_status', 'create_task', 'add_tag',
    'move_to_project', 'send_notification', 'call_webhook'
  )),
  config          JSONB NOT NULL,
  UNIQUE (automation_id, position)
);

CREATE TABLE automation_runs (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id  UUID NOT NULL REFERENCES automations (id),
  entity_type    TEXT CHECK (entity_type IN ('task', 'note', 'project')),
  entity_id      UUID,
  status         TEXT NOT NULL CHECK (status IN ('success', 'failed', 'skipped')),
  error          TEXT,
  started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at    TIMESTAMPTZ
);
CREATE INDEX automation_runs_automation_id_started_at_idx ON automation_runs (automation_id, started_at);

CREATE TABLE push_subscriptions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth_key    TEXT NOT NULL,
  device_name TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
