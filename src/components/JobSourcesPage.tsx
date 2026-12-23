import { useEffect, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { apiFetch, type ApiUser } from '../lib/api'
import { errorMessage } from '../lib/student'
import { PageState, RequestError } from './PageState'
import './job-sources.css'

type Source = {
  id: string
  name: string
  url: string
  mode: string
  last_success_at: string | null
  last_checked_at: string | null
  next_retry_at?: string | null
  status: string
  cached_jobs: number
  market_eligible?: boolean
  license_name?: string
  license_url?: string
}
type FeedJob = {
  id: string
  title: string
  company: string
  location: string
  summary: string
  salary: string
  deadline: string
  published_at: string
  source_name: string
  source_url: string
  batch: string
  education: string
  status: string
  checked_at?: string
  references?: Array<{ source_name: string; source_url: string }>
}
type Feed = { sources: Source[]; refreshed_at: string | null; jobs: FeedJob[] }

const stateLabels: Record<string, string> = {
  never: '等待首次同步',
  ok: '同步成功',
  partial: '部分查询已更新',
  rate_limited: '请求受限，稍后重试',
  unavailable: '来源暂不可用',
  link_only: '原站入口',
}

const pageSize = 16

function locations(value: string) {
  return value.split(/[,，、;；／/\n]+/).map(part => part.trim().replace(/^(北京|上海|天津|重庆)市$/, '$1')).filter(Boolean)
}

function webUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.href : undefined
  } catch {
    return undefined
  }
}

function timeText(value?: string | null) {
  if (!value) return '暂无'
  const time = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z')
  return Number.isNaN(time.valueOf()) ? value : time.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) + '（北京时间）'
}

