-- BHADEX DROPS D1 starter schema.
-- Do not store payment card details or supplier credentials in this database.
-- These tables are groundwork only; no public order API is enabled.

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,
  price_minor INTEGER,
  currency TEXT NOT NULL DEFAULT 'GHS',
  supplier_product_id TEXT,
  image_url TEXT,
  stock_status TEXT NOT NULL DEFAULT 'unverified',
  is_published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending_review',
  currency TEXT NOT NULL DEFAULT 'GHS',
  total_minor INTEGER NOT NULL,
  customer_reference TEXT,
  supplier_reference TEXT,
  tracking_reference TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_products_published ON products(is_published);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
