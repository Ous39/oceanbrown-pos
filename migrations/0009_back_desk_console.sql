CREATE TABLE IF NOT EXISTS back_desk_corrections (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  module text NOT NULL,
  table_name text NOT NULL,
  record_id integer,
  action_type text NOT NULL,
  complaint text,
  before_data text,
  after_data text,
  requested_by integer REFERENCES users(id),
  resolved_by integer REFERENCES users(id),
  created_at timestamp NOT NULL DEFAULT now()
);
