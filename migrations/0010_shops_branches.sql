-- 0010_shops_branches.sql
-- Adds shop/branch separation so Back Desk can create branches and Admin can compare performance.

CREATE TABLE IF NOT EXISTS shops (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  code text NOT NULL UNIQUE,
  location text,
  phone text,
  manager_name text,
  opening_float numeric(12,2) NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_by integer,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

INSERT INTO shops (name, code, location, opening_float, is_default, is_active, notes)
SELECT 'Main Shop', 'MAIN', 'Default branch', 0, true, true, 'Automatically created default branch for existing records.'
WHERE NOT EXISTS (SELECT 1 FROM shops WHERE code = 'MAIN');

ALTER TABLE users ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE supplier_payments ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE cash_settlements ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);

-- Attach old users and old records to the default branch so reports do not stay empty.
UPDATE users
SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1)
WHERE shop_id IS NULL;

UPDATE sales s
SET shop_id = COALESCE(u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM users u
WHERE s.created_by = u.id AND s.shop_id IS NULL;

UPDATE sales
SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1)
WHERE shop_id IS NULL;

UPDATE payments p
SET shop_id = COALESCE(s.shop_id, u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM sales s
LEFT JOIN users u ON u.id = p.received_by
WHERE p.sale_id = s.id AND p.shop_id IS NULL;

UPDATE payments
SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1)
WHERE shop_id IS NULL;

UPDATE orders o
SET shop_id = COALESCE(u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM users u
WHERE o.created_by = u.id AND o.shop_id IS NULL;

UPDATE orders
SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1)
WHERE shop_id IS NULL;

UPDATE expenses e
SET shop_id = COALESCE(u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM users u
WHERE e.created_by = u.id AND e.shop_id IS NULL;

UPDATE expenses
SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1)
WHERE shop_id IS NULL;

UPDATE supplier_payments sp
SET shop_id = COALESCE(u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM users u
WHERE sp.paid_by = u.id AND sp.shop_id IS NULL;

UPDATE supplier_payments
SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1)
WHERE shop_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_users_shop_id ON users(shop_id);
CREATE INDEX IF NOT EXISTS idx_sales_shop_id_created_at ON sales(shop_id, created_at);
CREATE INDEX IF NOT EXISTS idx_payments_shop_id_created_at ON payments(shop_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_shop_id_created_at ON orders(shop_id, created_at);
CREATE INDEX IF NOT EXISTS idx_expenses_shop_id_created_at ON expenses(shop_id, created_at);
CREATE INDEX IF NOT EXISTS idx_cash_settlements_shop_id_created_at ON cash_settlements(shop_id, created_at);
