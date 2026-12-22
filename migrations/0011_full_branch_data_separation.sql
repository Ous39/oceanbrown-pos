-- 0011_full_branch_data_separation.sql
-- Extends branch/shop separation to every operational module.
-- After this migration, Shop 1 and Shop 2 can keep separate products, inventory,
-- suppliers, creditors, debtors, customers, follow-ups, stock movements, and settlement history.

DO $$
DECLARE
  default_shop_id integer;
BEGIN
  SELECT id INTO default_shop_id FROM shops WHERE code = 'MAIN' LIMIT 1;
  IF default_shop_id IS NULL THEN
    INSERT INTO shops (name, code, location, opening_float, is_default, is_active, notes)
    VALUES ('Main Shop', 'MAIN', 'Default branch', 0, true, true, 'Automatically created default branch for existing records.')
    RETURNING id INTO default_shop_id;
  END IF;
END $$;

ALTER TABLE products ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE inventory_batches ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE shipments ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE follow_ups ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE manual_debts ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE manual_debt_payments ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);
ALTER TABLE settlement_history ADD COLUMN IF NOT EXISTS shop_id integer REFERENCES shops(id);

-- Backfill old records to the user's shop first, then Main Shop.
UPDATE products p
SET shop_id = COALESCE(u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM users u
WHERE p.created_by = u.id AND p.shop_id IS NULL;
UPDATE products SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1) WHERE shop_id IS NULL;

UPDATE suppliers s
SET shop_id = COALESCE(u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM users u
WHERE s.created_by = u.id AND s.shop_id IS NULL;
UPDATE suppliers SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1) WHERE shop_id IS NULL;

UPDATE customers c
SET shop_id = COALESCE(u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM users u
WHERE c.created_by = u.id AND c.shop_id IS NULL;
UPDATE customers SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1) WHERE shop_id IS NULL;

UPDATE inventory_batches ib
SET shop_id = COALESCE(p.shop_id, s.shop_id, u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM products p
LEFT JOIN suppliers s ON s.id = ib.supplier_id
LEFT JOIN users u ON u.id = ib.created_by
WHERE ib.product_id = p.id AND ib.shop_id IS NULL;
UPDATE inventory_batches SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1) WHERE shop_id IS NULL;

UPDATE shipments sh
SET shop_id = COALESCE(s.shop_id, u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM suppliers s
LEFT JOIN users u ON u.id = sh.created_by
WHERE sh.supplier_id = s.id AND sh.shop_id IS NULL;
UPDATE shipments SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1) WHERE shop_id IS NULL;

UPDATE follow_ups f
SET shop_id = COALESCE(c.shop_id, u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM customers c
LEFT JOIN users u ON u.id = f.created_by
WHERE f.customer_id = c.id AND f.shop_id IS NULL;
UPDATE follow_ups SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1) WHERE shop_id IS NULL;

UPDATE stock_movements sm
SET shop_id = COALESCE(ib.shop_id, p.shop_id, u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM products p
LEFT JOIN inventory_batches ib ON ib.id = sm.batch_id
LEFT JOIN users u ON u.id = sm.created_by
WHERE sm.product_id = p.id AND sm.shop_id IS NULL;
UPDATE stock_movements SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1) WHERE shop_id IS NULL;

UPDATE manual_debts md
SET shop_id = COALESCE(c.shop_id, u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM customers c
LEFT JOIN users u ON u.id = md.created_by
WHERE md.customer_id = c.id AND md.shop_id IS NULL;
UPDATE manual_debts SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1) WHERE shop_id IS NULL;

UPDATE manual_debt_payments mdp
SET shop_id = COALESCE(md.shop_id, c.shop_id, u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM manual_debts md
LEFT JOIN customers c ON c.id = mdp.customer_id
LEFT JOIN users u ON u.id = mdp.received_by
WHERE mdp.manual_debt_id = md.id AND mdp.shop_id IS NULL;
UPDATE manual_debt_payments SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1) WHERE shop_id IS NULL;

UPDATE settlement_history sh
SET shop_id = COALESCE(u.shop_id, (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1))
FROM users u
WHERE sh.user_id = u.id AND sh.shop_id IS NULL;
UPDATE settlement_history SET shop_id = (SELECT id FROM shops WHERE code = 'MAIN' LIMIT 1) WHERE shop_id IS NULL;

-- Allow each shop to use its own product SKU while preventing duplicate SKU inside the same shop.
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_sku_unique;
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_sku_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_shop_sku_unique ON products(shop_id, sku);

CREATE INDEX IF NOT EXISTS idx_products_shop_id ON products(shop_id);
CREATE INDEX IF NOT EXISTS idx_inventory_batches_shop_id ON inventory_batches(shop_id);
CREATE INDEX IF NOT EXISTS idx_suppliers_shop_id ON suppliers(shop_id);
CREATE INDEX IF NOT EXISTS idx_shipments_shop_id ON shipments(shop_id);
CREATE INDEX IF NOT EXISTS idx_customers_shop_id ON customers(shop_id);
CREATE INDEX IF NOT EXISTS idx_follow_ups_shop_id ON follow_ups(shop_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_shop_id ON stock_movements(shop_id);
CREATE INDEX IF NOT EXISTS idx_manual_debts_shop_id ON manual_debts(shop_id);
CREATE INDEX IF NOT EXISTS idx_manual_debt_payments_shop_id ON manual_debt_payments(shop_id);
CREATE INDEX IF NOT EXISTS idx_settlement_history_shop_id ON settlement_history(shop_id);
