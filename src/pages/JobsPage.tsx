import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import { analyzeJob, type ApiUser } from '../lib/api'
import { errorMessage, getMatch, listStudentJobs, submitJob, type Match, type StudentJob } from '../lib/student'

const emptyJob = { title: '', company: '', location: '', description: '', source_url: '' }
const timeStatus = { eligible: '时间符合', ineligible: '时间不符合', unknown: '时间待确认' }

export function JobsPage() {
  const user = useOutletContext<ApiUser>()
  const [params, setParams] = useSearchParams()
  const listRef = useRef<HTMLElement | null>(null)
  const detailRef = useRef<HTMLElement | null>(null)
  const [jobs, setJobs] = useState<StudentJob[]>()
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [matchError, setMatchError] = useState('')
  const [match, setMatch] = useState<Match>()
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState(emptyJob)
  const [attempt, setAttempt] = useState(0)
  const selected = jobs?.find(job => job.id === Number(params.get('job'))) ?? jobs?.[0]

  useEffect(() => {
    let active = true
    listStudentJobs().then(result => { if (active) setJobs(result) })
      .catch(problem => { if (active) setLoadError(errorMessage(problem)) })
    return () => { active = false }
  }, [attempt])

  useEffect(() => {
    setMatch(undefined)
    setMatchError('')
    if (!selected || user.role !== 'student' || !Object.keys(selected.analysis ?? {}).length) return
    let active = true
    getMatch(selected.id).then(result => { if (active) setMatch(result) })
      .catch(problem => { if (active) setMatchError(errorMessage(problem)) })
    return () => { active = false }
  }, [selected, user.role])

  useLayoutEffect(() => {
    detailRef.current?.scrollTo({ top: 0, behavior: 'auto' })
  }, [selected?.id, adding])

  const create = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const job = await submitJob({ title: draft.title.trim(), company: draft.company.trim(), description: draft.description.trim(), location: draft.location.trim(), source_url: draft.source_url.trim() })
      setJobs(current => [job, ...(current ?? [])])
      setParams({ job: String(job.id) }, { replace: true })
      setDraft(emptyJob)
      setAdding(false)
      listRef.current?.scrollTo({ top: 0, behavior: 'auto' })
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }

  const analyze = async () => {
    if (!selected || busy) return
    setBusy(true)
    setError('')
    try {
      const analysis = await analyzeJob(selected.id)
      setJobs(current => current?.map(job => job.id === selected.id ? { ...job, analysis, analysis_error: undefined } : job))
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }

  const available = selected && Object.keys(selected.analysis ?? {}).length > 0
  const sourceUrl = selected?.source_url?.startsWith('https://') || selected?.source_url?.startsWith('http://') ? selected.source_url : undefined

  return <div className="page jobs-page">
    <header className="page-header">
      <div><h1>岗位探索</h1><p className="muted">了解用人要求和你的准备情况。</p></div>
      <button className="primary-button" disabled={busy} onClick={() => { setAdding(!adding); setError('') }}><Icon name="plus" />{adding ? '收起录入' : '录入岗位'}</button>
    </header>
    {!jobs && !adding && <PageState title={loadError ? '未能读取岗位' : '正在读取岗位'} description={loadError || undefined} loading={!loadError}
      action={loadError && <button className="secondary-button" onClick={() => { setLoadError(''); setAttempt(attempt + 1) }}>重试</button>} />}
    {jobs?.length === 0 && !adding && <PageState title="还没有岗位" description="录入招聘描述后，系统会分析岗位需要的技能和时间。" />}
    {(selected || adding) && <div className="jobs-layout">
      <section className="panel job-browser" ref={listRef} aria-label="岗位列表" tabIndex={0}>
        {!jobs?.length && <p className="muted job-list-state">{!jobs ? (loadError || '正在读取岗位…') : '还没有岗位，可在录入区添加。'}</p>}
        {jobs?.map(job => <button key={job.id} className={'job-card ' + (!adding && selected?.id === job.id ? 'selected' : '')} aria-pressed={!adding && selected?.id === job.id}
          disabled={busy} onClick={() => {
            setError('')
            setAdding(false)
            setParams({ job: String(job.id) }, { replace: true })
            detailRef.current?.scrollTo({ top: 0, behavior: 'auto' })
          }}>
          <div className="job-card-top"><div className="company-logo" aria-hidden="true">{job.company.slice(0, 1) || '岗'}</div></div>
          <strong>{job.title}</strong>
          {(job.company || job.location) && <span className="muted">{[job.company, job.location].filter(Boolean).join(' · ')}</span>}
          <span className={job.data_kind === 'public' ? 'data-badge public' : 'data-badge'}>{job.data_kind === 'public' ? '公开岗位' : job.data_kind === 'demo_template' ? '岗位样例' : '自录岗位'}</span>
          {!!job.analysis?.required_skills?.length && <div className="tag-row">{job.analysis.required_skills.slice(0, 4).map(skill => <span key={skill}>{skill}</span>)}</div>}
        </button>)}
      </section>
      <section className="panel job-detail" ref={detailRef} aria-label={adding ? '录入岗位' : '岗位详情'} tabIndex={0}>
        {adding ? <>
          <h2 className="section-title job-form-title">新的招聘岗位</h2>
          <form className="form-stack" onSubmit={create}>
            <fieldset disabled={busy} className="form-stack unstyled-fieldset">
              <div className="form-grid">
                <label>岗位名称<input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} maxLength={160} required /></label>
                <label>企业<input value={draft.company} onChange={e => setDraft({ ...draft, company: e.target.value })} maxLength={120} placeholder="选填" /></label>
                <label>工作地点<input value={draft.location} onChange={e => setDraft({ ...draft, location: e.target.value })} maxLength={100} placeholder="选填" /></label>
                <label>招聘信息链接<input type="url" value={draft.source_url} onChange={e => setDraft({ ...draft, source_url: e.target.value })} maxLength={500} placeholder="选填" /></label>
              </div>
              <label>岗位描述<textarea value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} required minLength={10} maxLength={20000} rows={5} placeholder="请提供岗位职责、技能和实习时间等原始要求。" /></label>
              <RequestError message={error} />
              <div><button className="primary-button" disabled={busy} type="submit">{busy ? '正在保存和分析…' : '保存并分析岗位'}</button></div>
            </fieldset>
          </form>
        </> : selected && <>
          <div className="detail-top">
            <div><h2>{selected.title}</h2><p className="muted">{[selected.company, selected.location].filter(Boolean).join(' · ')}</p><span className={selected.data_kind === 'public' ? 'data-badge public' : 'data-badge'}>{selected.data_kind === 'public' ? '公开招聘信息' : selected.data_kind === 'demo_template' ? '行业岗位样例，用于演示' : '用户录入岗位'}</span></div>
            {match?.score != null && <div className="detail-match"><strong>{match.score}%</strong><span>技能匹配度</span></div>}
          </div>
          <p className="detail-description readable-text">{selected.description}</p>
          {sourceUrl && <p><a href={sourceUrl} target="_blank" rel="noreferrer" className="text-button">查看招聘来源 <Icon name="arrow" /></a></p>}
          <div className="detail-meta">
            <div><span>每周实习时间</span><strong>{selected.analysis?.days_per_week ? '至少 ' + selected.analysis.days_per_week + ' 天' : '未明确'}</strong></div>
            <div><span>实习周期</span><strong>{selected.analysis?.minimum_months ? '至少 ' + selected.analysis.minimum_months + ' 个月' : '未明确'}</strong></div>
          </div>
          {!available && <p className="muted analysis-message">{selected.analysis_error || '这个岗位尚未分析。'}</p>}
          <RequestError message={error || matchError} />
          <div className="skill-section">
            {available && <>
              <h3 className="section-title small-title">技能要求</h3>
              {selected.analysis.summary && <p className="muted">{selected.analysis.summary}</p>}
              {selected.analysis.required_skills?.length ? selected.analysis.required_skills.map(skill => <div className="skill-line" key={skill}><span>{skill}</span><span className="muted">必备</span></div>) : <p className="muted">未提取到必备技能。</p>}
              {!!selected.analysis.preferred_skills?.length && <p className="muted">加分项 {selected.analysis.preferred_skills.join('、')}</p>}
              {match && <div className="match-result">
                <strong>{timeStatus[match.time_status]}</strong>
                {!!match.time_reasons.length && <ul>{match.time_reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
                {!!match.matched_skills.length && <p>已匹配 {match.matched_skills.join('、')}</p>}
                {!!match.missing_skills.length && <p>有待补足 {match.missing_skills.join('、')}</p>}
                <p className="muted">{match.learning_suggestion}</p>
                <Link className="text-button" to="/app/profile">更新技能和可实习时间</Link>
              </div>}
              {user.role === 'student' && !match && !matchError && <p className="muted" role="status">正在计算匹配结果…</p>}
            </>}
          </div>
          <div className="header-actions wrapping-actions">
            {!available && <button className="secondary-button" disabled={busy} onClick={analyze}>{busy ? '正在分析…' : '分析岗位'}</button>}
            {user.role === 'student' && <Link className="primary-button" to={'/app/resume?job=' + selected.id}>制作岗位简历 <Icon name="arrow" /></Link>}
            {user.role === 'teacher' && <Link className="primary-button" to={'/app/teacher?job=' + selected.id}>查看推荐 <Icon name="arrow" /></Link>}
          </div>
        </>}
      </section>
    </div>}
  </div>
}
