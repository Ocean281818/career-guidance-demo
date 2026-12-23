import { useEffect, useState } from 'react'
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

  const cities = [...new Set(feed?.jobs.map(job => job.location).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh'))
  const term = keyword.trim().toLowerCase()
  const sourceNames = [...new Set(feed?.jobs.flatMap(job => [job.source_name, ...(job.references ?? []).map(ref => ref.source_name)]))]
  const jobs = feed?.jobs.filter(job =>
    (showExpired || job.status !== 'expired') && (!city || job.location === city) &&
    (!sourceId || job.source_name === sourceId || job.references?.some(ref => ref.source_name === sourceId)) &&
    [job.title, job.company, job.location, job.batch, job.summary].some(value => value?.toLowerCase().includes(term)),
  ) ?? []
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
      <div className="sources-panels">
        <section className="panel">
          <h2 className="section-title">可查询的来源</h2>
          {feed.sources.filter(source => source.status !== 'link_only').map(source => <div key={source.id} className="source-status">
            <div><strong>{source.name}</strong><p className="muted">最近成功 · {timeText(source.last_success_at)}</p>
              {source.next_retry_at && <p className="muted">预计重试 · {timeText(source.next_retry_at)}</p>}
            </div>
            <span className="source-chip">{stateLabels[source.status] || source.status}</span>
          </div>)}
        </section>
        <section className="panel">
          <h2 className="section-title">前往招聘平台</h2>
          <div className="source-links">
            {feed.sources.map(source => ({ ...source, href: webUrl(source.url) })).filter(source => source.href && source.status === 'link_only').map(source =>
              <a key={source.id} className="secondary-button" href={source.href} target="_blank" rel="noreferrer">{source.name} ↗</a>)}
          </div>
        </section>
      </div>
      <section className="panel source-results">
        <div className="panel-header"><div><h2 className="section-title">同步岗位线索</h2>
          <p className="muted">以原站招聘状态为准。最近更新 · {timeText(feed.refreshed_at)}</p></div>
          <span className="round-pill" role="status">{jobs.length} 条</span>
        </div>
        <div className="source-filters">
          <label>搜索岗位<input type="search" placeholder="岗位、企业、技能" value={keyword} onChange={event => search(event.target.value)} /></label>
          <label>城市<select value={city} onChange={event => setCity(event.target.value)}><option value="">所有城市</option>
            {cities.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>来源<select value={sourceId} onChange={event => selectSource(event.target.value)}><option value="">全部来源</option>
            {sourceNames.map(value => <option key={value}>{value}</option>)}</select></label>
          <label className="checkbox-label"><input type="checkbox" checked={showExpired} onChange={event => setShowExpired(event.target.checked)} />含已过期</label>
        </div>
        {!jobs.length && <p className="muted source-empty">{feed.jobs.length ? '没有符合筛选条件的线索。' : '当前没有可用线索，可以从上方进入原站。'}</p>}
        <ul className="source-list">
          {jobs.map(job => {
            const references = job.references?.length ? job.references : [{ source_name: job.source_name, source_url: job.source_url }]
            const links = references.map(ref => ({ ...ref, href: webUrl(ref.source_url) })).filter(ref => ref.href)
            return <li key={job.source_name + job.id}>
              <div><strong>{job.title}</strong><p className="muted">{[job.company, job.location, job.batch].filter(Boolean).join(' · ')}</p></div>
              <span className="source-chip">{job.status === 'expired' ? '已过期' : '来源发布'}</span>
              {job.summary && <p className="source-summary">{job.summary}</p>}
              <p className="source-meta">{[job.salary, job.education, job.deadline && '截止 ' + job.deadline].filter(Boolean).join(' · ')}</p>
              <div className="source-out">{links.map(ref => <a key={ref.href} className="text-button" href={ref.href} target="_blank" rel="noreferrer">
                数据来源 · {ref.source_name} ↗
              </a>)}</div>
            </li>
          })}
        </ul>
      </section>
    </>}
  </div>
}
