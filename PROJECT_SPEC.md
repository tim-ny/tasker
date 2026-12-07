# tasker — Project Spec (instructions for the AI building this)

Working name: **tasker**. A private, single-user task + notes app that combines the best ideas of Notion, Obsidian, Jira, Trello and Tasker. It is for **one person only (the owner)**, hosted on **Cloudflare Workers**, and must be usable **from anywhere** (phone, laptop, any browser) as an installable PWA.

Read this whole file before writing code. When this file and your habits disagree, this file wins. If something is ambiguous, ask one short question or pick the simplest option and state your assumption in your reply.

---

## 1. Goals and non-goals

### Goals
- One place for tasks, projects, notes, habits and automations.
- Fast capture: add a task or note in under 3 seconds from any device.
- Works well on a phone (mobile-first), great on desktop (keyboard-first).
- Cheap to run: stay inside Cloudflare free/low-cost limits.
- Own my data: everything exportable (JSON + Markdown), regular backups.

### Non-goals (do NOT build these)
- No multi-user support: no sign-up, no teams, no sharing, no roles, no `users` table, no `user_id` columns.
- No email/password login, no OAuth/social login, no password reset by email.
- No third-party analytics or tracking.
- No billing, plans, or admin dashboards.
- No real-time collaboration.

---

## 2. Decisions already made

| Area | Decision |
|---|---|
| Hosting | Cloudflare Workers (static assets + API in one Worker project) |
| Database | **Supabase Postgres** (accessed only from the Worker via Hyperdrive; never from the browser) |
| Files | **Supabase Storage** — private buckets, served via short-lived signed URLs |
| Scheduled work | Workers Cron Triggers (reminders, recurring tasks, automations, backups) |
| Auth | Secret PIN (hashed) **or** passkey (WebAuthn). Nothing else. **Not** Supabase Auth. |
| Language | TypeScript end to end |
| Users | Exactly one owner |
| Frontend | Vue 3 SPA/PWA with **Nuxt UI v4** components (Vite plugin), Tailwind 4, Pinia, vue-router |
| Query layer | **Drizzle ORM** (node-postgres driver through Hyperdrive) |

The schema was designed in `personal_os.dbml` (PostgreSQL flavored) and **that file is the source of truth for tables and relationships.** Because Supabase is Postgres, it maps directly — section 5 lists the Postgres conventions.

### Supabase rules (important)
- Migrations live in `supabase/migrations/` (Supabase CLI). Never edit an applied migration; add a new one.
- Tables are created **by migrations only** — never via the dashboard (dashboard-created tables get RLS enabled by default).
- RLS stays **off** for all tables: nothing in this app queries Supabase directly. The Vue app only talks to `/api/*`; the service-role key and DB connection strings live in Worker secrets and never reach the browser.
- Free-tier projects **pause after ~1 week of inactivity** — a daily keep-alive (or Pro plan) is required or cron/automations silently stop.
- No automated backups on free tier — the Phase 8 export/backup plan is mandatory, not optional.

---

## 3. Authentication and security

There is no user account. The app is locked until the owner proves identity.

### PIN login
- Login page has one PIN field. PIN is at least 6 digits (allow longer / alphanumeric passphrase).
- Store only a salted hash in `auth_config.pin_hash`. Never log or store the PIN.
- Hash with **Argon2id** if it fits the Worker CPU budget, otherwise **PBKDF2-SHA256 via WebCrypto** with a high iteration count. Add a server-side **pepper** stored as a Worker secret. Note: Workers' WebCrypto caps PBKDF2 at **100,000 iterations** (platform CPU guard) — use exactly that; it is the strongest allowed.
- Note: the Workers Free plan has a very small CPU limit per request, so strong password hashing may need the **Workers Paid plan** ($5/month). Assume Paid.
- Lockout: increment `failed_attempts` on each wrong PIN; apply exponential backoff using `locked_until`. Reset on success. Log every attempt in `auth_events`.
- Compare hashes in constant time. Return the same generic error for every failure.

