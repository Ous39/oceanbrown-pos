-- Security and client-control upgrade
-- 1) Normal Admin can be limited from creating other Admin accounts.
-- 2) Normal Admin UI should not expose owner/back-office wording.
-- 3) Single-device login uses the existing connect-pg-simple session table; no extra table is required.

INSERT INTO settings (key, value, description, updated_by)
VALUES
  ('admin_can_create_admins', 'false', 'Controls whether normal Admin users can create additional Administrator accounts.', NULL),
  ('admin_admin_creation_limit', '0', 'Maximum number of Administrator accounts a normal Admin can create when allowed.', NULL)
ON CONFLICT (key) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'session') THEN
    CREATE INDEX IF NOT EXISTS idx_session_user_id_json ON "session" (((sess->>'userId')));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_created_by_role ON users(created_by, role);
