ALTER TABLE role_menus DROP CONSTRAINT role_menus_menu_id_check;
ALTER TABLE role_menus ADD CONSTRAINT role_menus_menu_id_check
  CHECK (menu_id IN ('workspace', 'classes', 'attendance', 'accounts', 'roles', 'authorization'));

CREATE TABLE attendance_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  class_id uuid REFERENCES classes(id) ON DELETE SET NULL,
  class_name varchar(60) NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX attendance_sessions_owner_started_idx ON attendance_sessions(owner_id, started_at);
CREATE UNIQUE INDEX attendance_sessions_active_class_idx ON attendance_sessions(class_id)
  WHERE completed_at IS NULL;

CREATE TABLE attendance_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
  student_id uuid REFERENCES students(id) ON DELETE SET NULL,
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
  owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  class_id uuid NOT NULL,
  session_id uuid NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
  PRIMARY KEY (owner_id, request_id)
);

INSERT INTO role_menus (role_id, menu_id)
SELECT id, 'attendance' FROM roles WHERE built_in AND code IN ('admin', 'teacher')
ON CONFLICT DO NOTHING;
