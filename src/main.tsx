import { JobSourcesPage } from './components/JobSourcesPage'
import { MarketInsights } from './components/MarketInsights'
import { Stories } from './components/Learning'
import { Classroom } from './components/Classroom'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useOutletContext } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AppShell } from './components/AppShell'
import { PageState } from './components/PageState'
import { AuthPage } from './pages/AuthPage'
import { DashboardPage } from './pages/DashboardPage'
import { GrowthPage } from './pages/GrowthPage'
import { JobsPage } from './pages/JobsPage'
import { ResumePage } from './pages/ResumePage'
import { InterviewPage } from './pages/InterviewPage'
import { TeacherPage } from './pages/TeacherPage'
import { AdminPage } from './pages/AdminPage'
import { ProfilePage } from './pages/ProfilePage'
import { apiFetch, clearSession, getToken, type ApiUser } from './lib/api'
import { errorMessage } from './lib/student'
import { installPixelParticles } from './lib/pixelParticles'
import './styles/app.css'
import './styles/pixel.css'
import './styles/hover.css'
import './styles/interview.css'

installPixelParticles()

function ProtectedApp() {
  const [user, setUser] = useState<ApiUser>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const token = getToken()
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    apiFetch<ApiUser>('/auth/me', { signal: controller.signal }).then(setUser).catch((problem: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(problem))
    })
    return () => controller.abort()
  }, [token, attempt])

  if (!token) return <Navigate to="/login" replace />
  if (!user) return <main className="pixel-theme session-page">
    <PageState title={error ? '暂时无法进入工作台' : '正在检查登录状态'} description={error || undefined} loading={!error}
      action={error && <div className="header-actions">
        <button className="secondary-button" onClick={() => { setError(''); setAttempt(attempt + 1) }}>重试</button>
        <button className="primary-button" onClick={() => { clearSession(); window.location.assign('/login') }}>重新登录</button>
      </div>} />
  </main>
  return <AppShell user={user} />
}

function Home() {
  const user = useOutletContext<ApiUser>()
  if (user.role === 'alumni') return <Navigate to="jobs" replace />
  if (user.role === 'admin') return <Navigate to="admin" replace />
  if (user.role === 'teacher') return <Navigate to="teacher" replace />
  return <DashboardPage user={user} />
}

function RoleRoutes({ roles }: { roles: ApiUser['role'][] }) {
  const user = useOutletContext<ApiUser>()
  return roles.includes(user.role) ? <Outlet context={user} /> : <Navigate to="/app" replace />
}

function App() {
  return <BrowserRouter>
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" key="login" />} />
      <Route path="/register" element={<AuthPage mode="register" key="register" />} />
      <Route path="/app" element={<ProtectedApp />}>
        <Route index element={<Home />} />
        <Route element={<RoleRoutes roles={['student', 'teacher', 'alumni','admin']} />}>
          <Route path="jobs" element={<JobsPage />} />
          <Route path="jobs/sources" element={<JobSourcesPage />} />
          <Route path="market" element={<MarketInsights />} />
        </Route>
        <Route element={<RoleRoutes roles={['alumni']} />}><Route path="stories" element={<Stories editor/>}/></Route>
        <Route element={<RoleRoutes roles={['student']} />}>
          <Route path="growth" element={<GrowthPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="resume" element={<ResumePage />} />
          <Route path="interview" element={<InterviewPage />} />
        </Route>
        <Route element={<RoleRoutes roles={['teacher']} />}>
          <Route path="classes" element={<Classroom teacher/>}/>
          <Route path="teacher" element={<TeacherPage />} />
        </Route>
        <Route element={<RoleRoutes roles={['admin']} />}>
          <Route path="admin" element={<AdminPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
  </BrowserRouter>
}

createRoot(document.getElementById('root')!).render(<App />)
