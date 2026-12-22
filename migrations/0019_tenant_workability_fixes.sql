-- 0019_tenant_workability_fixes.sql
-- Final stability fixes for the SaaS/tenant upgrade. Safe to run more than once.

-- Align subscription plan metadata with the application code.
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS code text;
UPDATE subscription_plans SET code = lower(regexp_replace(name, '[^a-zA-Z0-9]+', '_', 'g')) WHERE code IS NULL OR code = '';
UPDATE subscription_plans SET code = 'starter' WHERE lower(name) = 'starter';
UPDATE subscription_plans SET code = 'business' WHERE lower(name) = 'business';
UPDATE subscription_plans SET code = 'enterprise' WHERE lower(name) = 'enterprise';
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_plans_code ON subscription_plans(code);

-- Stock transfers must also belong to a client business in shared-database mode.
ALTER TABLE stock_transfers ADD COLUMN IF NOT EXISTS client_business_id integer REFERENCES client_businesses(id);
UPDATE stock_transfers st
SET client_business_id = COALESCE(fs.client_business_id, ts.client_business_id, p.client_business_id)
FROM shops fs, shops ts, products p
WHERE fs.id = st.from_shop_id
  AND ts.id = st.to_shop_id
  AND p.id = st.product_id
  AND st.client_business_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_stock_transfers_client_business_id ON stock_transfers(client_business_id);

-- Every client business needs a default branch to prevent branchless Admin/Staff work.
INSERT INTO shops (client_business_id, name, code, location, is_default, is_active, notes, created_at, updated_at)
SELECT cb.id,
       'General / Main Shop',
       left(cb.business_code || '-MAIN', 40),
       cb.address,
       true,
       true,
       'Auto-created default branch for this business',
       now(),
       now()
FROM client_businesses cb
WHERE NOT EXISTS (
  SELECT 1 FROM shops s WHERE s.client_business_id = cb.id AND s.is_default = true
)
ON CONFLICT (code) DO NOTHING;

-- Every client business needs a subscription row so plan limits can be enforced immediately.
INSERT INTO client_subscriptions (client_business_id, plan_id, status, starts_at, expires_at, payment_status, allowed_branches, allowed_users, allowed_admins, enabled_modules, notes)
SELECT cb.id,
       sp.id,
       'trial',
       now(),
       now() + interval '14 days',
       'pending',
       sp.max_branches,
       sp.max_users,
       sp.max_admins,
       sp.modules,
       'Auto-created trial subscription'
FROM client_businesses cb
JOIN subscription_plans sp ON sp.code = 'starter'
WHERE NOT EXISTS (
  SELECT 1 FROM client_subscriptions cs WHERE cs.client_business_id = cb.id
);

-- Every client business needs a tenant database config row, even while using shared database mode.
INSERT INTO client_database_configs (client_business_id, isolation_mode, provisioning_status)
SELECT cb.id, 'shared_database', 'ready'
FROM client_businesses cb
WHERE NOT EXISTS (
  SELECT 1 FROM client_database_configs cdc WHERE cdc.client_business_id = cb.id
);

-- Safer indexes for tenant + branch filtering.
CREATE INDEX IF NOT EXISTS idx_products_client_shop ON products(client_business_id, shop_id);
CREATE INDEX IF NOT EXISTS idx_inventory_batches_client_shop ON inventory_batches(client_business_id, shop_id);
CREATE INDEX IF NOT EXISTS idx_customers_client_shop ON customers(client_business_id, shop_id);
CREATE INDEX IF NOT EXISTS idx_suppliers_client_shop ON suppliers(client_business_id, shop_id);
CREATE INDEX IF NOT EXISTS idx_sales_client_shop_created ON sales(client_business_id, shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_client_shop_created ON payments(client_business_id, shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_client_shop_created ON expenses(client_business_id, shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_client_shop_created ON orders(client_business_id, shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cash_settlements_client_shop_created ON cash_settlements(client_business_id, shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_client_shop_created ON notifications(client_business_id, shop_id, created_at DESC);
