import { Copyright } from './Copyright';

/** Shared by the desktop navigation and the mobile drawer. */
export function SidebarFooter() {
  return (
    <footer className="sidebar-bottom" aria-label="关于与版权">
      <strong>半亩方塘 · 教师工具箱</strong>
      <p>让教学，回归热爱。</p>
      <Copyright />
    </footer>
  );
}
