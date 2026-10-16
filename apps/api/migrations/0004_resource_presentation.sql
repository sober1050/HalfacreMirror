ALTER TABLE resources ADD COLUMN icon_key varchar(40);
ALTER TABLE resources ADD CONSTRAINT resources_api_icon_check CHECK (type <> 'api' OR icon_key IS NULL);

UPDATE resources SET icon_key = CASE code
  WHEN 'group.workspace' THEN 'layout-grid'
  WHEN 'group.administration' THEN 'settings'
  ELSE 'folder'
END WHERE type = 'group';
UPDATE resources SET icon_key = 'folder' WHERE type = 'menu' AND page_key IS NULL;
UPDATE resources AS resource SET icon_key = mapping.icon
FROM (VALUES
  ('workspace', 'layout-grid'),
  ('classes', 'graduation-cap'),
  ('attendance', 'clipboard-check'),
  ('random-roll-call', 'shuffle'),
  ('accounts', 'users'),
  ('roles', 'shield-check'),
  ('resources', 'folder'),
  ('audit', 'file-text')
) AS mapping(key, icon)
WHERE resource.type = 'menu' AND resource.page_key = mapping.key;
UPDATE resources AS resource SET icon_key = mapping.icon
FROM (VALUES
  ('classes.create', 'plus'),
  ('classes.update', 'pencil'),
  ('classes.delete', 'trash-2'),
  ('students.create', 'plus'),
  ('students.update', 'pencil'),
  ('students.delete', 'trash-2'),
  ('students.import', 'upload'),
  ('students.export', 'download'),
  ('attendance.start', 'play'),
  ('attendance.update', 'pencil'),
  ('attendance.complete', 'check'),
  ('random-roll-call.draw', 'shuffle'),
  ('random-roll-call.reset', 'rotate-ccw'),
  ('accounts.create', 'plus'),
  ('accounts.update', 'pencil'),
  ('accounts.roles', 'shield-check'),
  ('accounts.status', 'power'),
  ('accounts.reset-password', 'key-round'),
  ('roles.create', 'plus'),
  ('roles.update', 'pencil'),
  ('roles.delete', 'trash-2'),
  ('roles.grant', 'shield-check'),
  ('resources.create', 'plus'),
  ('resources.update', 'pencil'),
  ('resources.delete', 'trash-2')
) AS mapping(key, icon)
WHERE resource.type = 'button' AND resource.action_key = mapping.key;

-- Replace generated protocol labels only; user-provided names and role associations are retained.
UPDATE resources AS resource SET name = mapping.name
FROM (VALUES
  ('GET', '/api/accounts', 'resources:apiNames.accountsList'),
  ('GET', '/api/accounts/page', 'resources:apiNames.accountsPage'),
  ('POST', '/api/accounts', 'resources:apiNames.accountCreate'),
  ('PATCH', '/api/accounts/:id', 'resources:apiNames.accountUpdate'),
  ('PUT', '/api/accounts/:id/roles', 'resources:apiNames.accountRoles'),
  ('PUT', '/api/accounts/:id/status', 'resources:apiNames.accountStatus'),
  ('POST', '/api/accounts/:id/reset-password', 'resources:apiNames.accountPassword'),
  ('GET', '/api/roles', 'resources:apiNames.rolesList'),
  ('GET', '/api/roles/page', 'resources:apiNames.rolesPage'),
  ('POST', '/api/roles', 'resources:apiNames.roleCreate'),
  ('PATCH', '/api/roles/:id', 'resources:apiNames.roleUpdate'),
  ('DELETE', '/api/roles/:id', 'resources:apiNames.roleDelete'),
  ('PUT', '/api/roles/:id/resources', 'resources:apiNames.roleResources'),
  ('GET', '/api/resources', 'resources:apiNames.resourcesTree'),
  ('GET', '/api/resource-bindings', 'resources:apiNames.resourceBindings'),
  ('POST', '/api/resources', 'resources:apiNames.resourceCreate'),
  ('PATCH', '/api/resources/:id', 'resources:apiNames.resourceUpdate'),
  ('DELETE', '/api/resources/:id', 'resources:apiNames.resourceDelete'),
  ('GET', '/api/classes', 'resources:apiNames.classesList'),
  ('GET', '/api/classes/:id', 'resources:apiNames.classDetail'),
  ('POST', '/api/classes', 'resources:apiNames.classCreate'),
  ('PATCH', '/api/classes/:id', 'resources:apiNames.classUpdate'),
  ('DELETE', '/api/classes/:id', 'resources:apiNames.classDelete'),
  ('GET', '/api/classes/:id/students', 'resources:apiNames.studentsRoster'),
  ('GET', '/api/classes/:id/students/page', 'resources:apiNames.studentsPage'),
  ('GET', '/api/classes/:id/students/:studentId', 'resources:apiNames.studentDetail'),
  ('POST', '/api/classes/:id/students', 'resources:apiNames.studentCreate'),
  ('POST', '/api/classes/:id/students/import', 'resources:apiNames.studentsImport'),
  ('PATCH', '/api/classes/:id/students/:studentId', 'resources:apiNames.studentUpdate'),
  ('DELETE', '/api/classes/:id/students/:studentId', 'resources:apiNames.studentDelete'),
  ('GET', '/api/attendance/classes', 'resources:apiNames.attendanceClasses'),
  ('GET', '/api/attendance', 'resources:apiNames.attendanceList'),
  ('GET', '/api/attendance/page', 'resources:apiNames.attendancePage'),
  ('GET', '/api/attendance/:id', 'resources:apiNames.attendanceDetail'),
  ('GET', '/api/attendance/:id/entries/page', 'resources:apiNames.attendanceEntries'),
  ('POST', '/api/attendance', 'resources:apiNames.attendanceStart'),
  ('PATCH', '/api/attendance/:id/entries/:entryId', 'resources:apiNames.attendanceUpdate'),
  ('POST', '/api/attendance/:id/complete', 'resources:apiNames.attendanceComplete'),
  ('GET', '/api/random-roll-call/classes', 'resources:apiNames.randomClasses'),
  ('GET', '/api/random-roll-call/classes/:classId/students', 'resources:apiNames.randomRoster'),
  ('GET', '/api/audit/events', 'resources:apiNames.auditEvents')
) AS mapping(method, url, name)
WHERE resource.type = 'api'
  AND resource.method = mapping.method AND resource.url = mapping.url
  AND resource.name = resource.method || ' ' || resource.url;
