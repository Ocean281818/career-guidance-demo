import { useEffect, useState, type FormEvent } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import type { ApiUser } from '../lib/api'
import { dateLabel, downloadResume, errorMessage, generateResume, listResumes, listShares, listStudentJobs, listTeachers, revokeShare, saveResume, shareResume, type Resume, type ResumeShare, type StudentJob, type TeacherContact } from '../lib/student'

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function resumeDraft(resume: Resume) {
  const { headline, summary, skills, projects, education } = resume.content
  const educationObject = object(education)
  return {
    title: resume.title,
    headline: text(headline),
    summary: text(summary),
    major: text(educationObject.major) || text(education),
    grade: text(educationObject.grade),
    skills: (Array.isArray(skills) ? skills.map(skill => text(skill) || text(object(skill).name)) : [text(skills)]).filter(Boolean).join('\n'),
    projects: Array.isArray(projects) ? projects.map(project => {
      const value = object(project)
      return { name: text(value.name) || text(value.title) || text(project), detail: text(value.detail) || text(value.description) }
    }) : [],
  }
}

function ResumeEditor({ resume, user, onSave }: { resume: Resume; user: ApiUser; onSave: (resume: Resume) => void }) {
  const [draft, setDraft] = useState(() => resumeDraft(resume))
  const [error, setError] = useState('')
  const [shareError, setShareError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [teachers, setTeachers] = useState<TeacherContact[]>([])
  const [shares, setShares] = useState<ResumeShare[]>([])
  const [shareLoading, setShareLoading] = useState(false)
  const [shareAttempt, setShareAttempt] = useState(0)
  const [teacherId, setTeacherId] = useState('')
  const dirty = JSON.stringify(draft) !== JSON.stringify(resumeDraft(resume))

  useEffect(() => {
    let active = true
    if (!resume.job_id) return
    setShareLoading(true)
    setShareError('')
    Promise.all([listTeachers(resume.job_id), listShares(resume.id)]).then(([people, shared]) => {
      if (active) {
        setTeachers(people)
        setShares(shared)
      }
    }).catch(problem => { if (active) setShareError(errorMessage(problem)) })
      .finally(() => { if (active) setShareLoading(false) })
    return () => { active = false }
  }, [resume.id, resume.job_id, resume.version, shareAttempt])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || !dirty) return
    if (!draft.title.trim()) { setError('请填写简历名称'); return }
    setBusy('save')
    setError('')
    setNotice('')
    try {
      const updated = await saveResume(resume.id, draft.title.trim(), {
        ...resume.content,
        headline: draft.headline.trim(),
        summary: draft.summary.trim(),
        skills: draft.skills.split('\n').map(skill => skill.trim()).filter(Boolean),
        education: { major: draft.major.trim(), grade: draft.grade.trim() },
        projects: draft.projects.map(project => ({ name: project.name.trim(), detail: project.detail.trim() })).filter(project => project.name || project.detail),
      }, resume.version)
      setDraft(resumeDraft(updated))
      onSave(updated)
      if (shares.length) {
        setShares([])
        setShareAttempt(shareAttempt + 1)
        setNotice('修改已保存。请重新确认要分享的简历。')
      } else {
        setNotice('修改已保存')
      }
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy('')
    }
  }

  const download = async () => {
    if (busy || dirty) return
    setBusy('pdf')
    setError('')
    setNotice('')
    try { await downloadResume(resume) }
    catch (problem) { setError(errorMessage(problem)) }
    finally { setBusy('') }
  }

  const changeShare = async (action: 'share' | 'revoke', id: number) => {
    if (busy || (action === 'share' && dirty) || !id) return
    setBusy(action)
    setShareError('')
    try {
      if (action === 'share') {
        await shareResume(resume.id, id, resume.version)
        setTeacherId('')
      } else {
        await revokeShare(resume.id, id)
      }
      setShares(await listShares(resume.id))
    } catch (problem) {
      setShareError(errorMessage(problem))
    } finally {
      setBusy('')
    }
  }

  const skills = draft.skills.split('\n').map(skill => skill.trim()).filter(Boolean)
  const availableTeachers = teachers.filter(teacher => !shares.some(item => item.teacher_id === teacher.id))

  return <>
    <div className="resume-layout">
      <section className="panel editor-panel">
        <div className="panel-header"><h2 className="section-title">编辑简历</h2><span className={dirty ? 'muted' : 'status-dot'}>{dirty ? '有未保存修改' : '已保存'}</span></div>
        <form onSubmit={save}>
          <fieldset className="unstyled-fieldset" disabled={!!busy}>
            <label>简历名称<input required maxLength={160} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
            <label>求职方向<input maxLength={160} value={draft.headline} onChange={e => setDraft({ ...draft, headline: e.target.value })} /></label>
            <label>个人简介<textarea maxLength={1000} rows={3} value={draft.summary} onChange={e => setDraft({ ...draft, summary: e.target.value })} /></label>
            <div className="form-grid">
              <label>专业<input maxLength={80} value={draft.major} onChange={e => setDraft({ ...draft, major: e.target.value })} /></label>
              <label>年级<input maxLength={40} value={draft.grade} onChange={e => setDraft({ ...draft, grade: e.target.value })} /></label>
            </div>
            <label>技能，每行一项<textarea maxLength={1000} rows={4} value={draft.skills} onChange={e => setDraft({ ...draft, skills: e.target.value })} /></label>
            <div className="panel-header small">
              <h3>项目经历</h3>
              <button className="text-button" type="button" onClick={() => setDraft({ ...draft, projects: [...draft.projects, { name: '', detail: '' }] })}>添加项目</button>
            </div>
            {draft.projects.map((project, index) => <div className="project-input" key={index}>
              <div className="project-edit-title"><label>项目名称<input value={project.name} maxLength={100} onChange={e => setDraft({ ...draft, projects: draft.projects.map((item, i) => i === index ? { ...item, name: e.target.value } : item) })} /></label>
                <button type="button" className="text-button" onClick={() => setDraft({ ...draft, projects: draft.projects.filter((_, i) => i !== index) })}>移除</button></div>
              <label>工作与成果<textarea value={project.detail} maxLength={1500} rows={3} onChange={e => setDraft({ ...draft, projects: draft.projects.map((item, i) => i === index ? { ...item, detail: e.target.value } : item) })} /></label>
            </div>)}
            <RequestError message={error} />
            {notice && <div className="notice" role="status">{notice}</div>}
            <div className="header-actions wrapping-actions">
              <button className="primary-button" type="submit" disabled={!dirty || !!busy}>{busy === 'save' ? '正在保存…' : '保存修改'}</button>
              <button className="secondary-button" type="button" onClick={download} disabled={dirty || !!busy}><Icon name="download" />{busy === 'pdf' ? '正在生成 PDF…' : '下载 PDF'}</button>
            </div>
          </fieldset>
        </form>
      </section>
      <section className="resume-preview" aria-label="简历内容预览">
        <article className="paper">
          <header className="paper-header"><div><h2>{user.display_name}</h2><p>{draft.headline}</p></div></header>
          {draft.summary && <section className="paper-section"><h3>个人简介</h3><p>{draft.summary}</p></section>}
          {(draft.major || draft.grade) && <section className="paper-section"><h3>专业与年级</h3><p>{[draft.major, draft.grade].filter(Boolean).join(' · ')}</p></section>}
          {!!skills.length && <section className="paper-section"><h3>技能</h3><p>{skills.join('、')}</p></section>}
          {!!draft.projects.length && <section className="paper-section"><h3>项目经历</h3>
            {draft.projects.map((project, index) => <div className="paper-project" key={index}><strong>{project.name}</strong><p>{project.detail}</p></div>)}
          </section>}
        </article>
      </section>
    </div>
    <section className="panel create-panel resume-share">
      <div className="panel-header"><h2 className="section-title">教师授权</h2><Link className="text-button" to={'/app/interview?resume=' + resume.id}>用此简历练习面试 <Icon name="arrow" /></Link></div>
      {!resume.job_id && <p className="muted">请选择一个岗位生成简历，再将它授权给对应的教师。</p>}
      {resume.job_id && <>
        <p className="muted">确认简历后再分享。重新编辑会撤回旧版本的授权。撤回后，教师无法再次下载，已经下载的文件仍由对方保管。</p>
        {shareLoading && <p role="status" className="muted">正在读取可授权教师…</p>}
        <RequestError message={shareError} retry={() => setShareAttempt(shareAttempt + 1)} />
        {!shareLoading && !shareError && !teachers.length && !shares.length && <p className="muted">此岗位暂无可授权教师。</p>}
        {!!availableTeachers.length && <form className="inline-form" onSubmit={e => { e.preventDefault(); void changeShare('share', Number(teacherId)) }}>
          <label>选择教师<select value={teacherId} onChange={e => setTeacherId(e.target.value)} required disabled={!!busy || dirty || shareLoading}>
            <option value="">请选择</option>{availableTeachers.map(teacher => <option key={teacher.id} value={teacher.id}>{teacher.display_name}</option>)}
          </select></label>
          <button className="secondary-button" type="submit" disabled={!!busy || dirty || !teacherId || shareLoading}>确认授权</button>
        </form>}
        {shares.map(item => <div className="skill-line" key={item.teacher_id}>
          <span>{item.display_name} · 已授权</span><button className="text-button" type="button" onClick={() => changeShare('revoke', item.teacher_id)} disabled={!!busy}>撤回授权</button>
        </div>)}
      </>}
    </section>
  </>
}

