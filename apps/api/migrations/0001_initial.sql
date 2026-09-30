CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username varchar(40) NOT NULL UNIQUE CHECK (username = lower(username)),
  display_name varchar(60) NOT NULL,
  password_hash text NOT NULL,
  status varchar(8) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE,
  name varchar(40) NOT NULL,
  description varchar(200) NOT NULL DEFAULT '',
  built_in boolean NOT NULL DEFAULT false
);
CREATE TABLE account_roles (
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  PRIMARY KEY (account_id, role_id)
);
CREATE INDEX account_roles_role_idx ON account_roles(role_id);
CREATE TABLE role_menus (
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  menu_id varchar(40) NOT NULL CHECK (menu_id IN ('workspace', 'accounts', 'roles', 'authorization')),
  PRIMARY KEY (role_id, menu_id)
);
CREATE TABLE sessions (
  token_hash varchar(64) PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_account_idx ON sessions(account_id);
CREATE INDEX sessions_expiration_idx ON sessions(expires_at);
