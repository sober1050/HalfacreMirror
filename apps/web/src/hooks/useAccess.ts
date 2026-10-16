import type { ActionKey, PageKey } from '@halfacre/contracts';
import { pageResources } from '../common/access';
import { useSession } from '../stores/session';

export function useAccess() {
  const { user } = useSession();
  const pages = pageResources(user?.resources ?? []);
  return {
    can: (key: ActionKey) => Boolean(user?.actionKeys.includes(key)),
    path: (key: PageKey) => pages.find((page) => page.pageKey === key)?.path ?? null,
    pages,
  };
}
