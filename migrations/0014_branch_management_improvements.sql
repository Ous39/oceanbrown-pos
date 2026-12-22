-- Branch Management Improvements
-- Safe indexes used by the upgraded Shops / Branches page and branch performance filters.

CREATE INDEX IF NOT EXISTS idx_shops_active ON shops(is_active);
CREATE INDEX IF NOT EXISTS idx_shops_default ON shops(is_default);
CREATE INDEX IF NOT EXISTS idx_shops_name_code ON shops(name, code);
CREATE INDEX IF NOT EXISTS idx_users_shop_active ON users(shop_id, is_active);
CREATE INDEX IF NOT EXISTS idx_products_shop_active ON products(shop_id, is_active);
CREATE INDEX IF NOT EXISTS idx_customers_shop ON customers(shop_id);
CREATE INDEX IF NOT EXISTS idx_suppliers_shop ON suppliers(shop_id);
CREATE INDEX IF NOT EXISTS idx_notifications_shop_created ON notifications(shop_id, created_at);
