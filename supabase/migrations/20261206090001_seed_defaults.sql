-- Seed data required before Phase 1 (spec §5): singleton auth_config row,
-- default workflow with default statuses, and default task types.

INSERT INTO auth_config (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- Default workflow + statuses (todo / in_progress / done categories)
WITH wf AS (
  INSERT INTO workflows (name, is_default)
  VALUES ('Default', true)
  RETURNING id
)
INSERT INTO statuses (workflow_id, name, category, color, rank)
SELECT wf.id, s.name, s.category, s.color, s.rank
FROM wf
CROSS JOIN (VALUES
  ('Backlog',     'todo',        NULL, '1000'),
  ('To Do',       'todo',        NULL, '2000'),
  ('In Progress', 'in_progress', NULL, '3000'),
  ('Done',        'done',        NULL, '4000')
) AS s(name, category, color, rank);

-- Default task types (from the DBML note); Epic is a container type
INSERT INTO task_types (name, icon, color, is_container, rank)
VALUES
  ('Task',  'i-tabler-checkbox',   NULL, false, '1000'),
  ('Bug',   'i-tabler-bug',        NULL, false, '2000'),
  ('Story', 'i-tabler-book',       NULL, false, '3000'),
  ('Epic',  'i-tabler-layers-sub', NULL, true,  '4000'),
  ('Idea',  'i-tabler-bulb',       NULL, false, '5000'),
  ('Errand', 'i-tabler-route',     NULL, false, '6000');
