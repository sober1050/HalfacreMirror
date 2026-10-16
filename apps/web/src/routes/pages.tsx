import type { ComponentType } from 'react';
import type { PageKey } from '@halfacre/contracts';
import { AuditPage } from '../pages/audit/AuditPage';
import { AccountsPage } from '../pages/accounts/AccountsPage';
import { AttendancePage } from '../pages/attendance/AttendancePage';
import { RandomRollCallPage } from '../pages/random-roll-call/RandomRollCallPage';
import { ClassesPage } from '../pages/classes/ClassesPage';
import { ResourcesPage } from '../pages/resources/ResourcesPage';
import { RolesPage } from '../pages/roles/RolesPage';
import { WorkspacePage } from '../pages/workspace/WorkspacePage';

export const pageRegistry: Record<PageKey, ComponentType> = {
  workspace: WorkspacePage,
  classes: ClassesPage,
  attendance: AttendancePage,
  'random-roll-call': RandomRollCallPage,
  accounts: AccountsPage,
  roles: RolesPage,
  resources: ResourcesPage,
  audit: AuditPage,
};
