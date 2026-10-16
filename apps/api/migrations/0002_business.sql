CREATE TABLE accounts (
  id bigint PRIMARY KEY CHECK (id > 0),
  username varchar(40) NOT NULL UNIQUE CHECK (username = lower(username)),
  display_name varchar(60) NOT NULL,
  password_hash text NOT NULL,
  status varchar(8) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE roles (
  id bigint PRIMARY KEY CHECK (id > 0),
  code varchar(40) NOT NULL UNIQUE,
  name varchar(40) NOT NULL,
  description varchar(200) NOT NULL DEFAULT '',
  built_in boolean NOT NULL DEFAULT false
);
CREATE TABLE account_roles (
  id bigint PRIMARY KEY CHECK (id > 0),
  account_id bigint NOT NULL,
  role_id bigint NOT NULL,
  UNIQUE (account_id, role_id)
);
CREATE INDEX account_roles_role_idx ON account_roles(role_id);
CREATE TABLE resources (
  id bigint PRIMARY KEY CHECK (id > 0),
  code varchar(100) NOT NULL UNIQUE,
  name varchar(100) NOT NULL,
  type varchar(10) NOT NULL CHECK (type IN ('group','menu','button','api')),
  parent_id bigint,
  sort_order integer NOT NULL DEFAULT 0,
  page_key varchar(40),
  path varchar(240),
  action_key varchar(100),
  method varchar(10),
  url varchar(240)
);
CREATE INDEX resources_parent_idx ON resources(parent_id);
CREATE UNIQUE INDEX resources_page_key_idx ON resources(page_key) WHERE page_key IS NOT NULL;
CREATE UNIQUE INDEX resources_path_idx ON resources(path) WHERE path IS NOT NULL;
CREATE UNIQUE INDEX resources_action_key_idx ON resources(action_key) WHERE action_key IS NOT NULL;
CREATE TABLE role_resources (
  id bigint PRIMARY KEY CHECK (id > 0),
  role_id bigint NOT NULL,
  resource_id bigint NOT NULL,
  UNIQUE (role_id, resource_id)
);
CREATE INDEX role_resources_resource_idx ON role_resources(resource_id);
CREATE TABLE sessions (
  id bigint PRIMARY KEY CHECK (id > 0),
  token_hash varchar(64) NOT NULL UNIQUE,
  account_id bigint NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_account_idx ON sessions(account_id);
CREATE INDEX sessions_expiration_idx ON sessions(expires_at);

CREATE TABLE classes (
  id bigint PRIMARY KEY CHECK (id > 0),
  owner_id bigint NOT NULL,
  name varchar(60) NOT NULL CONSTRAINT classes_name_check CHECK (length(trim(name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX classes_owner_idx ON classes(owner_id);

CREATE TABLE students (
  id bigint PRIMARY KEY CHECK (id > 0),
  class_id bigint NOT NULL,
  student_number varchar(40) NOT NULL DEFAULT '',
  name varchar(60) NOT NULL CONSTRAINT students_name_check CHECK (length(trim(name)) > 0),
  notes varchar(500) NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX students_class_idx ON students(class_id);


-- A batch shares one creation timestamp; preserve the order of imported rows.
ALTER TABLE students ADD COLUMN sort_order integer GENERATED ALWAYS AS IDENTITY;

CREATE TABLE attendance_sessions (
  id bigint PRIMARY KEY CHECK (id > 0),
  owner_id bigint NOT NULL,
  class_id bigint,
  class_name varchar(60) NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX attendance_sessions_owner_started_idx ON attendance_sessions(owner_id, started_at);
CREATE UNIQUE INDEX attendance_sessions_active_class_idx ON attendance_sessions(class_id)
  WHERE completed_at IS NULL;

CREATE TABLE attendance_entries (
  id bigint PRIMARY KEY CHECK (id > 0),
  session_id bigint NOT NULL,
  student_id bigint,
  student_number varchar(40) NOT NULL,
  name varchar(60) NOT NULL,
  sort_order integer NOT NULL,
  status varchar(7) NOT NULL DEFAULT 'pending'
    CONSTRAINT attendance_entries_status_check CHECK (status IN ('pending', 'present', 'absent')),
  absence_reason varchar(500) NOT NULL DEFAULT '',
  CONSTRAINT attendance_entries_reason_check CHECK (status = 'absent' OR absence_reason = '')
);
CREATE UNIQUE INDEX attendance_entries_session_order_idx ON attendance_entries(session_id, sort_order);
CREATE INDEX attendance_entries_student_idx ON attendance_entries(student_id);

-- Store every start key so a retry cannot create another session after completion.
-- class_id intentionally remains the originally requested ID after class deletion.
CREATE TABLE attendance_start_requests (
  id bigint PRIMARY KEY CHECK (id > 0),
  owner_id bigint NOT NULL,
  request_id uuid NOT NULL,
  class_id bigint NOT NULL,
  session_id bigint NOT NULL,
  UNIQUE (owner_id, request_id)
);
