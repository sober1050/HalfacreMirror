ALTER TABLE role_menus DROP CONSTRAINT role_menus_menu_id_check;
ALTER TABLE role_menus ADD CONSTRAINT role_menus_menu_id_check
  CHECK (menu_id IN ('workspace', 'classes', 'attendance', 'random-roll-call', 'accounts', 'roles', 'authorization'));

-- Random results stay in the browser; this migration only enables the new menu.
INSERT INTO role_menus (role_id, menu_id)
SELECT id, 'random-roll-call' FROM roles WHERE built_in AND code IN ('admin', 'teacher')
ON CONFLICT DO NOTHING;
