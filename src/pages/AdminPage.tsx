import { Link } from 'react-router-dom'
import { Usage } from '../components/Classroom'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import { disableInvite, generateInvites, getAdminSettings, getAdminUsers, getAdminLogs, getInvites, type ActivityLog, type AdminUser, type AISettings, type Invite, updateAdminSettings } from '../lib/api'

const roleLabel = { student: '学生', alumni: '校友', teacher: '教师', admin: '管理员' }
const statusLabel = { unused: '未使用', used: '已使用', disabled: '已停用', expired: '已过期' }
const actions: Record<string, string> = {
  edit_job:'修改岗位',verify_job:'核验岗位',archive_job:'更新上下架',guidance:'教师指导',assessment:'能力测评',join_class:'加入班级',class_learning_skills:'更新班级想学技能',set_goal:'选择岗位目标',plan_stage:'制定阶段计划',stage_proof:'提交实践',story:'分享校友经历',
  growth_progress:'更新成长路线', nominate:'邀请投递', interview_dialogue:'面试补充与澄清', register: '注册', login: '登录', create_job: '录入岗位', analyze_job: '分析岗位',
  update_profile: '更新资料', match_job: '匹配岗位', generate_resume: '生成简历',
  update_resume: '编辑简历', share_resume: '授权简历', revoke_resume: '撤销授权',
  download_resume: '下载简历', download_resume_batch: '批量下载简历', start_interview: '开始面试',
  answer_question: '完成题目', finish_interview: '生成报告', generate_invites: '生成邀请码',
  disable_invite: '停用邀请码', update_ai_settings: '更新模型配置',
}

