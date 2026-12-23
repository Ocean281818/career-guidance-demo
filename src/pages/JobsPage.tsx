import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import { companyName, earlyCareer, jobKind, jobTitle, kindLabels, orderJobs, verificationLabel, verificationStatus } from '../lib/jobDisplay'
import { analyzeJob, apiFetch, type ApiUser } from '../lib/api'
import { errorMessage, getMatch, listStudentJobs, submitJob, skillLevels, type Match, type StudentJob } from '../lib/student'

const emptyJob = { title: '', company: '', location: '', description: '', source_url: '',salary:'',deadline:'' }
const timeStatus = { unspecified: '企业未明确', eligible: '时间符合', ineligible: '时间不符合', unknown: '时间待确认' }
const isCompact = () => window.matchMedia('(max-width: 760px)').matches
const filterNames = ['q', 'kind', 'city', 'verification'] as const

export function JobsPage() {
  const user = useOutletContext<ApiUser>()
  const navigate=useNavigate()
  const [editing,setEditing]=useState<StudentJob>()
  const [compare,pin]=useState<StudentJob>()
  const [notice,tell]=useState('')
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const listRef = useRef<HTMLElement | null>(null)
  const detailRef = useRef<HTMLElement | null>(null)
  const listPosition = useRef(0)
  const returnToJob = useRef<number | null>(null)
  const focusDetail = useRef(false)
  const [jobs, setJobs] = useState<StudentJob[]>()
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [matchError, setMatchError] = useState('')
  const [match, setMatch] = useState<Match>()
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState(emptyJob)
  const [attempt, setAttempt] = useState(0)
  const query = params.get('q') ?? ''
  const kind = params.get('kind') ?? 'all'
  const city = params.get('city') ?? 'all'
  const verification = params.get('verification') ?? 'all'
  const jobParam = params.get('job')
  const detailView = adding || jobParam !== null
  const filterCount = [kind, city, verification].filter(value => value !== 'all').length
  const [showFilters, setShowFilters] = useState(false)
  const term = query.trim().toLowerCase()
  const cities=[...new Set(jobs?.flatMap(job=>job.location.split(/[\/／、,，]/).map(item=>item.trim()).filter(Boolean))??[])].sort((a,b)=>a.localeCompare(b,'zh-CN'))
  const results = jobs?.filter(job => (kind === 'all' || (kind==='saved'&&job.saved) || (kind==='closed'&&(job.archived||job.expired)) || (kind==='intern'&&earlyCareer(job)) || jobKind(job) === kind) &&
    (city==='all'||job.location.toLowerCase().includes(city.toLowerCase())) &&
    (verification==='all'||verificationStatus(job)===verification) &&
    (!term || [jobTitle(job), companyName(job), job.location, ...(job.analysis?.required_skills ?? []),
      ...(job.analysis?.preferred_skills ?? [])].join(' ').toLowerCase().includes(term)))
  const selected = jobParam === null ? results?.[0] : jobs?.find(job => job.id === Number(jobParam))

  useEffect(() => {
    let active = true
    listStudentJobs().then(result => { if (active) setJobs(orderJobs(result)) })
      .catch(problem => { if (active) setLoadError(errorMessage(problem)) })
    return () => { active = false }
  }, [attempt])

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    if (isCompact() && detailView) return
    list.scrollTop = listPosition.current
    if (returnToJob.current !== null) {
      list.querySelector<HTMLButtonElement>('[data-job-id="' + returnToJob.current + '"]')?.focus({preventScroll:true})
      returnToJob.current = null
    }
  }, [detailView, query, kind, city, verification, jobs?.length])

  const changeFilters = (name?: typeof filterNames[number], value?: string) => {
    const next = new URLSearchParams(params)
    next.delete('job')
    if (name && value && (name === 'q' || value !== 'all')) next.set(name, value)
    else for (const key of name ? [name] : filterNames) next.delete(key)
    listPosition.current = 0
    returnToJob.current = null
    if (listRef.current) listRef.current.scrollTop = 0
    setError('')
    setParams(next, {replace:true})
  }

  const selectJob = (id: number) => {
    const compact = isCompact()
    listPosition.current = listRef.current?.scrollTop ?? 0
    returnToJob.current = compact ? id : null
    focusDetail.current = compact
    setEditing(undefined)
    setAdding(false)
    const next = new URLSearchParams(params)
    next.set('job', String(id))
    setParams(next, {replace: !compact || detailView, state: compact ? {openedJobFromList:true} : null})
    detailRef.current?.scrollTo({top:0,behavior:'auto'})
  }

  const returnToList = () => {
    setError('')
    setAdding(false)
    setEditing(undefined)
    if (location.state?.openedJobFromList && jobParam !== null) {
      navigate(-1)
      return
    }
    const next = new URLSearchParams(params)
    next.delete('job')
    setParams(next, {replace:true})
  }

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
    if (focusDetail.current && isCompact()) {
      detailRef.current?.focus({preventScroll:true})
      focusDetail.current = false
    }
    tell('')
  }, [selected?.id, detailView, adding])

  const create = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if(editing&&editing.data_kind==='user'&&['title','company','description','location'].some(k=>draft[k as keyof typeof draft]!==editing[k as keyof StudentJob])&&!confirm('修改岗位内容后需要重新分析。已有简历、邀请或目标关联时，请新建岗位。确认保存？'))return
      const job = editing?await apiFetch<StudentJob>('/jobs/'+editing.id,{method:'PUT',body:JSON.stringify({...draft,revision:editing.revision})}):await submitJob({ salary:draft.salary,deadline:draft.deadline,title: draft.title.trim(), company: draft.company.trim(), description: draft.description.trim(), location: draft.location.trim(), source_url: draft.source_url.trim() })
      setJobs(current => [job, ...(current ?? []).filter(x=>x.id!==job.id)])
      setEditing(undefined)
      if (editing) setParams(next => { next.set('job', String(job.id)); return next }, {replace:true, state:location.state})
      else {
        listPosition.current = 0
        returnToJob.current = job.id
        setParams({job:String(job.id)}, {replace:true})
      }
      focusDetail.current = isCompact()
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

  const run=async(fn:()=>Promise<void>)=>{
    if(busy)return
    setBusy(true);setError('');tell('')
    try{await fn()}catch(e){tell('');setError(errorMessage(e))}finally{setBusy(false)}
  }
  const preset=editing&&editing.data_kind!=='user'
  const manage=selected&&(selected.created_by===user.id||user.role==='admin')
  const available = selected && Object.keys(selected.analysis ?? {}).length > 0
  const sourceUrl = selected?.source_url?.startsWith('https://') || selected?.source_url?.startsWith('http://') ? selected.source_url : undefined

  const label = selected && jobKind(selected)
  const details = label === 'sample'
    ? selected?.description.replace('（岗位样例，用于产品演示，不代表当前在招。）', '')
    : selected?.description
  const summary = selected?.analysis?.summary
  return <div className={'page jobs-page' + (detailView ? ' jobs-show-detail' : '')}>
    <header className="page-header">
      <div className="job-title"><h1>岗位探索</h1>{jobs && <span className="muted" role="status">{results?.length} 个岗位</span>}</div>
      <div className="search-tools">
        <label className="search"><Icon name="search" /><input type="search" aria-label="搜索岗位、企业、城市或技能" placeholder="岗位、企业、城市或技能" disabled={busy || adding} value={query}
          onChange={e => changeFilters('q',e.target.value)} /></label>
        <Link className="secondary-button jobs-sources-link" to="/app/jobs/sources">招聘渠道</Link>
        <button type="button" className="secondary-button jobs-filter-toggle" aria-expanded={showFilters}
          aria-controls="jobs-filter-panel" disabled={busy || adding} onClick={()=>setShowFilters(value=>!value)}>
          筛选{filterCount > 0 ? ' · ' + filterCount : ''}
        </button>
      </div>
      <div id="jobs-filter-panel" className={'jobs-filter-panel'+(showFilters?' open':'')} aria-label="岗位筛选">
        <label>岗位范围<select value={kind} disabled={busy || adding} onChange={e=>changeFilters('kind',e.target.value)}>
          <option value="all">全部岗位</option><option value="intern">实习与应届</option>{user.role==='student'&&<option value="saved">我的收藏</option>}{user.role==='admin'&&<option value="closed">下架或到期</option>}{Object.entries(kindLabels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>城市<select value={city} disabled={busy||adding} onChange={e=>changeFilters('city',e.target.value)}><option value="all">全部城市</option>{cities.map(item=><option key={item} value={item}>{item}</option>)}</select></label>
        <label>招聘状态<select value={verification} disabled={busy||adding} onChange={e=>changeFilters('verification',e.target.value)}><option value="all">全部状态</option>{Object.entries(verificationLabel).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <button type="button" className="text-button jobs-clear-filters" disabled={busy || adding || (!query && filterCount===0)}
          onClick={()=>changeFilters()}>清空筛选</button>
      </div>
      <button className={'jobs-entry ' + (adding ? 'secondary-button' : 'primary-button')} disabled={busy || !jobs} onClick={() => {
        if (!adding && isCompact()) {
          listPosition.current = listRef.current?.scrollTop ?? 0
          focusDetail.current = true
        }
        setEditing(undefined); setDraft(emptyJob);setAdding(!adding); setError('')
      }}>
        <Icon name={adding ? 'close' : 'plus'} />{adding ? '收起录入' : '录入岗位'}
      </button>
    </header>
    {!jobs && !adding && <PageState title={loadError ? '未能读取岗位' : '正在读取岗位'} description={loadError || undefined} loading={!loadError}
      action={(loadError || detailView) && <div className="header-actions">
        {loadError && <button className="secondary-button" onClick={() => { setLoadError(''); setAttempt(attempt + 1) }}>重试</button>}
        {detailView && <button className="secondary-button" onClick={returnToList}>返回岗位列表</button>}
      </div>} />}
    {jobs?.length === 0 && !detailView && <PageState title="还没有岗位" description="录入招聘描述后，系统会分析岗位需要的技能和时间。" />}
    {!!jobs?.length && !results?.length && !detailView && <PageState title="没有符合条件的岗位" description="试试其他关键词或更换筛选条件。"
      action={<button className="secondary-button" onClick={()=>changeFilters()}>清空筛选</button>} />}
    {(selected || adding || (jobs && jobParam !== null)) && <div className="jobs-layout">
      <section className="panel job-browser" ref={listRef} aria-label="岗位列表" tabIndex={0}>
        {!results?.length && <p className="muted job-list-state">{!jobs ? (loadError || '正在读取岗位…') : '当前列表为空。'}</p>}
        {compare && <p className="notice jobs-compare-selection">已选 {jobTitle(compare)}，请选择另一份岗位。
          <button className="text-button" onClick={()=>pin(undefined)}>取消对比</button>
        </p>}
        {results?.map(job => <button key={job.id} data-job-id={job.id}
          className={'job-card ' + (!adding && selected?.id === job.id ? 'selected' : '')} aria-pressed={!adding && selected?.id === job.id}
          disabled={busy} onClick={() => {
            setError('')
            selectJob(job.id)
          }}>
          <span className={'company-logo tone-' + job.id % 5} aria-hidden="true">{Array.from(companyName(job))[0] || '岗'}</span>
          <span className="job-main">
            <strong>{job.archived?'[已下架] ':job.expired?'[已到期] ':job.saved?'★ ':''}{jobTitle(job)}</strong>
            <span className="muted">{[companyName(job), job.location].filter(Boolean).join(' · ')}</span>
          </span>
          <span className="job-card-badges">
            <span className={'data-badge ' + jobKind(job)}>{kindLabels[jobKind(job)]}</span>
            {jobKind(job)!=='sample' && <span className={'verification-badge verification-' + verificationStatus(job)}>
              {verificationLabel[verificationStatus(job)]}
            </span>}
          </span>
          {!!job.analysis?.required_skills?.length && <span className="tag-row">{job.analysis.required_skills.slice(0, 3).map(skill => <span key={skill}>{skill}</span>)}</span>}
        </button>)}
      </section>
      <section className="panel job-detail" ref={detailRef} aria-label={adding ? '录入岗位' : '岗位详情'} tabIndex={detailView ? -1 : 0}>
        {detailView && <button type="button" className="mobile-job-back text-button" disabled={busy} onClick={returnToList}>← 返回岗位列表</button>}
        {adding ? <>
          <h2 className="section-title job-form-title">{editing?'修改岗位':'新的招聘岗位'}</h2>
          {preset&&<p className="muted">预置岗位保留来源快照，可补充薪资及截止日期。</p>}
          <form className="form-stack" onSubmit={create}>
            <fieldset disabled={busy} className="form-stack unstyled-fieldset">
              <div className="form-grid">
                <label>岗位名称<input readOnly={preset} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} maxLength={160} required /></label>
                <label>企业<input readOnly={preset} value={draft.company} onChange={e => setDraft({ ...draft, company: e.target.value })} maxLength={160} placeholder="选填" /></label>
                <label>工作地点<input readOnly={preset} value={draft.location} onChange={e => setDraft({ ...draft, location: e.target.value })} maxLength={160} placeholder="选填" /></label>
                <label>招聘信息链接<input readOnly={preset} type="url" value={draft.source_url} onChange={e => setDraft({ ...draft, source_url: e.target.value })} maxLength={1024} placeholder="选填" /></label>
                <label>薪资范围<input maxLength={100} placeholder="选填，注明计薪周期" value={draft.salary} onChange={e=>setDraft({...draft,salary:e.target.value})}/></label>
                <label>截止日期<input type="date" value={draft.deadline} onChange={e=>setDraft({...draft,deadline:e.target.value})}/></label>
              </div>
              <label>岗位描述 <small>还可填 {12000-draft.description.length} 字</small><textarea readOnly={preset} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} required minLength={10} maxLength={12000} rows={5} placeholder="请提供岗位职责、技能和实习时间等原始要求。" /></label>
              <RequestError message={error} />
              <div><button className="primary-button" disabled={busy} type="submit">{busy ? '正在保存和分析…' : editing?'保存修改':'保存并分析岗位'}</button></div>
            </fieldset>
          </form>
        </> : !selected ? <PageState title="没有找到这个岗位" description="该岗位可能已下架或链接已失效。"
          action={<button className="secondary-button" onClick={returnToList}>浏览其他岗位</button>} /> : <>
          <div className="detail-top">
            <div>
              <div className="source-line"><span className={'data-badge ' + label}>{label && kindLabels[label]}</span><span className={'verification-badge verification-'+verificationStatus(selected)}>{verificationLabel[verificationStatus(selected)]}</span>
                {label === 'sample' ? '仅供练习，不代表当前在招' : [selected.source_name, selected.source_date, selected.verified_at&&'核验于 '+selected.verified_at].filter(Boolean).join(' · ')}
              </div>
              <h2 aria-live="polite">{jobTitle(selected)}</h2>
              <p className="muted">{companyName(selected)}</p>
            </div>
            {match?.score != null && !match.has_profile&&<span className="round-pill">待自评</span>}
            {match?.score != null && match.has_profile && <div className="detail-match">
              <strong style={{ background: 'conic-gradient(var(--blue) ' + match.score + '%, #e8eff9 0)' }}><span>{match.score}%</span></strong>岗位匹配度
            </div>}
          </div>
          <div className="detail-meta">
            <span><Icon name="pin" />{selected.location || '地点待确认'}</span>
            {(earlyCareer(selected)||label!=='public'||selected.analysis?.days_per_week||selected.analysis?.minimum_months)?<><span><Icon name="calendar" />{selected.analysis?.days_per_week ? '每周至少 ' + selected.analysis.days_per_week + ' 天' : '每周天数未明确'}</span>
            <span><Icon name="clock" />{selected.analysis?.minimum_months ? '至少 ' + selected.analysis.minimum_months + ' 个月' : '实习周期未明确'}</span></>:<span>职业方向参考</span>}
          </div>
          <div className="job-actions">
            {selected.archived?<span className="tag-yellow">已下架</span>:selected.expired?<span className="tag-yellow">已到期</span>:null}
            {user.role==='admin'&&selected.data_kind!=='demo_template'&&<label className="job-verification-field">人工核验状态
              <select value={verificationStatus(selected)} disabled={busy} onChange={event=>{
                const status = event.target.value
                if (status==='open' && !confirm('已查看招聘原页，确认岗位当前仍在招聘？')) return
                if (status==='expired' && !confirm('确定将岗位标为可能过期？该状态会暂停相关人才推荐。')) return
                void run(async()=>{
                  const updated=await apiFetch<StudentJob>('/jobs/'+selected.id+'/verification',{
                    method:'PUT',body:JSON.stringify({status,revision:selected.revision})
                  })
                  setJobs(list=>list?.map(job=>job.id===updated.id?updated:job))
                  tell('核验状态已更新')
                })
              }}>
                {Object.entries(verificationLabel).map(([key,name])=><option key={key} value={key}>{name}</option>)}
              </select>
            </label>}
            {selected.salary&&<strong>{selected.salary}</strong>}{selected.deadline&&<span>截止 {selected.deadline}</span>}
            {user.role==='student'&&<>
              <button className="text-button" disabled={busy} onClick={()=>run(async()=>{
                await apiFetch('/jobs/'+selected.id+'/save?saved='+!selected.saved,{method:'PUT'})
                setJobs(list=>list?.map(j=>j.id===selected.id?{...j,saved:!j.saved}:j))
              })}>{selected.saved?'取消收藏':'收藏岗位'}</button>
              <button className="text-button" disabled={busy} onClick={()=>pin(compare?undefined:selected)}>{compare?'结束对比':'对比岗位'}</button>
              {!!selected.analysis?.required_skills?.length&&<button className="primary-button" disabled={busy} onClick={()=>run(async()=>{
                await apiFetch('/target/'+selected.id,{method:'PUT'});navigate('/app/growth')
              })}>设为职业目标 <Icon name="arrow"/></button>}
            </>}
            {manage&&<button className="text-button" disabled={busy} onClick={()=>{
              setDraft({...emptyJob,...selected,source_url:selected.source_url||'',salary:selected.salary||'',deadline:selected.deadline||''});setEditing(selected);setAdding(true)
            }}>编辑岗位</button>}
            {user.role==='admin'&&<button className="text-button" disabled={busy} onClick={()=>run(async()=>{
              if(!confirm(selected.archived?'恢复展示该岗位？':'下架会暂停相关简历下载和邀请，确认下架？'))return
              const updated=await apiFetch<StudentJob>('/jobs/'+selected.id+'/archive?archived='+!selected.archived,{method:'PUT'})
              setJobs(list=>list?.map(j=>j.id===updated.id?updated:j))
            })}>{selected.archived?'恢复上架':'下架'}</button>}
          </div>
          {compare&&(compare.id===selected.id?<p className="notice">已选中此岗位，请在列表选择另一份岗位进行对比。</p>:<div className="job-compare">{[compare,selected].map(j=><div key={j.id}><strong>{jobTitle(j)}</strong><p>{companyName(j)} · {j.location}</p><p>{j.salary||'薪资未披露'}</p><p>每周 {j.analysis.days_per_week||'—'} 天 · {j.analysis.minimum_months||'—'} 个月</p><p>{j.analysis.required_skills?.join('、')}</p></div>)}</div>)}
          {notice&&<p role="status">{notice}</p>}
          {label==='public'&&<p className="muted">公开资料摘要，技能为学习参考。招聘进度和具体要求以企业原页面为准。</p>}
          {selected.analysis?.responsibilities && !details?.includes(selected.analysis.responsibilities) && <><h3>核心职责</h3><p>{selected.analysis.responsibilities}</p></>}
          <h3>岗位描述</h3>
          <p className="readable-text">{details}</p>
          {sourceUrl && <a href={sourceUrl} target="_blank" rel="noreferrer" className="text-button">查看招聘来源 <Icon name="external" size={15} /></a>}
          {!available && <p className="muted analysis-message">{selected.analysis_error || '这个岗位尚未分析。'}</p>}
          <RequestError message={error || matchError} />
          {available && <>
            <div className="job-criteria"><p>学历专业　{selected.analysis.education || '未提供'}</p><p>项目经验　{selected.analysis.experience || '未提供'}</p></div>
            {!!selected.analysis.evidence?.length && <details className="explain"><summary>查看站内描述依据</summary>{selected.analysis.evidence.map((v,i)=><p key={i}>{v}</p>)}</details>}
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
              {!match.has_profile&&<p>填写技能或项目经历后，即可查看匹配度。</p>}
              {!!match.preferences?.length&&<p>个人偏好 · {match.preferences.join('、')}（仅本人可见，不计入技能分）</p>}
              {match.time_reasons.map(reason => <p key={reason}>{reason}</p>)}
              {!!match.missing_skills.length && <p>待提升或未自评 · {match.missing_skills.join('、')}</p>}
              <p>{match.learning_suggestion}</p>
              {!!match.breakdown?.length && <details className="explain"><summary>能力差距与评分依据</summary>
                <p>必备技能按掌握程度计 {selected.analysis.preferred_skills?.length ? 60 : 70}%，项目关键词计 20%，实习、竞赛或作品关键词计 10%{selected.analysis.preferred_skills?.length ? '，加分项计 10%' : ''}。时间单独判断。关键词只作参考，未自评的技能暂不计掌握分。</p>
                {match.breakdown.map(row=><div key={row.skill} className="skill-meter"><strong>{row.skill}</strong>
                  <progress max={row.target} value={Math.min(row.level,row.target)}/>
                  <span>{skillLevels[row.level-1]||'未填写'} → {skillLevels[row.target-1]}{row.explicit?'':'（参考）'}{row.project?' · 项目相关':''}{row.experience?' · 实践相关':''}</span></div>)}
                {!!match.bonus?.length && <p>加分技能 · {match.bonus.join('、')}</p>}
              </details>}
              <Link className="text-button" to="/app/profile">更新技能和实习时间 <Icon name="arrow" size={16}/></Link>
            </section>}
            {user.role === 'student' && !match && !matchError && <p className="muted" role="status">正在计算匹配结果…</p>}
          </>}
          <div className="header-actions wrapping-actions">
            {user.role==='admin'&&<button className="secondary-button" disabled={busy} onClick={()=>run(async()=>{
              const pending=results?.filter(j=>!j.archived&&!j.analysis?.advice).slice(0,10)??[]
              if(!pending.length){tell('当前筛选下没有待补分析的岗位。');return}
              let count=0
              for(const j of pending){
                tell('正在补充分析 '+(count+1)+' / '+pending.length)
                const analysis=await analyzeJob(j.id)
                setJobs(list=>list?.map(x=>x.id===j.id?{...x,analysis}:x));count++
              }
              tell('已补充 '+count+' 个岗位的分析。')
            })}>批量补分析（最多 10 条）</button>}
            {manage && <button className="secondary-button" disabled={busy} onClick={analyze}>{busy ? '正在分析…' : available ? '重新分析' : '分析岗位'}</button>}
            {user.role === 'student' && <Link className="primary-button" to={'/app/resume?job=' + selected.id}>制作岗位简历 <Icon name="arrow" /></Link>}
            {user.role === 'teacher' && <Link className="primary-button" to={'/app/teacher?job=' + selected.id}>查看推荐 <Icon name="arrow" /></Link>}
          </div>
        </>}
      </section>
    </div>}
  </div>
}