### Passkeys (WebAuthn)
- Registration and login use WebAuthn. Store credentials in `passkeys` (credential id, public key, sign count, transports).
- Challenges live in `webauthn_challenges` with a short expiry and are single use.
- RP ID and allowed origin come from environment variables (production domain), not hardcoded: `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN` (comma-separated allowlist); optional `WEBAUTHN_RP_NAME`.
- The owner can list, rename and revoke passkeys in Settings. Keep at least one login method enabled at all times (never allow locking yourself out).
- Registering the first passkey requires an active PIN session.

### First-run setup
- No public sign-up. On first deploy, a one-time `/setup` flow sets the initial PIN. It must require a **setup secret** from a Worker secret (`SETUP_TOKEN`) and disable itself once `pin_hash` exists.

### Sessions
- Random 256-bit token in an `HttpOnly; Secure; SameSite=Strict` cookie. Store only a **hash** of the token in `sessions.token_hash`.
- Sliding expiry (e.g. 30 days) with the ability to revoke any session. Show active sessions in Settings.
- Every `/api/*` route requires a valid session except `/api/auth/*` and `/setup`.
- Add CSRF protection for state-changing requests (origin check plus SameSite cookie is acceptable).

### Hardening checklist
- Security headers: strict CSP, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'`, HSTS.
- Rate limit auth endpoints (Cloudflare rate limiting rules or a DB-based counter).
- Secrets only via `wrangler secret` (pepper, setup token, VAPID private key, Supabase service-role key). Never commit secrets.
- Validate all input with Zod. Parameterize every SQL query. Sanitize rendered markdown (no raw HTML injection).
- Attachments are served through authenticated routes or short-lived signed URLs, never public buckets.

---

## 4. Features

Grouped by area. Phase numbers refer to section 8.

### Tasks (Jira + Trello + Todoist)
- Inbox (tasks with no project), projects grouped into spaces, sub-projects.
- Task fields: title, markdown description, status, priority (none/low/medium/high/urgent), type (task/bug/story/epic/custom), due date/time, scheduled day ("do date"), start date, estimate, story points, tags, parent/subtasks, pin, archive.
- Project keys and numbers like `APP-12`, minted from `projects.next_task_number` atomically.
- Custom workflows per project: statuses with categories (todo / in progress / done), allowed transitions, optional WIP limits.
- Board view (Trello): columns are statuses, drag and drop reorders via fractional `rank` strings.
- Checklists with items (Trello).
- Recurring tasks (RFC 5545 RRULE), either fixed schedule or "N days after completion". On completion, create the next occurrence.
- Dependencies and relations: blocks, relates to, duplicates.
- Sprints and milestones (Jira), with a simple sprint board and closing a sprint moves unfinished tasks to backlog or next sprint.
- Time tracking: start/stop timer, manual entries, Pomodoro mode, totals per task/project/day.
- Reminders: absolute time, relative to due date, and location based (Tasker-style, evaluated client-side via the PWA).
- Contexts (@home, @errands, @deep-work) attachable to tasks.

### Notes and knowledge (Obsidian + Notion)
- Markdown notes with folders and nested pages.
- `[[Wikilinks]]`, `[[Note|alias]]`, `![[embeds]]`. Links also work from tasks to notes and notes to tasks.
- On save, rebuild that item's rows in `links`. Unresolved links are kept with `target_id = NULL` and resolved when a matching note appears.
- Backlinks panel (with context snippets) and a graph view built from `links`.
- Daily notes: one per date, created on demand, with a template.
- Note properties (frontmatter) and aliases.
- Version history in `note_versions` (snapshot on meaningful change, not every keystroke).
- Nested tags like `work/clients/acme`, shared by tasks, notes and projects.
- Full-text search across tasks and notes using Postgres full-text (`tsvector` + GIN).
- Command palette (Ctrl/Cmd+K) to jump to anything and run actions.

