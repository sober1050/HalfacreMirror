ALTER TABLE role_menus DROP CONSTRAINT role_menus_menu_id_check;
ALTER TABLE role_menus ADD CONSTRAINT role_menus_menu_id_check
  CHECK (menu_id IN ('workspace', 'classes', 'accounts', 'roles', 'authorization'));

CREATE TABLE classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name varchar(60) NOT NULL CONSTRAINT classes_name_check CHECK (length(trim(name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX classes_owner_idx ON classes(owner_id);

CREATE TABLE students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_number varchar(40) NOT NULL DEFAULT '',
  name varchar(60) NOT NULL CONSTRAINT students_name_check CHECK (length(trim(name)) > 0),
  notes varchar(500) NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX students_class_idx ON students(class_id);

-- Existing built-in roles receive the new entry on upgrade.
INSERT INTO role_menus (role_id, menu_id)
SELECT id, 'classes' FROM roles WHERE built_in AND code IN ('admin', 'teacher')
ON CONFLICT DO NOTHING;
