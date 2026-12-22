-- 0012: Branch-scoped notifications and safety indexes
-- Keeps old notifications visible globally while new operational notifications can belong to one shop/branch.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
CREATE INDEX IF NOT EXISTS idx_notifications_shop_id ON notifications(shop_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_shop_created ON notifications(user_id, shop_id, created_at DESC);

-- Helpful indexes for branch filtering and reports. Safe to run more than once.
CREATE INDEX IF NOT EXISTS idx_products_shop_id ON products(shop_id);
CREATE INDEX IF NOT EXISTS idx_inventory_batches_shop_id ON inventory_batches(shop_id);
CREATE INDEX IF NOT EXISTS idx_suppliers_shop_id ON suppliers(shop_id);
CREATE INDEX IF NOT EXISTS idx_customers_shop_id ON customers(shop_id);
CREATE INDEX IF NOT EXISTS idx_sales_shop_id ON sales(shop_id);
CREATE INDEX IF NOT EXISTS idx_payments_shop_id ON payments(shop_id);
CREATE INDEX IF NOT EXISTS idx_orders_shop_id ON orders(shop_id);
CREATE INDEX IF NOT EXISTS idx_expenses_shop_id ON expenses(shop_id);
CREATE INDEX IF NOT EXISTS idx_follow_ups_shop_id ON follow_ups(shop_id);
CREATE INDEX IF NOT EXISTS idx_cash_settlements_shop_id ON cash_settlements(shop_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_shop_id ON stock_movements(shop_id);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_shop_id ON supplier_payments(shop_id);
CREATE INDEX IF NOT EXISTS idx_manual_debts_shop_id ON manual_debts(shop_id);
CREATE INDEX IF NOT EXISTS idx_manual_debt_payments_shop_id ON manual_debt_payments(shop_id);