export function ResumePage() {
  const user = useOutletContext<ApiUser>()
  const [params, setParams] = useSearchParams()
  const [resumes, setResumes] = useState<Resume[]>()
  const [jobs, setJobs] = useState<StudentJob[]>([])
  const [jobId, setJobId] = useState(params.get('job') || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const active = resumes?.find(resume => resume.id === Number(params.get('resume'))) ?? resumes?.[0]

  useEffect(() => {
    let mounted = true
    Promise.all([listResumes(), listStudentJobs()]).then(([items, positions]) => {
      if (mounted) { setResumes(items); setJobs(positions) }
    }).catch(problem => { if (mounted) setError(errorMessage(problem)) })
    return () => { mounted = false }
  }, [attempt])

  const generate = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const job = jobs.find(item => item.id === Number(jobId))
      const resume = await generateResume(job?.id ?? null, job ? job.title + ' · 定制简历' : '求职简历')
      setResumes(current => [resume, ...(current ?? [])])
      setParams({ resume: String(resume.id) }, { replace: true })
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }

  return <div className="page">
    <header className="page-header"><div><h1>我的简历</h1><p className="muted">从自己的经历生成简历，检查内容后保存或导出。</p></div><Link className="secondary-button" to="/app/profile">维护个人资料</Link></header>
    {!resumes && <PageState title={error ? '未能读取简历' : '正在读取简历和岗位'} description={error || undefined} loading={!error}
      action={error && <button className="secondary-button" onClick={() => { setError(''); setAttempt(attempt + 1) }}>重试</button>} />}
    {resumes && <section className="panel create-panel">
      <h2 className="section-title">生成简历</h2>
      <form className="inline-form" onSubmit={generate}>
        <label>目标岗位<select value={jobId} onChange={e => setJobId(e.target.value)} disabled={busy}>
          <option value="">通用简历</option>{jobs.map(job => <option key={job.id} value={job.id}>{job.title}{job.company ? ' · ' + job.company : ''}</option>)}
        </select></label>
        <button className="primary-button" type="submit" disabled={busy}><Icon name="spark" />{busy ? '正在生成…' : 'AI 生成简历'}</button>
      </form>
      <RequestError message={error} />
      {!!resumes.length && <label className="existing-select">已保存的简历<select value={active?.id ?? ''} onChange={e => setParams({ resume: e.target.value }, { replace: true })} disabled={busy}>
        {resumes.map(resume => <option key={resume.id} value={resume.id}>{resume.title} · {dateLabel(resume.updated_at)}</option>)}
      </select></label>}
    </section>}
    {resumes?.length === 0 && <PageState title="还没有简历" description="先填写技能与项目，再选择目标岗位开始生成。" />}
    {active && <ResumeEditor key={active.id} resume={active} user={user} onSave={updated => setResumes(current => current?.map(item => item.id === updated.id ? updated : item))} />}
  </div>
}
