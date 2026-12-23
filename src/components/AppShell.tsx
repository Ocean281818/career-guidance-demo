import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom'
import { useLayoutEffect, useRef } from 'react'
import { Icon, Brand } from './Icon'
import { clearSession, type ApiUser } from '../lib/api'

type NavigationItem = { to: string; label: string; icon: string; end?: boolean }

const jobLink = { to: '/app/jobs', label: '岗位探索', icon: 'jobs' }
const navigation: Record<ApiUser['role'], NavigationItem[]> = {
  alumni: [jobLink,{to:'/app/stories',label:'校友足迹',icon:'growth'}],
  student: [
    { to: '/app', label: '总览', icon: 'home', end: true },
    jobLink,
    { to: '/app/growth', label: '职业成长', icon: 'growth' },
    { to: '/app/profile', label: '个人资料', icon: 'user' },
    { to: '/app/resume', label: '我的简历', icon: 'resume' },
    { to: '/app/interview', label: '模拟面试', icon: 'interview' },
    { to: '/app/market', label: '市场洞察', icon: 'growth' },
  ],
  teacher: [
    {to:'/app/classes',label:'班级学情',icon:'growth'},
    { to: '/app/teacher', label: '人才推荐', icon: 'teacher' },
    { to: '/app/market', label: '市场洞察', icon: 'growth' },
    jobLink,
  ],
  admin: [{ to: '/app/admin', label: '管理后台', icon: 'admin' },jobLink],
}

const roleLabel = { student: '学生', alumni: '校友', teacher: '教师', admin: '管理员' }

export function AppShell({ user }: { user: ApiUser }) {
  const navigate = useNavigate()
  const jobsWorkspace = useMatch('/app/jobs')
  const avatar = Array.from(user.display_name || user.username)[0]
  const logout = () => {
    clearSession()
    navigate('/login', { replace: true })
  }

  const { pathname } = useLocation()
  const account = useRef<HTMLDetailsElement>(null)
  useLayoutEffect(() => {
    if (account.current) account.current.open = false
    window.scrollTo(0, 0)
    const title = navigation[user.role].find(item => item.to === pathname)?.label
    document.title = (title || '职业成长助手') + ' · 大海大海浪浪浪'
    return () => { document.title = '大海大海浪浪浪 · 职业成长助手' }
  }, [pathname, user.role])

  useLayoutEffect(() => {
    const close = (event: PointerEvent) => {
      if (account.current && !account.current.contains(event.target as Node)) account.current.open = false
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])

  return <div className={'app-shell pixel-theme' + (jobsWorkspace ? ' jobs-shell' : '') + (user.role === 'admin' ? ' admin-shell' : '')}>
    <header className="topbar">
      <div className="topbar-inner">
        <Link to="/app"><Brand /></Link>
        <nav className="nav-list" aria-label="工作台">
          {navigation[user.role].map(item => <NavLink key={item.to} to={item.to} end={item.end}
            className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}>
            <Icon name={item.icon} size={20} /><span>{item.label}</span><span className="compact-nav">{item.label === '个人资料' ? '资料' : item.label === '岗位探索' ? '岗位' : item.label === '人才推荐' ? '人才推荐' : item.label.slice(-2)}</span>
          </NavLink>)}
        </nav>
        <details className="account" ref={account}
          onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }}
          onKeyDown={e => { if (e.key === 'Escape') { e.currentTarget.open = false; e.currentTarget.querySelector('summary')?.focus() } }}>
          <summary aria-label="账户菜单"><span className="avatar">{avatar}</span><strong>{user.display_name}</strong><Icon name="down" size={15} /></summary>
          <div className="account-menu">
            <strong>{user.display_name}</strong><p className="muted">{roleLabel[user.role]} · {user.username}</p>
            <button onClick={logout}><Icon name="logout" />退出登录</button>
          </div>
        </details>
      </div>
    </header>
    <main className="main-content"><Outlet context={user} /></main>
  </div>
}
