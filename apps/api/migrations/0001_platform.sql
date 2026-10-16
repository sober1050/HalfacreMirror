-- HalfacreMirror RBAC resource baseline v2; requires a new empty database.
CREATE TABLE identifier_nodes (
  id bigint PRIMARY KEY CHECK (id > 0),
  node_id integer NOT NULL UNIQUE CHECK (node_id BETWEEN 0 AND 1023),
  reserved_through bigint CHECK (reserved_through >= 0)
);
CREATE TABLE schema_migrations (
  id bigint PRIMARY KEY CHECK (id > 0),
  name text NOT NULL UNIQUE,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);
