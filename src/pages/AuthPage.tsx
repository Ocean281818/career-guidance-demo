import { FormEvent, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { ShinyText } from '../components/ShinyText'
import { login, register } from '../lib/api'

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const navigate = useNavigate()
  const [invite, setInvite] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (mode === 'register' && invite.trim().length < 6) {
      setError('请输入有效的邀请码')
      return
    }
    if (username.trim().length < 3 || password.length < 8) {
      setError('账号至少 3 个字符，密码至少 8 位')
      return
    }
    if (mode === 'register' && !displayName.trim()) {
      setError('请输入姓名')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      const user = mode === 'login'
        ? await login(username.trim(), password)
        : await register(username.trim(), password, displayName.trim(), invite.trim())
      navigate(user.role === 'teacher' ? '/app/teacher' : user.role === 'admin' ? '/app/admin' : '/app', { replace: true })
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '操作失败，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-hero">
        <div className="brand auth-brand"><div className="brand-mark"><Icon name="spark" size={18} /></div><strong>大海大海浪浪浪</strong></div>
        <div className="auth-copy">
          <span className="eyebrow">CAREER COMPANION</span>
          <h1>让下一步<br /><em><ShinyText>更清晰。</ShinyText></em></h1>
          <p>从岗位探索、能力差距到面试练习，把职业成长拆成每一步都能完成的行动。</p>
        </div>
        <div className="auth-glow" />
        <span className="auth-footnote">为人工智能专业学生设计</span>
      </section>
      <section className="auth-form-wrap">
        <div className="auth-form">
          <span className="eyebrow">{mode === 'login' ? 'WELCOME BACK' : 'JOIN YOUR JOURNEY'}</span>
          <h2>{mode === 'login' ? '欢迎回来' : '创建你的账号'}</h2>
          <p className="muted">{mode === 'login' ? '登录后继续你的职业练习。' : '使用邀请码开启你的职业成长空间。'}</p>
          <form onSubmit={submit}>
            {mode === 'register' && (
              <label>邀请码<input value={invite} onChange={e => setInvite(e.target.value)} maxLength={64} autoComplete="off" required placeholder="请输入一次性邀请码" /></label>
            )}
            {mode === 'register' && (
              <label>姓名<input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={80} autoComplete="name" required placeholder="请输入真实姓名" /></label>
            )}
            <label>账号<input value={username} onChange={e => setUsername(e.target.value)} maxLength={64} autoComplete="username" required placeholder="请输入账号" /></label>
            <label>密码<input value={password} onChange={e => setPassword(e.target.value)} type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} maxLength={128} required placeholder="至少 8 位字符" /></label>
            {mode === 'register' && (
              <div className="role-picker">
                <span>身份由邀请码决定</span>
                <span className="muted">学生或教师</span>
              </div>
            )}
            {error && <div className="form-error" role="alert">{error}</div>}
            <button className="primary-button full" type="submit" disabled={submitting}>{submitting ? '处理中…' : mode === 'login' ? '登录大海大海浪浪浪' : '创建账号'} {!submitting && <Icon name="arrow" />}</button>
          </form>
          <p className="auth-switch">{mode === 'login' ? '还没有账号？' : '已经有账号？'} <button onClick={() => navigate(mode === 'login' ? '/register' : '/login')}>{mode === 'login' ? '使用邀请码注册' : '返回登录'}</button></p>
        </div>
      </section>
    </main>
  )
}
