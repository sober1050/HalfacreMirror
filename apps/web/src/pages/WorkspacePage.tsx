import { ArrowRight, CircleCheck, Compass, UserRound } from 'lucide-react';
import { Avatar, Card, Tag } from 'antd';
import { Link } from 'react-router-dom';
import { MENU_DEFINITIONS } from '@halfacre/contracts';
import { menuIcons } from '../components';
import { useSession } from '../session';

export function WorkspacePage() {
  const { user } = useSession();
  if (!user) return null;
  const entries = MENU_DEFINITIONS.filter(
    (menu) => menu.id !== 'workspace' && user.menuIds.includes(menu.id),
  );
  return (
    <div className="workspace-page">
      <div className="section-heading">
        <div>
          <h2>常用入口</h2>
          <p>日常教学，有条不紊。</p>
        </div>
        <Tag className="entry-count">{entries.length} 个可用入口</Tag>
      </div>
      {entries.length ? (
        <div className="shortcut-grid">
          {entries.map((menu, index) => (
            <Link className="shortcut-card-link" data-menu={menu.id} to={menu.path} key={menu.id}>
              <Card className="surface shortcut-card" hoverable>
                <div className="shortcut-top">
                  <span className="shortcut-icon">{menuIcons[menu.id]}</span>
                  <span className="shortcut-index">{String(index + 1).padStart(2, '0')}</span>
                </div>
                <h3>{menu.label}</h3>
                <p>{menu.description}</p>
                <span className="shortcut-link">
                  进入功能 <ArrowRight size={15} aria-hidden="true" />
                </span>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <Card className="surface empty-shortcuts">
          <Compass size={36} aria-hidden="true" />
          <div>
            <h3>你的工作空间已经准备好</h3>
            <p>当前角色尚未开通管理功能。如需使用，请联系管理员为角色配置菜单。</p>
          </div>
        </Card>
      )}
      <div className="workspace-bottom-grid">
        <Card className="surface profile-panel">
          <div className="panel-heading">
            <h2>我的账户</h2>
            <UserRound size={19} aria-hidden="true" />
          </div>
          <div className="profile-identity">
            <Avatar size={48}>{Array.from(user.displayName)[0]}</Avatar>
            <div>
              <h3>{user.displayName}</h3>
              <p>@{user.username}</p>
            </div>
            <Tag className="active-label" icon={<CircleCheck size={13} aria-hidden="true" />}>
              正常
            </Tag>
          </div>
          <div className="profile-row">
            <span>当前角色</span>
            <div>
              {user.roles.length ? (
                user.roles.map((role) => <Tag key={role.id}>{role.name}</Tag>)
              ) : (
                <span>暂未分配</span>
              )}
            </div>
          </div>
          <div className="profile-row">
            <span>可访问菜单</span>
            <strong>{new Set(['workspace', ...user.menuIds]).size} 项</strong>
          </div>
          <p className="subtle-note">需要修改密码？点击右上角的账户菜单。</p>
        </Card>
        <Card className="surface getting-started">
          <div className="panel-heading">
            <h2>从这里开始</h2>
            <Tag>一点小提示</Tag>
          </div>
          <div className="guide-item">
            <span>01</span>
            <div>
              <h3>各司其职，井然有序</h3>
              <p>账户通过角色获得菜单权限。管理员可以按学校或团队的分工配置访问范围。</p>
            </div>
          </div>
          <div className="guide-item">
            <span>02</span>
            <div>
              <h3>让工具，生长于真实需要</h3>
              <p>创建自己的班级，记录学生姓名、学号和备注，让日常教学从一份清晰的名册开始。</p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