export function JobSourcesPage() {
  const user = useOutletContext<ApiUser>()
  const [feed, setFeed] = useState<Feed>()
  const [keyword, search] = useState('')
  const [city, setCity] = useState('')
  const [visible, setVisible] = useState(pageSize)
  const listEnd = useRef<HTMLParagraphElement>(null)
  const [sourceId, selectSource] = useState('')
  const [showExpired, setShowExpired] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [attempt, retry] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    setError('')
    apiFetch<Feed>('/jobs/sources', { signal: controller.signal })
      .then(setFeed)
      .catch(problem => { if (!controller.signal.aborted) setError(errorMessage(problem)) })
    return () => controller.abort()
  }, [attempt])

  async function refresh() {
    setBusy(true)
    setStatus('')
    setError('')
    try {
      const result = await apiFetch<Feed>('/admin/job-sync', { method: 'POST' })
      setFeed(result)
      setStatus('已刷新来源状态')
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }

  const term = keyword.trim().toLowerCase()
  const automaticSources = feed?.sources.filter(source => source.mode === 'automatic') ?? []
  const linkSources = feed?.sources.filter(source => source.mode === 'link_only') ?? []
  const active = feed?.jobs.filter(job => showExpired || job.status !== 'expired') ?? []
  const cities = [...new Set(active.flatMap(job => locations(job.location)))].sort((a, b) => a.localeCompare(b, 'zh'))
  const sourceNames = [...new Set(active.flatMap(job => [job.source_name, ...(job.references ?? []).map(ref => ref.source_name)]))]
  const cityFilter = cities.includes(city) ? city : ''
  const sourceFilter = sourceNames.includes(sourceId) ? sourceId : ''
  const jobs = active.filter(job =>
    (!cityFilter || locations(job.location).includes(cityFilter)) &&
    (!sourceFilter || job.source_name === sourceFilter || job.references?.some(ref => ref.source_name === sourceFilter)) &&
    [job.title, job.company, job.location, job.batch, job.summary].some(value => value?.toLowerCase().includes(term)),
  )
  const newest = typeof IntersectionObserver === 'undefined' ? jobs : jobs.slice(0, visible)
  const hasMore = newest.length < jobs.length

  useEffect(() => {
    const end = listEnd.current
    if (!hasMore || !end) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return
      observer.disconnect()
      setVisible(count => count === visible ? count + pageSize : count)
    }, { rootMargin: '0px 0px 320px 0px' })
    observer.observe(end)
    return () => observer.disconnect()
  }, [hasMore, visible])

  function showSource(name: string) {
    search('')
    setCity('')
    selectSource(name)
    setVisible(pageSize)
    const results = document.getElementById('synced-leads')
    results?.focus({ preventScroll: true })
    results?.scrollIntoView({ block: 'start' })
  }

  return <div className="page job-sources-page">
    <header className="page-header">
      <div><p className="source-kicker">岗位探索</p><h1>招聘渠道</h1><p className="muted">查看国内实习与校招线索，前往原站确认投递。</p></div>
      <div className="header-actions">
        <Link className="secondary-button" to="/app/jobs">返回岗位库</Link>
        <Link className="secondary-button" to="/app/market">市场洞察</Link>
        {user.role === 'admin' && <button type="button" className="primary-button" onClick={() => void refresh()} disabled={busy || !feed}>
          {busy ? '正在更新…' : '手动同步'}
        </button>}
      </div>
    </header>
    <RequestError message={error} retry={() => retry(count => count + 1)} />
    {status && <p className="notice" role="status">{status}</p>}
    {!feed && !error && <PageState title="正在读取招聘渠道" loading />}
    {feed && <>
      {!!automaticSources.length && <section className="panel source-directory" aria-label="自动同步的招聘来源">
        <div className="panel-header source-directory-header">
          <div><h2 className="section-title">自动同步</h2><p className="muted">{automaticSources.length} 个来源 · 保留每条线索的原文链接</p></div>
        </div>
        <div className="source-directory-grid">
          {automaticSources.map(source => <article key={source.id} className="source-card">
            <div className="source-card-top"><strong>{source.name}</strong>
              <span className="source-chip">{stateLabels[source.status] || source.status}</span></div>
            <p className="source-card-detail">当前 {source.cached_jobs} 条 · 最近成功 {timeText(source.last_success_at)}</p>
            {source.next_retry_at && <p className="source-card-retry">退避至 {timeText(source.next_retry_at)}</p>}
            <div className="source-card-links">
              {active.some(job => job.source_name === source.name || job.references?.some(ref => ref.source_name === source.name)) &&
                <button type="button" className="text-button" onClick={() => showSource(source.name)}>筛选此来源</button>}
              <a className="text-button" href={webUrl(source.url)} target="_blank" rel="noreferrer">查看来源 ↗</a>
              {source.license_url && source.license_name && <a className="text-button" href={webUrl(source.license_url)} target="_blank" rel="noreferrer">{source.license_name} ↗</a>}
            </div>
          </article>)}
        </div>
      </section>}
      <section id="synced-leads" className="panel source-results" aria-labelledby="synced-leads-title" tabIndex={-1}>
        <div className="panel-header"><div><h2 className="section-title" id="synced-leads-title">同步岗位线索</h2>
          <p className="muted">以原站招聘状态为准。最近更新 · {timeText(feed.refreshed_at)}</p></div>
          <span className="round-pill" role="status">{jobs.length} 条</span>
        </div>
        <div className="source-filters">
          <label>搜索岗位<input type="search" aria-label="搜索岗位" placeholder="岗位、企业、技能" value={keyword} onChange={event => { search(event.target.value); setVisible(pageSize) }} /></label>
          <label>城市<select aria-label="城市" value={cityFilter} onChange={event => { setCity(event.target.value); setVisible(pageSize) }}><option value="">所有城市</option>
            {cities.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>来源<select aria-label="来源" value={sourceFilter} onChange={event => { selectSource(event.target.value); setVisible(pageSize) }}><option value="">全部来源</option>
            {sourceNames.map(value => <option key={value}>{value}</option>)}</select></label>
          <label className="checkbox-label"><input type="checkbox" checked={showExpired} onChange={event => { setShowExpired(event.target.checked); setVisible(pageSize) }} />含已过期</label>
        </div>
        {!jobs.length && <div className="source-empty">
          <p className="muted">{feed.jobs.length ? '没有符合筛选条件的线索。' : '当前没有可用线索，可以前往下方招聘原站。'}</p>
          {(term || cityFilter || sourceFilter || showExpired) && <button type="button" className="secondary-button" onClick={() => {
            search(''); setCity(''); selectSource(''); setShowExpired(false); setVisible(pageSize)
          }}>清除筛选</button>}
        </div>}
        <ul className="source-list">
          {newest.map(job => {
            const references = job.references?.length ? job.references : [{ source_name: job.source_name, source_url: job.source_url }]
            const links = references.map(ref => ({ ...ref, href: webUrl(ref.source_url) })).filter(ref => ref.href)
            return <li key={job.source_name + job.id}>
              <div><strong>{job.title}</strong><p className="muted">{[job.company, locations(job.location).join('、'), job.batch].filter(Boolean).join(' · ')}</p></div>
              <span className="source-chip">{job.status === 'expired' ? '已过期' : '来源发布'}</span>
              {job.summary && <p className="source-summary">{job.summary}</p>}
              <p className="source-meta">{[job.published_at && '发布 ' + job.published_at, job.salary, job.education, job.deadline && '截止 ' + job.deadline].filter(Boolean).join(' · ')}</p>
              <div className="source-out">{links.map(ref => <a key={ref.href} className="text-button" href={ref.href} target="_blank" rel="noreferrer">
                数据来源 · {ref.source_name} ↗
              </a>)}</div>
            </li>
          })}
        </ul>
        {!!jobs.length && <p ref={listEnd} className="muted source-progress" role="status">
          {hasMore ? `已显示 ${newest.length} / ${jobs.length} 条` : `已显示全部 ${jobs.length} 条`}
        </p>}
      </section>
      {!!linkSources.length && <section className="panel source-originals">
        <h2 className="section-title">招聘平台原站</h2>
        <p className="muted">以下 {linkSources.length} 个渠道提供跳转。可到原站继续搜索与投递。</p>
        <div className="source-links">
          {linkSources.map(source => <a key={source.id} className="secondary-button" href={webUrl(source.url)} target="_blank" rel="noreferrer">{source.name} ↗</a>)}
        </div>
      </section>}
    </>}
  </div>
}
