-- Cloudflare D1 (SQLite) schema for tasker.
-- Fresh databases only; do not edit an applied migration, add a new one.

CREATE TABLE auth_config (
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  pin_hash        TEXT,
  pin_enabled     BOOLEAN NOT NULL DEFAULT true,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until    INTEGER, -- Unix epoch milliseconds
  pin_updated_at  INTEGER,
  last_login_at   INTEGER,
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE passkeys (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  credential_id TEXT NOT NULL UNIQUE,
  public_key   TEXT NOT NULL,
  sign_count   INTEGER NOT NULL DEFAULT 0,
  transports   TEXT, -- JSON string[]
  aaguid       TEXT,
  device_type  TEXT, -- singleDevice | multiDevice
  backed_up    BOOLEAN NOT NULL DEFAULT false,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  last_used_at INTEGER,
  revoked_at   INTEGER
);

CREATE TABLE webauthn_challenges (
  id         TEXT PRIMARY KEY,
  challenge  TEXT NOT NULL UNIQUE,
  purpose    TEXT NOT NULL CHECK (purpose IN ('registration', 'authentication')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX webauthn_challenges_expires_at_idx ON webauthn_challenges (expires_at);

CREATE TABLE sessions (
  id           TEXT PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  method       TEXT NOT NULL CHECK (method IN ('pin', 'passkey')),
  passkey_id   TEXT REFERENCES passkeys (id),
  user_agent   TEXT,
  ip_address   TEXT,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  last_seen_at INTEGER,
  expires_at   INTEGER NOT NULL,
  revoked_at   INTEGER
);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE auth_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'pin_login', 'passkey_login', 'passkey_registered',
    'passkey_revoked', 'pin_changed', 'logout', 'lockout'
  )),
  success    BOOLEAN NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX auth_events_created_at_idx ON auth_events (created_at);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL, -- JSON
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE spaces (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  icon        TEXT,
  color       TEXT,
  rank        TEXT,
  archived_at INTEGER,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE workflows (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE statuses (
  id          TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL REFERENCES workflows (id),
  name        TEXT NOT NULL,
  category    TEXT NOT NULL CHECK (category IN ('todo', 'in_progress', 'done')),
  color       TEXT,
  wip_limit   INTEGER,
  rank        TEXT NOT NULL,
  UNIQUE (workflow_id, name)
);
CREATE INDEX statuses_workflow_id_rank_idx ON statuses (workflow_id, rank);

CREATE TABLE projects (
  id                TEXT PRIMARY KEY,
  space_id          TEXT REFERENCES spaces (id),
  workflow_id       TEXT REFERENCES workflows (id),
  key               TEXT NOT NULL UNIQUE CHECK (length(key) <= 10),
  name              TEXT NOT NULL,
  description_md    TEXT,
  icon              TEXT,
  color             TEXT,
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('planned', 'active', 'paused', 'completed', 'archived')),
  next_task_number  INTEGER NOT NULL DEFAULT 1,
  is_favorite       BOOLEAN NOT NULL DEFAULT false,
  rank              TEXT,
  archived_at       INTEGER,
  created_at        INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at        INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX projects_space_id_idx ON projects (space_id);

CREATE TABLE recurrence_rules (
  id         TEXT PRIMARY KEY,
  rrule      TEXT NOT NULL,
  mode       TEXT NOT NULL DEFAULT 'fixed' CHECK (mode IN ('fixed', 'after_completion')),
  timezone   TEXT,
  ends_on    TEXT, -- ISO calendar date
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE tasks (
  id             TEXT PRIMARY KEY,
  project_id     TEXT REFERENCES projects (id),
  number         INTEGER,
  recurrence_id  TEXT REFERENCES recurrence_rules (id),
  status_id      TEXT REFERENCES statuses (id),
  title          TEXT NOT NULL,
  content_md     TEXT,
  priority       TEXT NOT NULL DEFAULT 'none'
                 CHECK (priority IN ('none', 'low', 'medium', 'high', 'urgent')),
  rank           TEXT,
  start_date     TEXT,
  due_at         INTEGER, -- Unix epoch milliseconds
  due_has_time   BOOLEAN NOT NULL DEFAULT false,
  scheduled_for  TEXT, -- ISO calendar date
  completed_at   INTEGER,
  is_pinned      BOOLEAN NOT NULL DEFAULT false,
  archived_at    INTEGER,
  deleted_at     INTEGER,
  created_at     INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at     INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  UNIQUE (project_id, number)
);

CREATE INDEX tasks_status_id_rank_idx ON tasks (status_id, rank);
CREATE INDEX tasks_due_at_idx ON tasks (due_at);
CREATE INDEX tasks_scheduled_for_idx ON tasks (scheduled_for);
CREATE INDEX tasks_completed_at_idx ON tasks (completed_at);
CREATE INDEX tasks_open_project_status_rank_idx ON tasks (project_id, status_id, rank)
  WHERE deleted_at IS NULL AND archived_at IS NULL;
CREATE INDEX tasks_open_due_at_idx ON tasks (due_at)
  WHERE deleted_at IS NULL AND archived_at IS NULL AND completed_at IS NULL;
CREATE INDEX tasks_open_scheduled_for_idx ON tasks (scheduled_for)
  WHERE deleted_at IS NULL AND archived_at IS NULL AND completed_at IS NULL;

CREATE TABLE checklists (
  id      TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks (id),
  title   TEXT NOT NULL,
  rank    TEXT
);
CREATE TABLE checklist_items (
  id            TEXT PRIMARY KEY,
  checklist_id  TEXT NOT NULL REFERENCES checklists (id),
  content       TEXT NOT NULL,
  is_done       BOOLEAN NOT NULL DEFAULT false,
  done_at       INTEGER,
  due_at        INTEGER,
  rank          TEXT
);

CREATE TABLE contexts (
  id     TEXT PRIMARY KEY,
  name   TEXT NOT NULL UNIQUE,
  icon   TEXT,
  color  TEXT,
  rule   TEXT
);
CREATE TABLE task_contexts (
  task_id    TEXT NOT NULL REFERENCES tasks (id),
  context_id TEXT NOT NULL REFERENCES contexts (id),
  PRIMARY KEY (task_id, context_id)
);

CREATE TABLE reminders (
  id             TEXT PRIMARY KEY,
  task_id        TEXT NOT NULL REFERENCES tasks (id),
  kind           TEXT NOT NULL CHECK (kind IN ('absolute', 'relative_to_due', 'location')),
  remind_at      INTEGER,
  offset_minutes INTEGER,
  latitude       NUMERIC(9, 6),
  longitude      NUMERIC(9, 6),
  radius_m       INTEGER,
  sent_at        INTEGER,
  dismissed_at   INTEGER,
  snoozed_until  INTEGER
);
CREATE INDEX reminders_remind_at_sent_at_idx ON reminders (remind_at, sent_at);

CREATE TABLE time_entries (
  id               TEXT PRIMARY KEY,
  task_id          TEXT NOT NULL REFERENCES tasks (id),
  kind             TEXT NOT NULL DEFAULT 'timer'
                   CHECK (kind IN ('manual', 'timer', 'pomodoro')),
  started_at       INTEGER NOT NULL,
  ended_at         INTEGER,
  duration_seconds INTEGER,
  note             TEXT
);
CREATE INDEX time_entries_task_id_started_at_idx ON time_entries (task_id, started_at);

CREATE TABLE habits (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  icon         TEXT,
  color        TEXT,
  rrule        TEXT,
  target_count INTEGER NOT NULL DEFAULT 1,
  archived_at  INTEGER,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE TABLE habit_logs (
  id        TEXT PRIMARY KEY,
  habit_id  TEXT NOT NULL REFERENCES habits (id),
  log_date  TEXT NOT NULL,
  count     INTEGER NOT NULL DEFAULT 1,
  note      TEXT,
  UNIQUE (habit_id, log_date)
);

CREATE TABLE tags (
  id     TEXT PRIMARY KEY,
  name   TEXT NOT NULL,
  path   TEXT NOT NULL UNIQUE,
  color  TEXT
);
CREATE TABLE taggings (
  tag_id      TEXT NOT NULL REFERENCES tags (id),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task', 'note', 'project')),
  entity_id   TEXT NOT NULL,
  PRIMARY KEY (tag_id, entity_type, entity_id)
);
CREATE INDEX taggings_entity_idx ON taggings (entity_type, entity_id);

CREATE TABLE comments (
  id          TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task', 'note', 'project')),
  entity_id   TEXT NOT NULL,
  parent_id   TEXT REFERENCES comments (id),
  body_md     TEXT NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  edited_at   INTEGER
);
CREATE INDEX comments_entity_created_at_idx ON comments (entity_type, entity_id, created_at);

CREATE TABLE activity_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task', 'note', 'project')),
  entity_id   TEXT NOT NULL,
  action      TEXT NOT NULL,
  field       TEXT,
  old_value   TEXT, -- JSON
  new_value   TEXT, -- JSON
  source      TEXT NOT NULL DEFAULT 'user'
              CHECK (source IN ('user', 'automation', 'recurrence', 'api')),
  created_at  INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX activity_log_entity_created_at_idx ON activity_log (entity_type, entity_id, created_at);
CREATE INDEX activity_log_created_at_idx ON activity_log (created_at);

-- Cross-phase tables already used by later migrations are intentionally not created here.

-- ───────────────────────────── Seeds ─────────────────────────────

INSERT INTO auth_config (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

INSERT OR IGNORE INTO workflows (id, name, is_default, created_at)
VALUES ('11111111-1111-4111-8111-111111111111', 'Default', true, unixepoch() * 1000);

INSERT OR IGNORE INTO statuses (id, workflow_id, name, category, color, rank) VALUES
  ('11111111-1111-4111-8111-111111111121', '11111111-1111-4111-8111-111111111111', 'Backlog',     'todo',        NULL, '000000001'),
  ('11111111-1111-4111-8111-111111111122', '11111111-1111-4111-8111-111111111111', 'To Do',       'todo',        NULL, '000000002'),
  ('11111111-1111-4111-8111-111111111123', '11111111-1111-4111-8111-111111111111', 'In Progress', 'in_progress', NULL, '000000003'),
  ('11111111-1111-4111-8111-111111111124', '11111111-1111-4111-8111-111111111111', 'Done',        'done',        NULL, '000000004');
