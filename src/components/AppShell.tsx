import { Link, NavLink, Outlet, useMatch, useNavigate } from 'react-router-dom'
import { Icon } from './Icon'
import { clearSession, type ApiUser } from '../lib/api'

type NavigationItem = { to: string; label: string; icon: string; end?: boolean }

const jobLink = { to: '/app/jobs', label: '岗位探索', icon: 'jobs' }
const navigation: Record<ApiUser['role'], NavigationItem[]> = {
  student: [
    { to: '/app', label: '总览', icon: 'home', end: true },
    jobLink,
    { to: '/app/profile', label: '个人资料', icon: 'user' },
    { to: '/app/resume', label: '我的简历', icon: 'resume' },
    { to: '/app/interview', label: '模拟面试', icon: 'interview' },
  ],
  teacher: [
    { to: '/app/teacher', label: '人才推荐', icon: 'teacher' },
    jobLink,
  ],
  admin: [{ to: '/app/admin', label: '管理后台', icon: 'admin' }],
}

const roleLabel = { student: '学生', teacher: '教师', admin: '管理员' }

export function AppShell({ user }: { user: ApiUser }) {
  const navigate = useNavigate()
  const jobsWorkspace = useMatch('/app/jobs')
  const avatar = Array.from(user.display_name || user.username)[0]
  const logout = () => {
    clearSession()
    navigate('/login', { replace: true })
  }

  const brand = <Link className="brand" to="/app">
    <div className="brand-mark"><Icon name="spark" size={17} /></div><strong>大海大海浪浪浪</strong>
  </Link>

  const menu = (className: string) => <nav className={className} aria-label="工作台">
    {navigation[user.role].map(item => <NavLink key={item.to} to={item.to} end={item.end}
      className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}>
      <Icon name={item.icon} /><span>{item.label}</span>
    </NavLink>)}
  </nav>

  return <div className={jobsWorkspace ? 'app-shell jobs-shell' : 'app-shell'}>
    <aside className="sidebar">
      {brand}
      <div className="profile-mini">
        <div className="avatar" aria-hidden="true">{avatar}</div>
        <div><strong>{user.display_name}</strong><span>{roleLabel[user.role]}</span></div>
      </div>
      {menu('nav-list')}
      <div className="sidebar-bottom">
        <button className="nav-item subtle" onClick={logout}><Icon name="logout" /><span>退出登录</span></button>
      </div>
    </aside>
    <main className="main-content">
      <header className="mobile-header">
        {brand}
        <button className="secondary-button mobile-logout" onClick={logout}><Icon name="logout" />退出</button>
      </header>
      {menu('mobile-nav')}
      <Outlet context={user} />
    </main>
  </div>
}
