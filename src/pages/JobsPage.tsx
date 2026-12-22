import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import { companyName, jobKind, jobTitle, kindLabels, orderJobs } from '../lib/jobDisplay'
import { analyzeJob, type ApiUser } from '../lib/api'
import { errorMessage, getMatch, listStudentJobs, submitJob, skillLevels, type Match, type StudentJob } from '../lib/student'

const emptyJob = { title: '', company: '', location: '', description: '', source_url: '' }
const timeStatus = { unspecified: '企业未明确', eligible: '时间符合', ineligible: '时间不符合', unknown: '时间待确认' }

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
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('all')
  const term = query.trim().toLowerCase()
  const results = jobs?.filter(job => (kind === 'all' || jobKind(job) === kind) &&
    (!term || [jobTitle(job), companyName(job), job.location, ...(job.analysis?.required_skills ?? []),
      ...(job.analysis?.preferred_skills ?? [])].join(' ').toLowerCase().includes(term)))
  const selected = results?.find(job => job.id === Number(params.get('job'))) ?? results?.[0]

  useEffect(() => {
    let active = true
    listStudentJobs().then(result => { if (active) setJobs(orderJobs(result)) })
      .catch(problem => { if (active) setLoadError(errorMessage(problem)) })
    return () => { active = false }
  }, [attempt])

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    list.scrollTop = 0
    list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
  }, [query, kind, jobs?.length])

  useLayoutEffect(() => {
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
      setKind('all')
      setQuery('')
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

  const label = selected && jobKind(selected)
  const details = label === 'sample'
    ? selected?.description.replace('（岗位样例，用于产品演示，不代表当前在招。）', '')
    : selected?.description
  const summary = selected?.analysis?.summary
  return <div className="page jobs-page">
    <header className="page-header">
      <div className="job-title"><h1>岗位探索</h1>{jobs && <span className="muted" role="status">{results?.length} 个岗位</span>}</div>
      <div className="search-tools">
        <label className="search"><Icon name="search" /><input type="search" aria-label="搜索岗位、企业、城市或技能" placeholder="岗位、企业、城市或技能" disabled={busy || adding} value={query}
          onChange={e => { setQuery(e.target.value); setError('') }} /></label>
        <select aria-label="岗位来源" value={kind} disabled={busy || adding} onChange={e => { setKind(e.target.value); setError('') }}>
          <option value="all">全部来源</option>{Object.entries(kindLabels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <button className={adding ? 'secondary-button' : 'primary-button'} disabled={busy || !jobs} onClick={() => { setAdding(!adding); setError('') }}>
        <Icon name={adding ? 'close' : 'plus'} />{adding ? '收起录入' : '录入岗位'}
      </button>
    </header>
    {!jobs && !adding && <PageState title={loadError ? '未能读取岗位' : '正在读取岗位'} description={loadError || undefined} loading={!loadError}
      action={loadError && <button className="secondary-button" onClick={() => { setLoadError(''); setAttempt(attempt + 1) }}>重试</button>} />}
    {jobs?.length === 0 && !adding && <PageState title="还没有岗位" description="录入招聘描述后，系统会分析岗位需要的技能和时间。" />}
    {!!jobs?.length && !results?.length && !adding && <PageState title="没有符合条件的岗位" description="试试其他关键词或更换岗位来源。"
      action={<button className="secondary-button" onClick={() => { setQuery(''); setKind('all') }}>清空筛选</button>} />}
    {(selected || adding) && <div className="jobs-layout">
      <section className="panel job-browser" ref={listRef} aria-label="岗位列表" tabIndex={0}>
        {!results?.length && <p className="muted job-list-state">{!jobs ? (loadError || '正在读取岗位…') : '当前列表为空。'}</p>}
        {results?.map(job => <button key={job.id} className={'job-card ' + (!adding && selected?.id === job.id ? 'selected' : '')} aria-pressed={!adding && selected?.id === job.id}
          disabled={busy} onClick={() => {
            setError('')
            setAdding(false)
            setParams({ job: String(job.id) }, { replace: true })
            detailRef.current?.scrollTo({ top: 0, behavior: 'auto' })
          }}>
          <span className={'company-logo tone-' + job.id % 5} aria-hidden="true">{Array.from(companyName(job))[0] || '岗'}</span>
          <span className="job-main">
            <strong>{jobTitle(job)}</strong>
            <span className="muted">{[companyName(job), job.location].filter(Boolean).join(' · ')}</span>
          </span>
          <span className={'data-badge ' + jobKind(job)}>{kindLabels[jobKind(job)]}</span>
          {!!job.analysis?.required_skills?.length && <span className="tag-row">{job.analysis.required_skills.slice(0, 3).map(skill => <span key={skill}>{skill}</span>)}</span>}
        </button>)}
      </section>
      <section className="panel job-detail" ref={detailRef} aria-label={adding ? '录入岗位' : '岗位详情'} tabIndex={0}>
        {adding ? <>
          <h2 className="section-title job-form-title">新的招聘岗位</h2>
          <form className="form-stack" onSubmit={create}>
            <fieldset disabled={busy} className="form-stack unstyled-fieldset">
              <div className="form-grid">
                <label>岗位名称<input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} maxLength={160} required /></label>
                <label>企业<input value={draft.company} onChange={e => setDraft({ ...draft, company: e.target.value })} maxLength={160} placeholder="选填" /></label>
                <label>工作地点<input value={draft.location} onChange={e => setDraft({ ...draft, location: e.target.value })} maxLength={160} placeholder="选填" /></label>
                <label>招聘信息链接<input type="url" value={draft.source_url} onChange={e => setDraft({ ...draft, source_url: e.target.value })} maxLength={1024} placeholder="选填" /></label>
              </div>
              <label>岗位描述 <small>还可填 {12000-draft.description.length} 字</small><textarea value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} required minLength={10} maxLength={12000} rows={5} placeholder="请提供岗位职责、技能和实习时间等原始要求。" /></label>
              <RequestError message={error} />
              <div><button className="primary-button" disabled={busy} type="submit">{busy ? '正在保存和分析…' : '保存并分析岗位'}</button></div>
            </fieldset>
          </form>
        </> : selected && <>
          <div className="detail-top">
            <div>
              <div className="source-line"><span className={'data-badge ' + label}>{label && kindLabels[label]}</span>
                {label === 'sample' ? '仅供练习，不代表当前在招' : [selected.source_name, selected.source_date].filter(Boolean).join(' · ')}
              </div>
              <h2 aria-live="polite">{jobTitle(selected)}</h2>
              <p className="muted">{companyName(selected)}</p>
            </div>
            {match?.score != null && <div className="detail-match">
              <strong style={{ background: 'conic-gradient(var(--blue) ' + match.score + '%, #e8eff9 0)' }}><span>{match.score}%</span></strong>岗位匹配度
            </div>}
          </div>
          <div className="detail-meta">
            <span><Icon name="pin" />{selected.location || '地点待确认'}</span>
            <span><Icon name="calendar" />{selected.analysis?.days_per_week ? '每周至少 ' + selected.analysis.days_per_week + ' 天' : '每周天数未明确'}</span>
            <span><Icon name="clock" />{selected.analysis?.minimum_months ? '至少 ' + selected.analysis.minimum_months + ' 个月' : '实习周期未明确'}</span>
          </div>
          {selected.analysis?.responsibilities && <><h3>核心职责</h3><p>{selected.analysis.responsibilities}</p></>}
          <h3>岗位描述</h3>
          <p className="readable-text">{details}</p>
          {sourceUrl && <a href={sourceUrl} target="_blank" rel="noreferrer" className="text-button">查看招聘来源 <Icon name="external" size={15} /></a>}
          {!available && <p className="muted analysis-message">{selected.analysis_error || '这个岗位尚未分析。'}</p>}
          <RequestError message={error || matchError} />
          {available && <>
            <div className="job-criteria"><p>学历专业　{selected.analysis.education || '未提供'}</p><p>项目经验　{selected.analysis.experience || '未提供'}</p></div>
            {!!selected.analysis.evidence?.length && <details className="explain"><summary>查看原文依据</summary>{selected.analysis.evidence.map((v,i)=><p key={i}>{v}</p>)}</details>}
            {selected.analysis.advice && <p className="muted">AI 学习建议 · {selected.analysis.advice}</p>}
            <h3>技能要求</h3>
            {summary && !details?.includes(summary) && <p className="muted">{summary}</p>}
            {selected.analysis.required_skills?.length ? <div className="tag-row requirements" aria-label="必备技能，打勾表示已匹配">
              {selected.analysis.required_skills.map(skill => <span key={skill} className={match?.matched_skills.includes(skill) ? 'matched' : ''}>
                {match?.matched_skills.includes(skill) && <Icon name="check" size={15} />}{skill}
              </span>)}
            </div> : <p className="muted">未提取到必备技能。</p>}
            {!!selected.analysis.preferred_skills?.length && <p className="muted">加分项 {selected.analysis.preferred_skills.join('、')}</p>}
            {match && <section className="match-result">
              <div className="panel-header"><h3><Icon name="spark" />匹配分析</h3><span className={match.time_status}>{timeStatus[match.time_status]}</span></div>
              {match.time_reasons.map(reason => <p key={reason}>{reason}</p>)}
              {!!match.missing_skills.length && <p>待补充技能 · {match.missing_skills.join('、')}</p>}
              <p>{match.learning_suggestion}</p>
              {!!match.breakdown?.length && <details className="explain"><summary>能力差距与评分依据</summary>
                <p>必备技能按掌握程度计 {selected.analysis.preferred_skills?.length ? 75 : 85}%，项目中提到相关技能计 15%{selected.analysis.preferred_skills?.length ? '，加分项计 10%' : ''}。时间单独判断。</p>
                {match.breakdown.map(row=><div key={row.skill} className="skill-meter"><strong>{row.skill}</strong>
                  <progress max={row.target} value={Math.min(row.level,row.target)}/>
                  <span>{skillLevels[row.level-1]||'未填写'} → {skillLevels[row.target-1]}{row.explicit?'':'（参考）'}{row.project?' · 有项目记录':''}</span></div>)}
                {!!match.bonus?.length && <p>加分技能 · {match.bonus.join('、')}</p>}
              </details>}
              <Link className="text-button" to="/app/profile">更新技能和实习时间 <Icon name="arrow" size={16}/></Link>
            </section>}
            {user.role === 'student' && !match && !matchError && <p className="muted" role="status">正在计算匹配结果…</p>}
          </>}
          <div className="header-actions wrapping-actions">
            {selected.created_by === user.id && <button className="secondary-button" disabled={busy} onClick={analyze}>{busy ? '正在分析…' : available ? '重新分析' : '分析岗位'}</button>}
            {user.role === 'student' && <Link className="primary-button" to={'/app/resume?job=' + selected.id}>制作岗位简历 <Icon name="arrow" /></Link>}
            {user.role === 'teacher' && <Link className="primary-button" to={'/app/teacher?job=' + selected.id}>查看推荐 <Icon name="arrow" /></Link>}
          </div>
        </>}
      </section>
    </div>}
  </div>
}
