import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AppShell } from './components/AppShell'
import { AuthPage } from './pages/AuthPage'
import { DashboardPage } from './pages/DashboardPage'
import { JobsPage } from './pages/JobsPage'
import { ResumePage } from './pages/ResumePage'
import { InterviewPage } from './pages/InterviewPage'
import { TeacherPage } from './pages/TeacherPage'
import { AdminPage } from './pages/AdminPage'
import type { SessionUser } from './types'
import { getToken } from './lib/api'
import './styles/app.css'

function ProtectedApp() {
  if (!getToken()) {
    return <Navigate to="/login" replace />
  }
  const [user] = useState<SessionUser>(() => {
    const stored = window.localStorage.getItem('career-demo-user')
    return stored ? JSON.parse(stored) : { name: '林清', role: 'student' }
  })
  return <AppShell user={user} />
}

function App() {
  return <BrowserRouter>
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route path="/app" element={<ProtectedApp />}>
        <Route index element={<DashboardPage />} />
        <Route path="jobs" element={<JobsPage />} />
        <Route path="resume" element={<ResumePage />} />
        <Route path="interview" element={<InterviewPage />} />
        <Route path="teacher" element={<TeacherPage />} />
        <Route path="admin" element={<AdminPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
  </BrowserRouter>
}

export default App

createRoot(document.getElementById('root')!).render(<App />)
