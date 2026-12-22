import { useEffect, useState } from 'react'
import { Icon } from '../components/Icon'
import { disableInvite, generateInvites, getAdminSettings, getInvites, type Invite, updateAdminSettings } from '../lib/api'

export function AdminPage() {
  const [codes, setCodes] = useState<Invite[]>([])
  const [notice, setNotice] = useState('')
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([])
  const [error, setError] = useState('')
  const [role, setRole] = useState<'student' | 'teacher'>('student')
  const [settings, setSettings] = useState({ base_url: 'https://sub2api.haiiocean.site/v1', model: 'qwen-plus', max_output_tokens: '2048' })

  const reload = async () => {
    try {
      const [inviteData, settingData] = await Promise.all([getInvites(), getAdminSettings()])
      setCodes(inviteData)
      setSettings({
        base_url: settingData.base_url || '',
        model: settingData.model || '',
        max_output_tokens: settingData.max_output_tokens || '2048',
      })
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : '后台数据加载失败')
    }
  }

  useEffect(() => { void reload() }, [])

  const createCodes = async () => {
    try {
      const result = await generateInvites(20, role)
      setNotice('已生成 ' + result.count + ' 个' + (role === 'student' ? '学生' : '教师') + '邀请码，请及时复制保存')
      setGeneratedCodes(result.codes)
      await reload()
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : '邀请码生成失败')
    }
  }

  const saveSettings = async () => {
    try {
      await updateAdminSettings({
        base_url: settings.base_url,
        model: settings.model,
        max_output_tokens: Number(settings.max_output_tokens) || 2048,
      })
      setNotice('AI 配置已保存')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '配置保存失败')
    }
  }

  return <div className="page">
    <header className="page-header"><div><span className="eyebrow">ADMIN CONSOLE</span><h1>管理后台</h1><p className="muted">管理邀请、用户和 AI 工作区配置。</p></div><span className="admin-badge"><Icon name="lock" />管理员</span></header>
    <div className="admin-grid">
      <section className="panel admin-stat"><span className="stat-label">邀请码</span><strong>{codes.length}<span className="stat-unit"> 个</span></strong><span className="stat-trend neutral">{codes.filter(code => code.status === 'used').length} 个已使用</span></section>
      <section className="panel admin-stat"><span className="stat-label">未使用邀请码</span><strong>{codes.filter(code => code.status === 'unused').length}</strong><span className="stat-trend neutral">可继续发放</span></section>
      <section className="panel admin-stat"><span className="stat-label">AI 状态</span><strong>{settings.model ? '开' : '关'}</strong><span className="stat-trend neutral">{settings.model || '尚未配置模型'}</span></section>
    </div>
    {notice && <div className="notice">{notice}{generatedCodes.length > 0 && <div style={{ marginTop: 8, fontFamily: 'monospace', lineHeight: 1.8 }}>{generatedCodes.join(' · ')}</div>}</div>}
    {error && <div className="form-error">{error}</div>}
    <section className="panel">
      <div className="panel-header"><div><span className="eyebrow">INVITATIONS</span><h3>邀请码管理</h3></div><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><select value={role} onChange={event => setRole(event.target.value as 'student' | 'teacher')}><option value="student">学生</option><option value="teacher">教师</option></select><button className="primary-button" onClick={createCodes}><Icon name="plus" />生成 20 个</button></div></div>
      <div className="code-list">{codes.length === 0 && <p className="muted">还没有邀请码，点击右上角生成首批邀请码。</p>}{codes.map(code => <div className="code-row" key={code.id}><code>****{code.code_hint}</code><span className={code.status === 'used' ? 'tag-green' : code.status === 'disabled' ? 'tag-gray' : 'tag-yellow'}>{code.status === 'used' ? '已使用' : code.status === 'disabled' ? '已停用' : '未使用'}</span><span className="muted">{code.role === 'student' ? '学生' : '教师'} · {code.used_at || '等待核销'}</span>{code.status === 'unused' ? <button className="text-button" onClick={() => { void disableInvite(code.id).then(reload) }}>停用</button> : <span />}</div>)}</div>
    </section>
    <section className="panel config-panel">
      <div className="panel-header"><div><span className="eyebrow">AI PROVIDER</span><h3>模型配置</h3></div><span className="status-dot">密钥由服务器保存</span></div>
      <label>接口地址<input value={settings.base_url} onChange={event => setSettings({ ...settings, base_url: event.target.value })} /></label>
      <label>模型名称<input value={settings.model} onChange={event => setSettings({ ...settings, model: event.target.value })} /></label>
      <label>最大输出长度<input value={settings.max_output_tokens} onChange={event => setSettings({ ...settings, max_output_tokens: event.target.value })} inputMode="numeric" /></label>
      <div className="config-note"><Icon name="lock" /><span>API Key 只保存在 CloudCone 服务器环境变量中，后台不会显示密钥。</span></div>
      <button className="secondary-button" onClick={saveSettings}>保存配置</button>
    </section>
  </div>
}
