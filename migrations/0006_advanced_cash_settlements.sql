DO $$ BEGIN
  CREATE TYPE settlement_type AS ENUM ('daily', 'weekly', 'monthly');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE settlement_status AS ENUM ('draft', 'submitted', 'approved', 'rejected', 'adjusted');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS cash_settlements (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer REFERENCES users(id),
  settlement_type settlement_type NOT NULL DEFAULT 'daily',
  status settlement_status NOT NULL DEFAULT 'submitted',
  period_from timestamp NOT NULL,
  period_to timestamp NOT NULL,
  opening_float numeric(12,2) NOT NULL DEFAULT 0,
  cash_sales numeric(12,2) NOT NULL DEFAULT 0,
  cash_payments_received numeric(12,2) NOT NULL DEFAULT 0,
  cash_expenses numeric(12,2) NOT NULL DEFAULT 0,
  supplier_cash_payments numeric(12,2) NOT NULL DEFAULT 0,
  expected_cash numeric(12,2) NOT NULL DEFAULT 0,
  actual_cash_counted numeric(12,2) NOT NULL DEFAULT 0,
  cash_handed_over numeric(12,2) NOT NULL DEFAULT 0,
  variance numeric(12,2) NOT NULL DEFAULT 0,
  total_non_cash_collections numeric(12,2) NOT NULL DEFAULT 0,
  total_outstanding numeric(12,2) NOT NULL DEFAULT 0,
  payment_breakdown_json text,
  denomination_breakdown_json text,
  notes text,
  variance_reason text,
  submitted_by integer REFERENCES users(id),
  submitted_at timestamp DEFAULT now(),
  approved_by integer REFERENCES users(id),
  approved_at timestamp,
  approval_notes text,
  reference_number text NOT NULL UNIQUE,
  locked_period boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
