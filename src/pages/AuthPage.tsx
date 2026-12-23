import { FormEvent, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon, Brand } from '../components/Icon'
import { ShinyText } from '../components/ShinyText'
import { login, register } from '../lib/api'

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const navigate = useNavigate()
  const [reveal, setReveal] = useState(false)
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
    <main className="pixel-theme auth-page">
      <section className="auth-hero">
        <Brand />
        <div className="auth-copy">
          <h1>看见方向，<br /><ShinyText>从这里启航。</ShinyText></h1>
          <p>探索岗位，打磨简历，练习每一次面试。</p>
        </div>
      </section>
      <section className="auth-form-wrap">
        <div className="auth-form">
          <h2>{mode === 'login' ? '欢迎回来' : '创建账号'}</h2>
          <p className="muted">{mode === 'login' ? '登录你的职业成长空间' : '使用学生、教师或校友邀请码注册'}</p>
          <form onSubmit={submit}>
            {mode === 'register' && (
              <label>邀请码<input value={invite} onChange={e => setInvite(e.target.value)} maxLength={64} autoComplete="off" required placeholder="请输入一次性邀请码" /></label>
            )}
            {mode === 'register' && (
              <label>姓名<input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={80} autoComplete="name" required placeholder="请输入真实姓名" /></label>
            )}
            <label>账号<input value={username} onChange={e => setUsername(e.target.value)} maxLength={64} autoComplete="username" required placeholder={mode === 'login' ? '请输入账号' : '至少 3 位，例如 ocean01'} />
              {mode === 'register' && <small>可用字母、数字和 @._+-</small>}
            </label>
            <div className="password-field"><label>密码<input value={password} onChange={e => setPassword(e.target.value)} type={reveal ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} maxLength={128} required placeholder={mode === 'login' ? '请输入密码' : '至少 8 位字符'} /></label>
              <button className="icon-button" aria-label={reveal ? '隐藏密码' : '显示密码'} type="button" onClick={() => setReveal(!reveal)}><Icon name={reveal ? 'hide' : 'eye'} size={20} /></button>
            </div>
            {error && <div className="form-error" role="alert">{error}</div>}
            <button className="primary-button full" type="submit" disabled={submitting}>{submitting ? '处理中…' : mode === 'login' ? '登录' : '创建账号'} {!submitting && <Icon name="arrow" />}</button>
          </form>
          <p className="auth-switch">{mode === 'login' ? '还没有账号？' : '已经有账号？'} <button onClick={() => navigate(mode === 'login' ? '/register' : '/login')}>{mode === 'login' ? '使用邀请码注册' : '返回登录'}</button></p>
        </div>
      </section>
    </main>
  )
}
