import { ArrowRight, CircleCheck, Compass, ShieldCheck, UserRound } from 'lucide-react';
import { Avatar, Card, Chip } from '@heroui/react';
import { Link } from 'react-router-dom';
import { MENU_DEFINITIONS } from '@halfacre/contracts';
import { menuIcons, PageHeading } from '../components';
import { useSession } from '../session';

export function WorkspacePage() {
  const { user } = useSession();
  if (!user) return null;
  const entries = MENU_DEFINITIONS.filter(
    (menu) => menu.id !== 'workspace' && user.menuIds.includes(menu.id),
  );
  const date = new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(new Date());
  return (
    <div className="page workspace-page">
      <PageHeading
        eyebrow="MY WORKSPACE"
        title="我的工作台"
        description="把事务安放妥当，把时间留给教学。"
        action={<span className="date-label">{date}</span>}
      />
      <section className="welcome-banner">
        <div className="welcome-copy">
          <span className="soft-label">
            <span className="live-dot" />
            一方明净，自在耕耘
          </span>
          <h2>
            你好，{user.displayName}
            <span className="welcome-wave"> ☀</span>
          </h2>
          <p>
            欢迎来到半亩方塘。
            <br />
            从一个清晰有序的工作空间，开始今天的日常。
          </p>
          <div className="welcome-role">
            <ShieldCheck size={17} aria-hidden="true" />
            <span>
              {user.roles.length ? user.roles.map((role) => role.name).join(' · ') : '暂未分配角色'}
            </span>
          </div>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <div className="art-sun" />
          <div className="art-back-card">
            <div />
            <div />
            <div />
          </div>
          <div className="art-front-card">
            <span>半亩方塘</span>
            <div className="art-book">
              <div />
              <div />
            </div>
            <i />
          </div>
          <div className="art-ring ring-a" />
          <div className="art-ring ring-b" />
          <div className="art-flower">✳</div>
        </div>
      </section>
      <div className="section-heading">
        <div>
          <h2>
            常用入口 <span>YOUR SHORTCUTS</span>
          </h2>
          <p>根据你的角色，已开放以下功能。</p>
        </div>
        <span className="entry-count">{entries.length} 个可用入口</span>
      </div>
      {entries.length ? (
        <div className="shortcut-grid">
          {entries.map((menu, index) => (
            <Link className={`shortcut-card shortcut-${index}`} to={menu.path} key={menu.id}>
              <div className="shortcut-top">
                <span className="shortcut-icon">{menuIcons[menu.id]}</span>
                <ArrowRight size={18} aria-hidden="true" />
              </div>
              <h3>{menu.label}</h3>
              <p>{menu.description}</p>
              <span className="shortcut-link">
                进入功能 <ArrowRight size={15} aria-hidden="true" />
              </span>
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
            <Avatar size="lg" color="success" variant="soft">
              <Avatar.Fallback>{Array.from(user.displayName)[0]}</Avatar.Fallback>
            </Avatar>
            <div>
              <h3>{user.displayName}</h3>
              <p>@{user.username}</p>
            </div>
            <Chip className="active-label" size="sm" color="success" variant="soft">
              <CircleCheck size={13} aria-hidden="true" />
              <Chip.Label>正常</Chip.Label>
            </Chip>
          </div>
          <div className="profile-row">
            <span>当前角色</span>
            <div>
              {user.roles.length ? (
                user.roles.map((role) => (
                  <Chip size="sm" variant="soft" key={role.id}>
                    {role.name}
                  </Chip>
                ))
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
            <span className="soft-label small">一点小提示</span>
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
              <p>当前已提供账户、角色与菜单授权。更多教学工具，将从实际教学场景中逐步建立。</p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
