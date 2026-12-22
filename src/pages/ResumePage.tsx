import { jobOption, orderJobs } from '../lib/jobDisplay'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import { apiFetch, type ApiUser } from '../lib/api'
import { getMatch, sections, dateLabel, downloadResume, errorMessage, generateResume, listResumes, listShares, listStudentJobs, listTeachers, revokeShare, saveResume, shareResume, type Resume, type ResumeShare, type StudentJob, type TeacherContact } from '../lib/student'

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

const extraKeys=Object.keys(sections) as (keyof typeof sections)[]
const dimensions={completeness:'内容完整性',relevance:'岗位相关性',contribution:'个人贡献',evidence:'成果证据',expression:'表达质量'}
type Review=Record<keyof typeof dimensions,string>&{version:number;revisions:{original:string;suggestion:string;reason:string}[]}

function resumeDraft(resume: Resume) {
  const { headline, summary, skills, projects, education } = resume.content
  const extras=object(resume.content.extras)
  const educationObject = object(education)
  return {
    title: resume.title,
    school:text(educationObject.school),
    contact:text(resume.content.contact),
    internships:text(extras.internships),awards:text(extras.awards),portfolio:text(extras.portfolio),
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

function ResumeEditor({ resume, user, onSave, onDirty }: { onDirty: (value: boolean) => void; resume: Resume; user: ApiUser; onSave: (resume: Resume) => void }) {
  const [preview, setPreview] = useState(false)
  const [draft, setDraft] = useState(() => resumeDraft(resume))
  const [error, setError] = useState('')
  const [shareError, setShareError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [teachers, setTeachers] = useState<TeacherContact[]>([])
  const [shares, setShares] = useState<ResumeShare[]>([])
  const [shareLoading, setShareLoading] = useState(false)
  const [shareAttempt, setShareAttempt] = useState(0)
  const [params] = useSearchParams()
  const [teacherId, setTeacherId] = useState(params.has('resume') ? params.get('teacher')||'' : '')
  const [review,setReview]=useState<Review>()
  const [reviewError,setReviewError]=useState('')
  const [history,setHistory]=useState<(Resume&{saved:string})[]>()
  const [single,setSingle]=useState<boolean>()
  const [sizeWarning,setSizeWarning]=useState('')
  const diagnose=async()=>{
    setBusy('review');setReviewError('')
    try{
      const r=await apiFetch<Review>('/resumes/'+resume.id+'/review',{method:'POST'})
      if(r.version!==resume.version)throw Error('简历版本已变更，请刷新页面。')
      setReview(r)
    }catch(e){setReviewError(errorMessage(e))}finally{setBusy('')}
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(resumeDraft(resume))

  useEffect(() => { onDirty(dirty) }, [dirty, onDirty])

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

  const content = {
        ...resume.content,
        headline: draft.headline.trim(),
        summary: draft.summary.trim(),
        skills: draft.skills.split('\n').map(skill => skill.trim()).filter(Boolean),
        contact:draft.contact.trim(),
        extras:{school:draft.school, internships:draft.internships, awards:draft.awards, portfolio:draft.portfolio},
        education: { school:draft.school.trim(), major: draft.major.trim(), grade: draft.grade.trim() },
        projects: draft.projects.map(project => ({ name: project.name.trim(), detail: project.detail.trim() })).filter(project => project.name || project.detail),
      }
  useEffect(()=>{
    let current=true
    const timer=setTimeout(()=>{
      apiFetch<{fits:boolean;single?:boolean}>('/resumes/check',{method:'POST',body:JSON.stringify({...content,headline:content.headline||draft.title})}).then(r=>{
        if(current)setSingle(!!r.single)
        if(current)setSizeWarning(r.fits?'':'内容超过 1.5 页，可保存草稿。导出或授权前请精简简介和项目。')
      }).catch(e=>{if(current)setSizeWarning(errorMessage(e))})
    },550)
    return ()=>{current=false;clearTimeout(timer)}
  },[draft])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || !dirty) return
    if (content.skills.length>30||content.skills.some(skill=>skill.length>80)){setError('最多填写 30 项技能，每项最多 80 字');return}
    if (content.projects.some(p=>!p.name)){setError('请填写项目名称');return}
    if (!draft.title.trim()) { setError('请填写简历名称'); return }
    setBusy('save')
    setError('')
    setNotice('')
    try {
      const updated = await saveResume(resume.id,draft.title.trim(),content,resume.version)
      setReview(undefined);setHistory(undefined)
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
        if(resume.job_id){
          const match=await getMatch(resume.job_id)
          if(['unknown','ineligible'].includes(match.time_status))throw Error(match.time_reasons.join(' ')+' 请补齐并确认符合时间要求后再授权。')
        }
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
    <section className="panel review">
      <div className="panel-header"><div><h2 className="section-title">简历诊断</h2><p className="muted">{dirty?'保存后可重新评价。':'根据已保存版本和岗位要求给出建议，修改由你决定。'}</p></div>
        <button className="secondary-button" disabled={dirty||!!busy} onClick={diagnose}><Icon name="spark"/>{busy==='review'?'正在诊断…':review?'重新诊断':'AI 评价简历'}</button></div>
      <RequestError message={reviewError}/>
      {review&&<>
        {(Object.keys(dimensions) as (keyof typeof dimensions)[]).map(k=><p key={k}><strong>{dimensions[k]}</strong>　{review[k]}</p>)}
        {review.revisions.map((r,i)=>{
          const keep=()=>setReview({...review,revisions:review.revisions.filter((_,n)=>n!==i)})
          const key=extraKeys.find(k=>draft[k]===r.original)
          const canApply=!!key||draft.summary===r.original||draft.projects.some(p=>p.detail===r.original)
          return <div key={i} className="revision"><p>原句　{r.original}</p><p>建议　{r.suggestion}</p><p className="muted">{r.reason}</p>
          <div className="header-actions"><button className="primary-button" disabled={!!busy||!canApply} onClick={()=>{
            if(key)setDraft({...draft,[key]:r.suggestion})
            else if(draft.summary===r.original)setDraft({...draft,summary:r.suggestion})
            else setDraft({...draft,projects:draft.projects.map(p=>p.detail===r.original?{...p,detail:r.suggestion}:p)})
            keep();setPreview(false)
          }}>采纳到草稿</button><button className="text-button" onClick={keep}>忽略</button></div></div>
        })}
      </>}
    </section>
    <div className="panel draft-tools">
    <strong>{single===undefined?'正在检查篇幅':single?'符合一页 A4':sizeWarning?'请检查篇幅':'超过一页 · 仍可导出'}</strong>
    {single===false&&<button disabled={dirty||!!busy} className="text-button" onClick={async()=>{
      setBusy('compact');setReviewError('')
      try{
        const r=await apiFetch<Resume>('/resumes/'+resume.id+'/compact',{method:'POST'})
        if(r.version!==resume.version)throw Error('版本已变更，请刷新')
        setDraft(resumeDraft({...resume,content:r.content}));setReview(undefined);setNotice('已精简为一页草稿，部分素材可能省略，请核对全部项目后再保存。');setPreview(true)
      }catch(e){setReviewError(errorMessage(e))}finally{setBusy('')}
    }}>{busy==='compact'?'精简中…':'AI 精简至一页'}</button>}
    <button disabled={!!busy} className="text-button" onClick={async()=>{
      if(history){setHistory(undefined);return}
      setBusy('history')
      try{setHistory(await apiFetch('/resumes/'+resume.id+'/history'))}catch(e){setReviewError(errorMessage(e))}finally{setBusy('')}
    }}>{history?'收起版本':'历史版本'}</button>
    {dirty&&<button className="text-button" disabled={!!busy} onClick={()=>{if(confirm('放弃未保存的修改？')){setDraft(resumeDraft(resume));setNotice('')}}}>放弃草稿</button>}
    {history&&<div className="history-list">{!history.length&&<p>还没有旧版本，保存修改后自动保留。</p>}{history.map(row=><button disabled={!!busy||dirty} key={row.version} className="secondary-button" onClick={()=>{setDraft(resumeDraft(row));setReview(undefined);setNotice('已载入历史草稿，保存后才会替换当前版本。')}}>载入 v{row.version} · {dateLabel(row.saved)} · {row.title}</button>)}</div>}
    {dirty&&notice&&<p role="status">{notice}</p>}</div>
    {sizeWarning&&<p className="form-error" role="status">{sizeWarning}</p>}
    <div className="preview-toggle">
      <button className="secondary-button" aria-pressed={!preview} onClick={() => setPreview(false)}>编辑简历</button>
      <button className="secondary-button" aria-pressed={preview} onClick={() => setPreview(true)}>预览简历</button>
    </div>
    <div className={'resume-layout' + (preview ? ' preview-open' : '')}>
      <section className="panel editor-panel">
        <div className="panel-header"><h2 className="section-title">编辑简历</h2><span className={dirty ? 'muted' : 'status-dot'}>{dirty ? '有未保存修改' : '已保存'}</span></div>
        <form onSubmit={save}>
          <fieldset className="unstyled-fieldset" disabled={!!busy}>
            <label>简历名称<input required maxLength={160} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
            <label>求职方向<input maxLength={160} value={draft.headline} onChange={e => setDraft({ ...draft, headline: e.target.value })} /></label>
            <label>联系方式（选填，随 PDF 导出）<input value={draft.contact} maxLength={200} onChange={e=>setDraft({...draft,contact:e.target.value})}/></label>
            <label>学校<input value={draft.school} maxLength={160} onChange={e=>setDraft({...draft,school:e.target.value})}/></label>
            <label>个人简介 <small>还可填 {1200-draft.summary.length} 字</small><textarea maxLength={1200} rows={3} value={draft.summary} onChange={e => setDraft({ ...draft, summary: e.target.value })} /></label>
            <div className="form-grid">
              <label>专业<input maxLength={100} value={draft.major} onChange={e => setDraft({ ...draft, major: e.target.value })} /></label>
              <label>年级<input maxLength={50} value={draft.grade} onChange={e => setDraft({ ...draft, grade: e.target.value })} /></label>
            </div>
            <label>技能，每行一项<textarea maxLength={2429} rows={4} value={draft.skills} onChange={e => setDraft({ ...draft, skills: e.target.value })} /></label>
            <div className="panel-header small">
              <h3>项目经历</h3>
              <button className="text-button" type="button" disabled={draft.projects.length>=15} onClick={() => setDraft({ ...draft, projects: [...draft.projects, { name: '', detail: '' }] })}>添加项目</button>
            </div>
            {draft.projects.map((project, index) => <div className="project-input" key={index}>
              <div className="project-edit-title"><label>项目名称<input value={project.name} maxLength={80} onChange={e => setDraft({ ...draft, projects: draft.projects.map((item, i) => i === index ? { ...item, name: e.target.value } : item) })} /></label>
                <button type="button" className="text-button" onClick={() => setDraft({ ...draft, projects: draft.projects.filter((_, i) => i !== index) })}>移除</button></div>
              <label>工作与成果 <small>还可填 {1000-project.detail.length} 字</small><textarea value={project.detail} maxLength={1000} rows={3} onChange={e => setDraft({ ...draft, projects: draft.projects.map((item, i) => i === index ? { ...item, detail: e.target.value } : item) })} /></label>
            </div>)}
            {extraKeys.map(k=><label key={k}>{sections[k]} <small>还可填 {1000-draft[k].length} 字</small><textarea rows={2} maxLength={1000} value={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>)}
            <RequestError message={error} />
            {notice && <div className="notice" role="status">{notice}</div>}
            {dirty && !!shares.length && <p className="muted">保存后，当前版本的教师授权会自动撤回。</p>}
            <div className="header-actions wrapping-actions">
              <button className="primary-button" type="submit" disabled={!dirty || !!busy}>{busy === 'save' ? '正在保存…' : '保存修改'}</button>
              {dirty && <button className="secondary-button" type="button" onClick={() => { setDraft(resumeDraft(resume)); setError(''); setNotice('') }}>取消修改</button>}
              <button className="secondary-button" type="button" onClick={download} disabled={dirty || !!busy}><Icon name="download" />{busy === 'pdf' ? '正在生成 PDF…' : '下载 PDF'}</button>
            </div>
          </fieldset>
        </form>
      </section>
      <section className="resume-preview" aria-label="简历内容预览">
        <div className="preview-label">实时预览
          <button className="text-button" onClick={download} disabled={dirty || !!busy}><Icon name="download" />下载 PDF</button>
        </div>
        {dirty && <p className="muted">保存修改后即可下载最新版本。</p>}
        {error && preview && <RequestError message={error} />}
        <article className="paper">
          <header className="paper-header"><div><h2>{user.display_name}</h2><p>{draft.headline}</p><p>{draft.contact}</p></div></header>
          {draft.summary && <section className="paper-section"><h3>个人简介</h3><p>{draft.summary}</p></section>}
          {(draft.school || draft.major || draft.grade) && <section className="paper-section"><h3>教育背景</h3><p>{[draft.school,draft.major, draft.grade].filter(Boolean).join(' · ')}</p></section>}
          {!!skills.length && <section className="paper-section"><h3>技能</h3><p>{skills.join('、')}</p></section>}
          {!!draft.projects.length && <section className="paper-section"><h3>项目经历</h3>
            {draft.projects.map((project, index) => <div className="paper-project" key={index}><strong>{project.name}</strong><p>{project.detail}</p></div>)}
          </section>}
          {extraKeys.map(k=>draft[k]&&<section className="paper-section" key={k}><h3>{sections[k]}</h3><p>{draft[k]}</p></section>)}
        </article>
      </section>
    </div>
    <section className="panel create-panel resume-share">
      {draft.contact&&<p className="muted">下载的 PDF 将包含你填写的联系方式。</p>}
      <div className="panel-header"><h2 className="section-title">教师授权</h2>{dirty ? <span className="muted">请先保存修改</span> : <Link className="text-button" to={'/app/interview?resume=' + resume.id}>用此简历练习面试 <Icon name="arrow" /></Link>}</div>
      {!resume.job_id && <p className="muted">请选择一个岗位生成简历，再将它授权给对应的教师。</p>}
      {resume.job_id && <>
        <p className="muted">确认简历后再分享。重新编辑会撤回旧版本的授权。撤回后，教师无法再次下载，已经下载的文件仍由对方保管。</p>
        {shareLoading && <p role="status" className="muted">正在读取可授权教师…</p>}
        {shareError&&<Link className="text-button" to="/app/profile">检查实习时间</Link>}
        <RequestError message={shareError} retry={() => setShareAttempt(shareAttempt + 1)} />
        {!shareLoading && !shareError && !teachers.length && !shares.length && <p className="muted">此岗位暂无可授权教师。</p>}
        {!!availableTeachers.length && <form className="inline-form" onSubmit={e => { e.preventDefault(); void changeShare('share', Number(teacherId)) }}>
          <label>选择教师<select value={teacherId} onChange={e => setTeacherId(e.target.value)} required disabled={!!busy || dirty || shareLoading}>
            <option value="">请选择</option>{availableTeachers.map(teacher => <option key={teacher.id} value={teacher.id}>{teacher.display_name}</option>)}
          </select></label>
          <button className="secondary-button" type="submit" disabled={!!busy || dirty || !availableTeachers.some(t=>String(t.id)===teacherId) || shareLoading}>确认授权</button>
        </form>}
        {shares.map(item => <div className="skill-line" key={item.teacher_id}>
          <span>{item.display_name} · 已授权{item.time_status==='closed'?'（岗位已关闭）':['unknown','ineligible'].includes(item.time_status||'')?'（时间条件未满足，暂停下载）':''}</span><button className="text-button" type="button" onClick={() => changeShare('revoke', item.teacher_id)} disabled={!!busy}>撤回授权</button>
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
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(params.has('job'))
  const [jobId, setJobId] = useState(params.get('job') || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const active = resumes?.find(resume => resume.id === Number(params.get('resume'))) ?? resumes?.[0]

  useEffect(() => {
    let mounted = true
    Promise.all([listResumes(), listStudentJobs()]).then(([items, positions]) => {
      if (mounted) { setResumes(items); setJobs(orderJobs(positions)) }
    }).catch(problem => { if (mounted) setError(errorMessage(problem)) })
    return () => { mounted = false }
  }, [attempt])

  const generate = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || editing) return
    setBusy(true)
    setError('')
    try {
      const job = jobs.find(item => item.id === Number(jobId))
      const resume = await generateResume(job?.id ?? null, job ? job.title.slice(0,150) + ' · 定制简历' : '求职简历')
      setCreating(false)
      setResumes(current => [resume, ...(current ?? [])])
      setParams({ resume: String(resume.id), ...(params.has('teacher') && jobId===params.get('job') ? {teacher:params.get('teacher')!}: {}) }, { replace: true })
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }

  return <div className="page">
    <header className="page-header"><div><h1>我的简历</h1><p className="muted">选择岗位生成初稿，编辑后可导出 PDF。</p></div><Link className="secondary-button" to="/app/profile">个人资料</Link></header>
    {!resumes && <PageState title={error ? '未能读取简历' : '正在读取简历和岗位'} description={error || undefined} loading={!error}
      action={error && <button className="secondary-button" onClick={() => { setError(''); setAttempt(attempt + 1) }}>重试</button>} />}
    {!!resumes?.length && <div className="resume-picker">
      <label className="existing-select">已保存的简历
        <select value={active?.id ?? ''} onChange={e => setParams({ resume: e.target.value }, { replace: true })} disabled={busy || editing}>
          {resumes.map(resume => <option key={resume.id} value={resume.id}>{resume.title} · {dateLabel(resume.updated_at)}</option>)}
        </select>
      </label>
      <button className={creating ? 'secondary-button' : 'primary-button'} aria-expanded={creating} disabled={busy || (editing && !creating)}
        onClick={() => { setCreating(!creating); setError('') }}><Icon name={creating ? 'close' : 'plus'} />{creating ? '收起' : '新建简历'}</button>
    </div>}
    {editing && <p className="edit-hint">请先保存修改，再切换或生成简历。</p>}
    {resumes && (!resumes.length || creating) && <section className="panel create-panel generate-panel">
      <form className="inline-form" onSubmit={generate}>
        <label>目标岗位<select value={jobId} onChange={e => setJobId(e.target.value)} disabled={busy}>
          <option value="">通用简历</option>{jobs.map(job => <option key={job.id} value={job.id}>{jobOption(job)}</option>)}
        </select></label>
        <button className="primary-button" type="submit" disabled={busy || editing}><Icon name="spark" />{busy ? '正在生成…' : 'AI 生成简历'}</button>
      </form>
      <RequestError message={error} />
    </section>}
    {resumes?.length === 0 && <PageState title="准备第一份简历" description="填写你的技能和项目经历，AI 会用这些资料生成初稿。"
      action={<Link className="text-button" to="/app/profile">完善个人资料 <Icon name="arrow" /></Link>} />}
    {active && <ResumeEditor key={active.id} resume={active} onDirty={setEditing} user={user} onSave={updated => setResumes(current => current?.map(item => item.id === updated.id ? updated : item))} />}
  </div>
}