### Views and customization (Notion)
- Saved views per project or global: list, board, table, calendar, timeline/gantt, graph.
- Each view stores filter (structured JSON), optional text query, sort, group-by and visible fields.
- Built-in smart views: Today, Upcoming, Overdue, Inbox, Recently completed, Pinned.
- Custom fields (text, number, checkbox, date, select, multi-select, URL, relation) scoped globally or per project, stored in `custom_fields` / `custom_field_values`.
- Templates for tasks, notes, projects and checklists.

### Habits
- Habits with a schedule, daily/weekly target, streaks and a simple heatmap, backed by `habits` and `habit_logs`.

### Automations (Tasker)
- Trigger → conditions → ordered actions, stored in `automations` and `automation_actions`, with a run log in `automation_runs`.
- Triggers: task created, status changed, due approaching, overdue, schedule, time of day, manual (location triggers are client-assisted).
- Actions: set field, change status, create task, add tag, move to project, send notification, call webhook.
- Cron Trigger evaluates time-based automations. Event-based ones run inline when the event happens.
- Guard against loops (an automation must not retrigger itself endlessly) and cap actions per run.

### Notifications
- Web Push (VAPID) to subscribed devices in `push_subscriptions`. Reminders are sent from the Cron Trigger by checking `reminders` that are due and unsent.

### Collaboration-free extras
- Comments on tasks, notes and projects act as a private journal/log.
- `activity_log` records changes (field, old value, new value, source) for history, "what did I do this week", and undo.
- Attachments stored in Supabase Storage (private bucket), referenced from `attachments` (store path + sha256 for dedupe).

---

## 5. Data rules (Supabase / PostgreSQL)

Implement `personal_os.dbml` with these Postgres conventions (migrations in `supabase/migrations/`):

- `uuid` → `uuid PRIMARY KEY DEFAULT gen_random_uuid()`; the API may also generate ids with `crypto.randomUUID()`.
- `jsonb` → native `JSONB`. Validate with Zod on write.
- `timestamptz` → native `TIMESTAMPTZ` (UTC). `date` → native `DATE`. Keep the owner's timezone in `settings` and convert at the edges.
- `boolean` → native `BOOLEAN`.
- Enums → `TEXT` with a `CHECK (col IN (...))` constraint (not native PG enum types — easier to evolve).
- `bigint [increment]` → `BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY`.
- `varchar` → `TEXT` (with a `length()` CHECK where the DBML sets a max, e.g. `projects.key`).
- Unique indexes where a column may be NULL (`tasks (project_id, number)`, `notes.slug`) keep Postgres's default **NULLS DISTINCT** so multiple NULLs don't collide. Where NULL must also be unique (root `folders (parent_id, name)`, global `custom_fields (project_id, applies_to, name)`), use `NULLS NOT DISTINCT`.
- `auth_config` is a singleton: `CHECK (id = 1)`.
- Foreign keys are real and enforced. Polymorphic references (`entity_type` + `entity_id`) cannot have FKs, so enforce them in code and delete dependent rows in the same transaction when deleting an entity.
- Full-text search: stored generated `TSVECTOR` columns (`to_tsvector('english', ...)`) on `tasks (title, content_md)` and `notes (title, content_md)` with GIN indexes — always in sync, no triggers. Add `pg_trgm` GIN indexes later if fuzzy/partial matching is needed.
- `rank` columns are fractional-index strings. Reordering updates only the moved row.
- Soft delete via `deleted_at`; archive via `archived_at`. Default queries exclude both — use partial indexes (`WHERE deleted_at IS NULL AND archived_at IS NULL`) for hot list queries.

### Postgres-specific rules
- Use **real transactions** (`db.transaction(...)`) for anything atomic — e.g. minting a task number from `projects.next_task_number` and inserting the task.
- Keep hot queries indexed anyway; check plans with `EXPLAIN ANALYZE` for list, search, backlink and agenda queries.
- Paginate lists. Never `SELECT *` over large text columns for list views; fetch content only on open.
- Migrations: numbered SQL files in `supabase/migrations/`, applied with the Supabase CLI. Never edit an applied migration; add a new one. Seed data (default workflow, default task types, singleton `auth_config` row) goes in a migration.

