import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Icon } from './Icon'
import { profile } from '../data/mock'
import type { SessionUser } from '../types'
import { clearSession } from '../lib/api'

const studentNav: { to: string; label: string; icon: string; end?: boolean }[] = [
  { to: '/app', label: '今日概览', icon: 'home', end: true },
  { to: '/app/jobs', label: '岗位探索', icon: 'jobs' },
  { to: '/app/resume', label: '我的简历', icon: 'resume' },
  { to: '/app/interview', label: '模拟面试', icon: 'interview' },
]

const teacherNav: { to: string; label: string; icon: string; end?: boolean }[] = [
  { to: '/app/teacher', label: '人才推荐', icon: 'teacher' },
  { to: '/app/admin', label: '管理员后台', icon: 'admin' },
]

export function AppShell({ user }: { user: SessionUser }) {
  const navigate = useNavigate()
  const nav = user.role === 'student' ? studentNav : [...studentNav, ...teacherNav]

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand" onClick={() => navigate('/app')}>
          <div className="brand-mark"><Icon name="spark" size={17} /></div>
          <div>
            <strong>职迹 AI</strong>
            <span>Career companion</span>
          </div>
        </div>
        <div className="profile-mini">
          <div className="avatar">{profile.name.slice(0, 1)}</div>
          <div>
            <strong>{user.name}</strong>
            <span>{user.role === 'admin' ? '管理员' : user.role === 'teacher' ? '教师' : profile.major}</span>
          </div>
        </div>
        <nav className="nav-list">
          <span className="nav-label">工作台</span>
          {nav.map(item => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => 'nav-item ' + (isActive ? 'active' : '')}>
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="nav-item subtle" onClick={() => { clearSession(); navigate('/login') }}><Icon name="logout" /><span>退出登录</span></button>
          <span className="sidebar-note">AI helps you move forward.</span>
        </div>
      </aside>
      <main className="main-content">
        <header className="mobile-header">
          <div className="brand"><div className="brand-mark"><Icon name="spark" size={17} /></div><strong>职迹 AI</strong></div>
          <button className="mobile-avatar">{profile.name.slice(0, 1)}</button>
        </header>
        <Outlet />
      </main>
    </div>
  )
}
