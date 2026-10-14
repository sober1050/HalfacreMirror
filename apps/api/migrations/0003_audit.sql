CREATE TABLE audit_events (
  id bigint PRIMARY KEY CHECK (id > 0),
  actor_id bigint NOT NULL,
  actor_name varchar(60) NOT NULL,
  action varchar(80) NOT NULL,
  target_type varchar(30) NOT NULL,
  target_id bigint NOT NULL,
  occurred_at timestamptz NOT NULL,
  trace_id varchar(100) NOT NULL,
  changes jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_events_time_idx ON audit_events (occurred_at DESC, id DESC);
CREATE INDEX audit_events_actor_idx ON audit_events (actor_id, occurred_at DESC);
CREATE INDEX audit_events_target_idx ON audit_events (target_id, occurred_at DESC);
