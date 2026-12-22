-- Back Desk client controls
-- Adds creator tracking so Back Desk can limit how many accounts an Admin creates.

ALTER TABLE users ADD COLUMN IF NOT EXISTS created_by integer REFERENCES users(id);

INSERT INTO settings (key, value, description, updated_at)
VALUES
  ('branch_management_enabled_for_admin', 'false', 'When true and Back Desk has created at least one non-default branch, Admin can see branch selector and Shops / Branches.' , NOW()),
  ('admin_user_creation_limit', '5', 'Maximum number of user accounts a normal Admin can create. Back Desk is unlimited.', NOW())
ON CONFLICT (key) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_users_created_by ON users(created_by);
CREATE INDEX IF NOT EXISTS idx_users_role_created_by ON users(role, created_by);