---

## 6. API and code conventions

- REST JSON under `/api/...`. Resource names plural (`/api/tasks`, `/api/notes`). Use proper HTTP status codes and a consistent error shape: `{ "error": { "code": "...", "message": "..." } }`.
- Shared Zod schemas used by both API validation and frontend types.
- Keep business logic (task numbering, recurrence, link extraction, automations) in plain, testable modules, not inside route handlers.
- Use Drizzle ORM over Hyperdrive for queries; wrap multi-statement operations in one transaction.
- Idempotent cron jobs: running a job twice must not duplicate reminders, recurring tasks or backups.
- Write an `activity_log` row for user-visible changes, with `source` set to `user`, `automation`, `recurrence` or `api`.
- Tests: unit tests for recurrence, link parsing, rank generation, auth lockout logic and automation loop guard. A few end-to-end checks for login and creating a task.
- Formatting and linting configured from day one. TypeScript strict mode on.

---

## 7. UX requirements

- **Mobile-first PWA**: installable, works in standalone mode, large touch targets, bottom navigation on phones.
- **Quick capture**: global add button and keyboard shortcut. Natural-language dates in the title ("tomorrow 5pm", "every monday") are a nice-to-have.
- Keyboard shortcuts and the command palette on desktop.
- Light and dark mode following the system, with a manual override.
- Fast: show cached data immediately and update in the background; optimistic UI for toggling, reordering and completing tasks.
- Offline: at minimum, the app shell loads offline and shows a clear offline state. Queued offline writes are a later enhancement, not an MVP requirement.
- Accessibility basics: semantic HTML, focus states, labels, sufficient contrast.

---

## 8. Build order

Complete one phase at a time. Each phase must run, be deployable, and keep existing features working before starting the next.

0. **Foundation**: repo, Wrangler config + Hyperdrive to Supabase, schema migration in `supabase/migrations/`, Hono API skeleton, frontend shell (Vue + Nuxt UI), `/setup`, PIN login, sessions, security headers. Deployable and locked down.
1. **Core tasks**: spaces, projects, Inbox, statuses/workflows, tasks CRUD, tags, priorities, due dates, Today / Upcoming / Overdue views, search.
2. **Boards and structure**: board view with drag and drop, subtasks, checklists, epics, relations, activity log, comments.
3. **Time and reminders**: recurring tasks, reminders, Cron Trigger, Web Push, time tracking.
4. **Notes**: markdown notes, folders, wikilinks, backlinks, daily notes, full-text search, version history, attachments in Supabase Storage.
5. **Passkeys**: WebAuthn registration and login, passkey management, session management UI.
6. **Power features**: custom fields, saved views (table, calendar, timeline, graph), sprints, milestones, templates.
7. **Automations and habits**: automation engine with run log, contexts, habits, location reminders (client-assisted).
8. **Safety net**: JSON + Markdown export, import, scheduled backups to Supabase Storage, restore procedure documented.

---

## 9. Definition of done (for every change)

- Types check, lint passes, tests pass.
- New or changed tables ship with a migration, and the migration applies cleanly on an empty Postgres database.
- No new route is reachable without a session (unless it is part of auth or setup).
- Hot queries have indexes and don't scan whole tables.
- No secrets, PINs, tokens or personal data in logs or committed files.
- A short note in your reply: what changed, how to run or test it, and anything you assumed.

## 10. How to work with me

- Work in small steps; don't rewrite unrelated code.
- Don't add libraries, services or features outside this spec without asking.
- If a requirement conflicts with Cloudflare or Supabase limits (CPU time, connection limits, project pausing, request size), say so and propose the smallest change that works.
- Prefer boring, well-supported solutions over clever ones.
- Keep this file updated if a decision changes, so it stays the single source of truth.