function timeLabel(value?: string | null) {
  if (!value) return '—'
  const date = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z')
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

export function AdminPage() {
  const [tab, setTab] = useState<'invites' | 'users' | 'logs' | 'ai'>('invites')
  const [codes, setCodes] = useState<Invite[]>([])
  const [users, setUsers] = useState<AdminUser[]>([])
  const [logs, setLogs] = useState<ActivityLog[]>([])
  const [settings, setSettings] = useState<AISettings>()
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [generated, setGenerated] = useState<string[]>([])
  const [generatedRole, setGeneratedRole] = useState<'student' | 'teacher' | 'alumni'>('student')
  const [generatedAt, setGeneratedAt] = useState('')
  const [error, setError] = useState('')
  const [role, setRole] = useState<'student' | 'teacher' | 'alumni'>('student')
  const [count, setCount] = useState('20')
  const [filter, setFilter] = useState('')
  const [expiry, setExpiry] = useState('')

  const reload = useCallback(async () => {
    try {
      const [invitations, accounts, activity, ai] = await Promise.all([getInvites(), getAdminUsers(), getAdminLogs(), getAdminSettings()])
      setCodes(invitations)
      setUsers(accounts)
      setLogs(activity)
      setSettings(ai)
      setLoaded(true)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '后台数据加载失败')
    }
  }, [])

  useEffect(() => { void reload() }, [reload])

  const perform = async (operation: () => Promise<void>) => {
    if (busy) return
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await operation()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '操作未完成')
    } finally {
      setBusy(false)
    }
  }

  const create = (event: FormEvent) => {
    event.preventDefault()
    void perform(async () => {
      const result = await generateInvites(Number(count), role, expiry ? new Date(expiry).toISOString() : undefined)
      setFilter('')
      setGenerated(result.codes)
      setGeneratedRole(result.role as 'student' | 'teacher' | 'alumni')
      setGeneratedAt(new Date().toISOString().replace(/[:.]/g, '-'))
      setNotice('已生成 ' + result.count + ' 个' + roleLabel[role] + '邀请码。请私下复制或下载并发放。')
      await reload()
    })
  }

  const downloadCodes = () => {
    const url = URL.createObjectURL(new Blob([generated.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `career-invites-${generatedRole}-${generated.length}-${generatedAt}.txt`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const saveSettings = (event: FormEvent) => {
    event.preventDefault()
    if (!settings) return
    void perform(async () => {
      const result = await updateAdminSettings({
        base_url: settings.base_url,
        model: settings.model,
        max_output_tokens: settings.max_output_tokens,
        enabled: settings.enabled,
      })
      setSettings(result)
      setNotice('AI 配置已保存')
    })
  }

  const tabs = [{ id: 'invites', label: '邀请码' }, { id: 'users', label: '注册用户' }, { id: 'logs', label: '使用记录' }, { id: 'ai', label: 'AI 配置' }] as const

  const visibleCodes = codes.filter(code => !filter || code.status === filter)
  return <div className="page admin-page">
    <header className="page-header"><div><h1>管理后台</h1><p className="muted">管理邀请码、用户和模型设置。</p></div><div className="header-actions"><Link className="secondary-button" to="/app/jobs/sources">岗位同步</Link><button className="secondary-button" onClick={() => { setError(''); void reload() }}>刷新数据</button></div></header>
    {!loaded && <PageState title={error ? '后台暂时不可用' : '正在读取后台数据'} description={error || undefined} loading={!error} action={error && <button className="secondary-button" onClick={() => { setError(''); void reload() }}>重新加载</button>} />}
    {loaded && <>
      <div className="admin-grid">
        <section className="panel admin-stat"><span className="stat-label">已发邀请码</span><strong>{codes.length}</strong><span className="stat-trend neutral">{codes.filter(code => code.status === 'unused').length} 个未使用</span></section>
        <section className="panel admin-stat"><span className="stat-label">注册成员</span><strong>{users.filter(user => user.role !== 'admin').length}</strong><span className="stat-trend neutral">{users.filter(user => user.role === 'student').length} 学生 · {users.filter(user => user.role === 'teacher').length} 教师 · {users.filter(u => u.role === 'alumni').length} 校友</span></section>
        <section className="panel admin-stat"><span className="stat-label">模型状态</span><strong>{settings?.mode === 'live' ? '已配置' : settings?.mode === 'demo' ? '演示' : '停用'}</strong><span className="stat-trend neutral">{settings?.model}</span></section>
      </div>
      <nav className="admin-tabs" aria-label="管理功能">{tabs.map(item => <button key={item.id} type="button" aria-pressed={tab === item.id} className={'secondary-button ' + (tab === item.id ? 'tab-active' : '')} onClick={() => { setTab(item.id); setError(''); setNotice('') }}>{item.label}</button>)}</nav>
      <RequestError message={error} />
      {notice && <div className="notice" role="status">{notice}</div>}
      {tab === 'invites' && <section className="panel">
        <h2 className="section-title">生成邀请码</h2>
        <form className="form-grid admin-invite-form" onSubmit={create}>
          <label>角色<select value={role} onChange={event => setRole(event.target.value as 'student' | 'teacher' | 'alumni')}><option value="student">学生</option><option value="teacher">教师</option><option value="alumni">校友</option></select></label>
          <label>数量<input type="number" value={count} min={1} max={100} required onChange={event => setCount(event.target.value)} /></label>
          <label>有效期（选填）<input type="datetime-local" value={expiry} onChange={event => setExpiry(event.target.value)} /></label>
          <button className="primary-button" disabled={busy} type="submit"><Icon name="plus" />{busy ? '生成中…' : '生成邀请码'}</button>
        </form>
        {!!generated.length && <div className="admin-generated"><div className="panel-header"><h3>本次生成 · {roleLabel[generatedRole]} {generated.length} 个</h3><button className="secondary-button" type="button" onClick={downloadCodes}>下载列表</button></div><p className="muted">完整邀请码仅在本次生成后显示。请先下载保存，再生成下一批。</p><div className="generated-list">{generated.map(code => <code key={code}>{code}</code>)}</div></div>}
        <div className="panel-header invite-heading"><h2 className="section-title">邀请记录</h2>
          <select aria-label="筛选邀请状态" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">全部状态</option>
            {Object.entries(statusLabel).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        {!visibleCodes.length && <p className="muted">暂无邀请记录。</p>}
        <div className="code-list">{visibleCodes.map(code => <div className="code-row" key={code.id}>
          <code>••••{code.code_hint}</code><span className={code.status === 'used' ? 'tag-green' : code.status === 'unused' ? 'tag-yellow' : 'tag-gray'}>{statusLabel[code.status]}</span>
          <span className="muted">{roleLabel[code.role]} · {code.used_by_name || (code.expires_at ? '到期 ' + timeLabel(code.expires_at) : '长期有效')}{code.used_at && <><br />{timeLabel(code.used_at)}</>}</span>
          {code.status === 'unused' ? <button className="text-button" disabled={busy} onClick={() => void perform(async () => { await disableInvite(code.id); await reload() })}>停用</button> : <span />}
        </div>)}</div>
      </section>}
      {tab === 'users' && <section className="panel"><h2 className="section-title">注册用户</h2><div className="admin-table"><table><thead><tr><th>姓名</th><th>账号</th><th>角色</th><th>注册时间</th><th>最近登录</th></tr></thead><tbody>{users.map(user => <tr key={user.id}><td data-label="姓名">{user.display_name}</td><td data-label="账号">{user.username}</td><td data-label="角色">{roleLabel[user.role]}</td><td data-label="注册时间">{timeLabel(user.created_at)}</td><td data-label="最近登录">{timeLabel(user.last_login_at)}</td></tr>)}</tbody></table></div></section>}
      {tab === 'logs' && <Usage actions={actions}/>}
      {tab === 'logs' && <section className="panel"><h2 className="section-title">最近 200 条使用记录</h2><div className="admin-table"><table><thead><tr><th>账号</th><th>操作</th><th>时间</th></tr></thead><tbody>{logs.map(log => <tr key={log.id}><td data-label="账号">{log.username || '系统'}</td><td data-label="操作">{actions[log.action] || log.action}</td><td data-label="时间">{timeLabel(log.created_at)}</td></tr>)}</tbody></table></div></section>}
      {tab === 'ai' && settings && <section className="panel config-panel">
        <h2 className="section-title">模型配置</h2>
        <form className="form-stack" onSubmit={saveSettings}>
          <label>接口地址<input value={settings.base_url} readOnly /></label>
          <label>模型名称<input value={settings.model} onChange={event => setSettings({ ...settings, model: event.target.value })} required /></label>
          <label>推理强度<input value={settings.reasoning_effort} readOnly /></label>
          <label>上下文窗口<input value={settings.context_window_tokens.toLocaleString() + ' tokens'} readOnly /></label>
          <label>最大输出长度<input type="number" value={settings.max_output_tokens} min={100} max={16000} required onChange={event => setSettings({ ...settings, max_output_tokens: Number(event.target.value) })} /></label>
          <label className="checkbox-label"><input type="checkbox" checked={settings.enabled} onChange={event => setSettings({ ...settings, enabled: event.target.checked })} />启用 AI 功能</label>
          <div className="config-note"><Icon name="lock" /><span>{settings.configured ? '已配置服务器 API Key' : '尚未配置服务器 API Key'}。密钥与接口地址从服务器私有配置读取。</span></div>
          <button className="primary-button" type="submit" disabled={busy}>保存配置</button>
        </form>
      </section>}
    </>}
  </div>
}
