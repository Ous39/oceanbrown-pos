-- Page Permissions Upgrade
-- Makes permission lookups reliable and prevents duplicate permission rows per user/page.

DELETE FROM page_permissions a
USING page_permissions b
WHERE a.user_id = b.user_id
  AND a.page_path = b.page_path
  AND a.id < b.id;

CREATE UNIQUE INDEX IF NOT EXISTS page_permissions_user_page_unique_idx
  ON page_permissions(user_id, page_path);

CREATE INDEX IF NOT EXISTS page_permissions_user_id_idx
  ON page_permissions(user_id);

CREATE INDEX IF NOT EXISTS users_role_active_shop_idx
  ON users(role, is_active, shop_id);
