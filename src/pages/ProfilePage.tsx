import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { PageState, RequestError } from '../components/PageState'
import { Icon } from '../components/Icon'
import { errorMessage, getProfile, saveProfile, skillLevels, type Profile } from '../lib/student'

export function ProfilePage() {
  const [profile, setProfile] = useState<Profile>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    getProfile().then(value => { if (active) setProfile(value) })
      .catch(problem => { if (active) setError(errorMessage(problem)) })
    return () => { active = false }
  }, [attempt])

  if (!profile) return <div className="page profile-page"><PageState title={error ? '未能读取资料' : '正在读取个人资料'} description={error || undefined} loading={!error}
    action={error && <button className="secondary-button" onClick={() => { setError(''); setAttempt(attempt + 1) }}>重试</button>} /></div>

  const edit = (patch: Partial<Profile>) => {
    setProfile({ ...profile, ...patch })
    setNotice('')
  }
  const setAvailability = (key: 'days_per_week' | 'months', value: string) => edit({
    availability: { ...profile.availability, [key]: value ? Number(value) : null },
  })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const skills = profile.skills.map(skill => ({ ...skill, name: skill.name.trim() }))
    const projects = profile.projects.map(project => ({ name: project.name.trim(), detail: project.detail.trim() }))
    if (skills.some(skill => !skill.name) || projects.some(project => !project.name)) {
      setError('请填写技能和项目名称，或移除空白项')
      return
    }
    if (new Set(skills.map(skill => skill.name.toLowerCase())).size !== skills.length) {
      setError('同一项技能只需填写一次')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const updated = await saveProfile({ ...profile, major: profile.major.trim(), grade: profile.grade.trim(), skills, projects })
      setProfile(updated)
      setNotice('个人资料已保存')
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }

  return <div className="page profile-page">
    <header className="page-header">
      <div><h1>个人资料</h1><p className="muted">岗位匹配和简历生成会使用这里填写的经历与技能。</p></div>
      <Link className="secondary-button" to="/app/jobs">查看岗位 <Icon name="arrow" /></Link>
    </header>
    <form onSubmit={submit}>
      <fieldset className="form-stack unstyled-fieldset" disabled={busy}>
        <section className="panel"><h2 className="section-title">基本资料</h2>
          <div className="form-grid">
            <label>专业<input value={profile.major} onChange={e => edit({ major: e.target.value })} maxLength={80} placeholder="例如 人工智能" /></label>
            <label>年级<input value={profile.grade} onChange={e => edit({ grade: e.target.value })} maxLength={40} placeholder="例如 大三" /></label>
          </div>
          <h3 className="section-title small-title">实习时间</h3>
          <div className="form-grid">
            <label>每周可实习天数<input type="number" min={1} max={7} step={1} value={profile.availability.days_per_week ?? ''} onChange={e => setAvailability('days_per_week', e.target.value)} placeholder="未确定可留空" /></label>
            <label>可连续实习月数<input type="number" min={1} max={36} step={1} value={profile.availability.months ?? ''} onChange={e => setAvailability('months', e.target.value)} placeholder="未确定可留空" /></label>
          </div>
        </section>
        <section className="panel">
          <div className="panel-header"><h2 className="section-title">技能自评</h2><button type="button" className="secondary-button" onClick={() => edit({ skills: [...profile.skills, { name: '', level: 2 }] })}><Icon name="plus" />添加技能</button></div>
          {!profile.skills.length && <p className="muted">添加你学过的工具、编程语言或专业知识。</p>}
          {profile.skills.map((skill, index) => <div key={index} className="edit-row">
            <label>技能名称<input value={skill.name} required maxLength={80} onChange={e => edit({ skills: profile.skills.map((item, i) => i === index ? { ...item, name: e.target.value } : item) })} placeholder="例如 Python" /></label>
            <label>掌握程度<select value={skill.level} onChange={e => edit({ skills: profile.skills.map((item, i) => i === index ? { ...item, level: Number(e.target.value) } : item) })}>
              {skillLevels.map((level, i) => <option key={level} value={i + 1}>{level}</option>)}
            </select></label>
            <button type="button" className="text-button" onClick={() => edit({ skills: profile.skills.filter((_, i) => i !== index) })}>移除</button>
          </div>)}
        </section>
        <section className="panel">
          <div className="panel-header"><h2 className="section-title">项目经历</h2><button type="button" className="secondary-button" onClick={() => edit({ projects: [...profile.projects, { name: '', detail: '' }] })}><Icon name="plus" />添加项目</button></div>
          {!profile.projects.length && <p className="muted">课程实践、竞赛或个人作品都可以写在这里。</p>}
          {profile.projects.map((project, index) => <div className="project-input" key={index}>
            <div className="project-edit-title">
              <label>项目名称<input value={project.name} required maxLength={120} onChange={e => edit({ projects: profile.projects.map((item, i) => i === index ? { ...item, name: e.target.value } : item) })} /></label>
              <button type="button" className="text-button" onClick={() => edit({ projects: profile.projects.filter((_, i) => i !== index) })}>移除</button>
            </div>
            <label>我负责的工作与成果<textarea value={project.detail} rows={3} maxLength={2000} onChange={e => edit({ projects: profile.projects.map((item, i) => i === index ? { ...item, detail: e.target.value } : item) })} /></label>
          </div>)}
        </section>
        <RequestError message={error} />
        <div className="save-bar">
          {notice && <div className="notice" role="status">{notice}</div>}
          <button className="primary-button" type="submit" disabled={busy}>{busy ? '正在保存…' : '保存个人资料'}</button>
        </div>
      </fieldset>
    </form>
  </div>
}
