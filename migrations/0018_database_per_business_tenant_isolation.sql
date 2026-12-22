-- 0018_database_per_business_tenant_isolation.sql
-- Adds safe tenant database metadata and stronger client isolation columns.

CREATE TABLE IF NOT EXISTS client_database_configs (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_business_id integer NOT NULL REFERENCES client_businesses(id) ON DELETE CASCADE,
  isolation_mode text NOT NULL DEFAULT 'shared_database',
  database_name text,
  database_url_env_key text,
  provisioning_status text NOT NULL DEFAULT 'not_started',
  last_migration_at timestamp,
  last_error text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT client_database_configs_mode_check CHECK (isolation_mode IN ('shared_database', 'database_per_business')),
  CONSTRAINT client_database_configs_status_check CHECK (provisioning_status IN ('not_started', 'provisioning', 'ready', 'failed'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_client_database_configs_client ON client_database_configs(client_business_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_client_database_configs_database_name ON client_database_configs(database_name) WHERE database_name IS NOT NULL;

ALTER TABLE client_businesses ADD COLUMN IF NOT EXISTS isolation_mode text NOT NULL DEFAULT 'shared_database';
ALTER TABLE client_businesses ADD COLUMN IF NOT EXISTS database_provisioned boolean NOT NULL DEFAULT false;

ALTER TABLE shipments ADD COLUMN IF NOT EXISTS client_business_id integer REFERENCES client_businesses(id);
ALTER TABLE manual_debts ADD COLUMN IF NOT EXISTS client_business_id integer REFERENCES client_businesses(id);
ALTER TABLE manual_debt_payments ADD COLUMN IF NOT EXISTS client_business_id integer REFERENCES client_businesses(id);
ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS client_business_id integer REFERENCES client_businesses(id);
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS client_business_id integer REFERENCES client_businesses(id);
ALTER TABLE custom_pages ADD COLUMN IF NOT EXISTS client_business_id integer REFERENCES client_businesses(id);
ALTER TABLE settlement_history ADD COLUMN IF NOT EXISTS client_business_id integer REFERENCES client_businesses(id);
ALTER TABLE customer_custom_fields ADD COLUMN IF NOT EXISTS client_business_id integer REFERENCES client_businesses(id);
ALTER TABLE supplier_payments ADD COLUMN IF NOT EXISTS client_business_id integer REFERENCES client_businesses(id);

-- Keep existing shared-database tenants safe by backfilling client_business_id through branch/user relationships where possible.
UPDATE users u SET client_business_id = s.client_business_id FROM shops s WHERE u.shop_id = s.id AND u.client_business_id IS NULL AND s.client_business_id IS NOT NULL;
UPDATE products p SET client_business_id = s.client_business_id FROM shops s WHERE p.shop_id = s.id AND p.client_business_id IS NULL AND s.client_business_id IS NOT NULL;
UPDATE inventory_batches b SET client_business_id = COALESCE(s.client_business_id, p.client_business_id) FROM products p LEFT JOIN shops s ON s.id = b.shop_id WHERE b.product_id = p.id AND b.client_business_id IS NULL;
UPDATE suppliers sp SET client_business_id = s.client_business_id FROM shops s WHERE sp.shop_id = s.id AND sp.client_business_id IS NULL AND s.client_business_id IS NOT NULL;
UPDATE customers c SET client_business_id = s.client_business_id FROM shops s WHERE c.shop_id = s.id AND c.client_business_id IS NULL AND s.client_business_id IS NOT NULL;
UPDATE sales sa SET client_business_id = COALESCE(s.client_business_id, u.client_business_id) FROM users u LEFT JOIN shops s ON s.id = sa.shop_id WHERE sa.created_by = u.id AND sa.client_business_id IS NULL;
UPDATE payments p SET client_business_id = COALESCE(sa.client_business_id, s.client_business_id, u.client_business_id) FROM sales sa LEFT JOIN shops s ON s.id = p.shop_id LEFT JOIN users u ON u.id = p.received_by WHERE p.sale_id = sa.id AND p.client_business_id IS NULL;
UPDATE orders o SET client_business_id = COALESCE(s.client_business_id, u.client_business_id) FROM users u LEFT JOIN shops s ON s.id = o.shop_id WHERE o.created_by = u.id AND o.client_business_id IS NULL;
UPDATE expenses e SET client_business_id = COALESCE(s.client_business_id, u.client_business_id) FROM users u LEFT JOIN shops s ON s.id = e.shop_id WHERE e.created_by = u.id AND e.client_business_id IS NULL;
UPDATE notifications n SET client_business_id = COALESCE(s.client_business_id, u.client_business_id) FROM users u LEFT JOIN shops s ON s.id = n.shop_id WHERE n.user_id = u.id AND n.client_business_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_products_client_shop ON products(client_business_id, shop_id);
CREATE INDEX IF NOT EXISTS idx_inventory_client_shop ON inventory_batches(client_business_id, shop_id);
CREATE INDEX IF NOT EXISTS idx_suppliers_client_shop ON suppliers(client_business_id, shop_id);
CREATE INDEX IF NOT EXISTS idx_customers_client_shop ON customers(client_business_id, shop_id);
CREATE INDEX IF NOT EXISTS idx_sales_client_shop_created ON sales(client_business_id, shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_client_shop_created ON payments(client_business_id, shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_client_shop_created ON orders(client_business_id, shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_client_shop_created ON expenses(client_business_id, shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_client_shop_created ON notifications(client_business_id, shop_id, created_at DESC);
