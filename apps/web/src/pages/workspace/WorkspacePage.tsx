import './workspace.css';
import { roleName } from '../../common/roles';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CircleCheck, Compass, UserRound } from 'lucide-react';
import { Avatar, Card, Tag } from 'antd';
import { Link } from 'react-router-dom';
import { pageResources } from '../../common/access';
import { resourceName } from '../../common/resource-name';
import { ResourceIcon } from '../../components/ResourceIcon';
import { useSession } from '../../stores/session';

export function WorkspacePage() {
  useTranslation();
  const { user } = useSession();
  if (!user) return null;
  const entries = pageResources(user.resources).filter((menu) => menu.pageKey !== 'workspace');
  return (
    <div className="workspace-page">
      <div className="section-heading">
        <div>
          <h2>{t('workspace:quickAccess')}</h2>
        </div>
        <Tag className="entry-count">
          {t('workspace:availableFeatures', { v0: entries.length })}
        </Tag>
      </div>
      {entries.length ? (
        <div className="shortcut-grid">
          {entries.map((menu, index) => (
            <Link
              className="shortcut-card-link"
              data-menu={menu.id}
              data-page={menu.pageKey}
              to={menu.path!}
              key={menu.id}
            >
              <Card className="surface shortcut-card" hoverable>
                <div className="shortcut-top">
                  <span className="shortcut-icon">
                    <ResourceIcon resource={menu} size={22} />
                  </span>
                  <span className="shortcut-index">{String(index + 1).padStart(2, '0')}</span>
                </div>
                <h3>{resourceName(menu)}</h3>
                <span className="shortcut-link">
                  {t('workspace:openFeature')}
                  <ArrowRight size={15} aria-hidden="true" />
                </span>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <Card className="surface empty-shortcuts">
          <Compass size={36} aria-hidden="true" />
          <div>
            <h3>{t('workspace:noAvailableFeatures')}</h3>
          </div>
        </Card>
      )}
      <div className="workspace-bottom-grid">
        <Card className="surface profile-panel">
          <div className="panel-heading">
            <h2>{t('workspace:myAccount')}</h2>
            <UserRound size={19} aria-hidden="true" />
          </div>
          <div className="profile-identity">
            <Avatar size={48}>{Array.from(user.displayName)[0]}</Avatar>
            <div>
              <h3>{user.displayName}</h3>
              <p>@{user.username}</p>
            </div>
            <Tag className="active-label" icon={<CircleCheck size={13} aria-hidden="true" />}>
              {t('workspace:active')}
            </Tag>
          </div>
          <div className="profile-row">
            <span>{t('workspace:currentRoles')}</span>
            <div>
              {user.roles.length ? (
                user.roles.map((role) => <Tag key={role.id}>{roleName(role)}</Tag>)
              ) : (
                <span>{t('workspace:notAssigned')}</span>
              )}
            </div>
          </div>
          <div className="profile-row">
            <span>{t('workspace:availableMenus')}</span>
            <strong>{t('workspace:items', { v0: pageResources(user.resources).length })}</strong>
          </div>
        </Card>
      </div>
    </div>
  );
}
