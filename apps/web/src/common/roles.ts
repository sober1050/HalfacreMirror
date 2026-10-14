import type { RoleSummary } from '@halfacre/contracts';
import { t } from '../locales';
export function roleName(role: RoleSummary): string {
  return role.builtIn && (role.code === 'admin' || role.code === 'teacher')
    ? t(`common:roles.${role.code}`)
    : role.name;
}
export function roleDescription(role: RoleSummary & { description: string }): string {
  return role.builtIn && (role.code === 'admin' || role.code === 'teacher')
    ? t(`common:roleDescriptions.${role.code}`)
    : role.description;
}
