import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { PageState, RequestError } from '../components/PageState'
import { Icon } from '../components/Icon'
import { errorMessage, getProfile, getProfileInsight, saveProfile, sections, skillLevels, type Profile, type ProfileInsight } from '../lib/student'

export function ProfilePage() {
  const [profile, setProfile] = useState<Profile>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [insight, setInsight] = useState<ProfileInsight>()
  const [insightError, setInsightError] = useState('')

  useEffect(() => {
    let active = true
    getProfile().then(value => { if (active) setProfile(value) })
      .catch(problem => { if (active) setError(errorMessage(problem)) })
    return () => { active = false }
  }, [attempt])

  useEffect(() => {
    let active = true
    getProfileInsight().then(value => { if (active) setInsight(value) })
      .catch(problem => { if (active) setInsightError(errorMessage(problem)) })
    return () => { active = false }
  }, [attempt])

  if (!profile) return <div className="page profile-page"><PageState title={error ? '未能读取资料' : '正在读取个人资料'} description={error || undefined} loading={!error}
    action={error && <button className="secondary-button" onClick={() => { setError(''); setAttempt(attempt + 1) }}>重试</button>} /></div>

  const edit = (patch: Partial<Profile>) => {
    setProfile({ ...profile, ...patch })
    setDirty(true)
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
      setDirty(false)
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
      <div className="header-actions">
        <Link className="secondary-button" to="/app/jobs" onClick={event=>{if(dirty&&!window.confirm('个人资料尚未保存，确定离开？'))event.preventDefault()}}>查看岗位 <Icon name="arrow" /></Link>
        <button className="primary-button" type="submit" form="profile-form" disabled={busy}>{busy?'正在保存…':dirty?'保存修改':'保存资料'}</button>
      </div>
    </header>
    <form id="profile-form" onSubmit={submit}>
      <fieldset className="form-stack unstyled-fieldset" disabled={busy}>
        <section className="panel"><h2 className="section-title">基本资料</h2>
          <div className="form-grid">
            <label>学校<input value={profile.extra.school} maxLength={160} onChange={e=>edit({extra:{...profile.extra,school:e.target.value}})}/></label>
            <label>感兴趣的领域<input maxLength={240} placeholder="例如 医学影像分析" value={profile.extra.interests} onChange={e=>edit({extra:{...profile.extra,interests:e.target.value}})}/></label>
            <label>意向岗位<input maxLength={160} value={profile.extra.target} onChange={e=>edit({extra:{...profile.extra,target:e.target.value}})}/></label>
            <label>意向城市<input maxLength={100} value={profile.extra.city} onChange={e=>edit({extra:{...profile.extra,city:e.target.value}})}/></label>
            <label>专业<input value={profile.major} onChange={e => edit({ major: e.target.value })} maxLength={100} placeholder="例如 人工智能" /></label>
            <label>年级<input value={profile.grade} onChange={e => edit({ grade: e.target.value })} maxLength={50} placeholder="例如 大三" /></label>
          </div>
          <h3 className="section-title small-title">实习时间</h3>
          <div className="form-grid">
            <label>每周可实习天数<input type="number" min={1} max={7} step={1} value={profile.availability.days_per_week ?? ''} onChange={e => setAvailability('days_per_week', e.target.value)} placeholder="未确定可留空" /></label>
            <label>可连续实习月数<input type="number" min={1} max={24} step={1} value={profile.availability.months ?? ''} onChange={e => setAvailability('months', e.target.value)} placeholder="未确定可留空" /></label>
          </div>
        </section>
        <section className="panel assessment-callout">
          <div><h2 className="section-title">客观能力测评</h2><p className="muted">自评已经可以使用。完成可选题目后，系统会把测评结果和项目证据一起用于成长建议。</p></div>
          <Link className="secondary-button" to="/app/growth?view=test" onClick={event=>{if(dirty&&!window.confirm('个人资料尚未保存，确定离开？'))event.preventDefault()}}>开始测评 <Icon name="arrow" /></Link>
        </section>
        {insight && <section className="panel profile-insight" aria-label="综合能力画像">
          <div className="panel-header">
            <div><h2 className="section-title">综合能力画像</h2><p className="muted">依据个人资料、测评、成长记录和面试复盘生成</p></div>
            <button type="button" className="secondary-button" onClick={() => window.print()}>下载基础海报</button>
          </div>
          <div className="insight-hero"><div><strong>{insight.direction || '探索职业方向'}</strong><p className="muted">{insight.target ? insight.target.title + ' · ' + insight.target.company : '设置目标岗位后会显示岗位匹配度'}</p></div>{insight.target && <span className="round-pill">岗位匹配 {insight.target.score}%</span>}</div>
          <div className="insight-grid">{insight.dimensions.map(item => <div className="insight-meter" key={item.key}><div><strong>{item.label}</strong><span>{item.score ? item.score + ' 分' : '待补充'}</span></div><progress max={100} value={item.score} /><small>{item.evidence.join(' · ')}</small></div>)}</div>
          <p className="insight-source">画像更新时间 {new Date(insight.generated_at).toLocaleString('zh-CN', { hour12: false })}。评分只作为成长参考，未填写项目不按零分判定。</p>
          {insightError && <RequestError message={insightError} />}
        </section>}
        <section className="panel">
          <div className="panel-header"><h2 className="section-title">技能自评</h2><button type="button" className="secondary-button" disabled={profile.skills.length>=30} onClick={() => edit({ skills: [...profile.skills, { name: '', level: 2 }] })}><Icon name="plus" />添加技能</button></div>
          <p className="muted">{profile.skills.length?'请根据实际使用经验选择等级，项目经历可作为能力依据。':'添加你学过的工具、编程语言或专业知识。'}</p>
          {profile.skills.map((skill, index) => <div key={index} className="edit-row">
            <label>技能名称<input value={skill.name} required maxLength={80} onChange={e => edit({ skills: profile.skills.map((item, i) => i === index ? { ...item, name: e.target.value } : item) })} placeholder="例如 Python" /></label>
            <label>掌握程度<select value={skill.level} onChange={e => edit({ skills: profile.skills.map((item, i) => i === index ? { ...item, level: Number(e.target.value) } : item) })}>
              {skillLevels.map((level, i) => <option key={level} value={i + 1}>{level}</option>)}
            </select></label>
            <button type="button" className="text-button" onClick={() => edit({ skills: profile.skills.filter((_, i) => i !== index) })}>移除</button>
          </div>)}
        </section>
        <section className="panel">
          <div className="panel-header"><h2 className="section-title">项目经历</h2><button type="button" className="secondary-button" disabled={profile.projects.length>=12} onClick={() => edit({ projects: [...profile.projects, { name: '', detail: '' }] })}><Icon name="plus" />添加项目</button></div>
          {!profile.projects.length && <p className="muted">课程实践、竞赛或个人作品都可以写在这里。</p>}
          {profile.projects.map((project, index) => <div className="project-input" key={index}>
            <div className="project-edit-title">
              <label>项目名称<input value={project.name} required maxLength={80} onChange={e => edit({ projects: profile.projects.map((item, i) => i === index ? { ...item, name: e.target.value } : item) })} /></label>
              <button type="button" className="text-button" onClick={() => edit({ projects: profile.projects.filter((_, i) => i !== index) })}>移除</button>
            </div>
            <label>我负责的工作与成果 <small>还可填 {1000-project.detail.length} 字</small><textarea value={project.detail} rows={3} maxLength={1000} onChange={e => edit({ projects: profile.projects.map((item, i) => i === index ? { ...item, detail: e.target.value } : item) })} /></label>
          </div>)}
        </section>
        <section className="panel form-stack">
          <h2 className="section-title">简历素材</h2>
          {(Object.keys(sections) as (keyof typeof sections)[]).map(key=><label key={key}>{sections[key]} <small>还可填 {1000-profile.extra[key].length} 字</small>
            <textarea rows={2} maxLength={1000} value={profile.extra[key]} onChange={e=>edit({extra:{...profile.extra,[key]:e.target.value}})}/></label>)}
        </section>
        <section className="panel form-stack">
          <h2 className="section-title">人才推荐</h2>
          <p className="muted">开启并保存后，站内教师可按岗位找到你并邀请你制作简历。关闭并保存会移除候选信息及待处理邀请。已授权简历请在「我的简历」单独撤回。</p>
          <details className="explain"><summary>预览教师可以看到的信息</summary>
            <p>{[profile.major,profile.grade,profile.availability.days_per_week && '每周 '+profile.availability.days_per_week+' 天',profile.availability.months && '连续 '+profile.availability.months+' 个月'].filter(Boolean).join(' · ')}</p>
            <p>{profile.skills.map(s=>s.name+'（'+skillLevels[s.level-1]+'）').join('、')}</p>
            {profile.projects.map((p,i)=><p key={i}>{p.name} {p.detail}</p>)}
            <p>还包含注册姓名及按岗匹配结果。请勿在项目和技能中填写私人联系方式。匹配分会考虑实习和作品中的技能关键词，教师可见技能关联标记。素材原文、测评答案与面试记录不公开。</p>
          </details>
          <label className="checkbox-label"><input type="checkbox" checked={profile.extra.discoverable} onChange={e=>edit({extra:{...profile.extra,discoverable:e.target.checked}})}/>允许站内教师发现我</label>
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
