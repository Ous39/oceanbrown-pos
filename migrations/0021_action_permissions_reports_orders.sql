-- Adds sensitive action permissions so Admin/Back Desk can grant employees exact powers
-- such as edit, undo, delete, approve, export, and correction access without making them admins.
CREATE TABLE IF NOT EXISTS action_permissions (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action_key text NOT NULL,
  can_access boolean NOT NULL DEFAULT false,
  granted_by integer REFERENCES users(id),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS action_permissions_user_action_idx
  ON action_permissions(user_id, action_key);

CREATE INDEX IF NOT EXISTS action_permissions_user_id_idx
  ON action_permissions(user_id);
