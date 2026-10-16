-- Existing single-token logins deliberately expire at the dual-token cutover.
ALTER TABLE accounts ADD COLUMN credential_revision integer NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD CONSTRAINT accounts_credential_revision_check CHECK (credential_revision >= 0);
DROP TABLE sessions;

CREATE TABLE identity_projection_state (
  id bigint PRIMARY KEY,
  scope varchar(20) NOT NULL DEFAULT 'identity' UNIQUE,
  revision bigint NOT NULL DEFAULT 0,
  CONSTRAINT identity_projection_revision_check CHECK (revision >= 0)
);
CREATE TABLE identity_outbox (
  id bigint PRIMARY KEY,
  revision bigint NOT NULL UNIQUE,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  error_code varchar(60),
  CONSTRAINT identity_outbox_revision_check CHECK (revision > 0),
  CONSTRAINT identity_outbox_attempts_check CHECK (attempts >= 0)
);
CREATE INDEX identity_outbox_pending_idx ON identity_outbox(published_at, revision);
