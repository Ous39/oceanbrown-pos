CREATE TABLE IF NOT EXISTS product_sales_methods (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  method_name TEXT NOT NULL,
  factor NUMERIC(10,2) NOT NULL DEFAULT 1,
  retail_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  wholesale_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP NOT NULL DEFAULT now()
);

ALTER TABLE sale_items
ADD COLUMN IF NOT EXISTS sale_quantity NUMERIC(10,2) NOT NULL DEFAULT 1;

ALTER TABLE sale_items
ADD COLUMN IF NOT EXISTS sales_method_id INTEGER REFERENCES product_sales_methods(id);

ALTER TABLE sale_items
ADD COLUMN IF NOT EXISTS sales_method_name TEXT NOT NULL DEFAULT 'unit';

ALTER TABLE sale_items
ADD COLUMN IF NOT EXISTS sales_method_factor NUMERIC(10,2) NOT NULL DEFAULT 1;