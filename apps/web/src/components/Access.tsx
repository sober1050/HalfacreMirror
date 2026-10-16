import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Button, type ButtonProps } from 'antd';
import { flattenResources, type ActionKey } from '@halfacre/contracts';
import { useSession } from '../stores/session';
import { ResourceIcon } from './ResourceIcon';

export function Access({
  action,
  children,
  preserveIcon = false,
}: {
  action: ActionKey;
  children: ReactNode;
  preserveIcon?: boolean;
}) {
  const { user } = useSession();
  if (!user?.actionKeys.includes(action)) return null;
  const resource = flattenResources(user.resources).find(
    (node) => node.type === 'button' && node.actionKey === action && node.granted,
  );
  if (preserveIcon || !resource) return children;
  return Children.map(children, (child) =>
    isValidElement(child) && child.type === Button
      ? cloneElement(child as ReactElement<ButtonProps>, {
          icon: resource.iconKey ? <ResourceIcon resource={resource} size={16} /> : null,
        })
      : child,
  );
}
