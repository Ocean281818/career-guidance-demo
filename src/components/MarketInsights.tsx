import { useEffect, useState } from 'react'
import { apiFetch } from '../lib/api'
import { errorMessage } from '../lib/student'
import { PageState, RequestError } from './PageState'
import './market.css'

type Count = { name: string; count: number }
type MarketData = {
  period: { from: string; through: string; days: number }
  sample_count: number
  previous_count: number
  unverified_count: number
  undated_count: number
  salary_disclosed: number
  salary_disclosure_rate: number | null
  salaries: { unit: string; count: number; median_low: number | null; median_high: number | null }[]
  skills: (Count & { rate: number })[]
  cities: Count[]
  city_options: string[]
  categories: { internship: number; graduate: number }
  weeks: { from: string; count: number }[]
  sources: { name: string; count: number; example_url: string; last_verified_on: string }[]
  reports: {
    title: string
    publisher: string
    region: string
    period: string
    released: string
    summary: string
    scope: string
    url: string
    previous_url?: string
    demand?: number
    seekers?: number
  }[]
}

const number = new Intl.NumberFormat('zh-CN')

function Ranking({ items, denominator }: { items: Count[]; denominator: number }) {
  return <ul className="market-ranking">
    {items.map(item => <li key={item.name}>
      <div><strong>{item.name}</strong><span>{item.count} 个岗位</span></div>
      <progress max={denominator} value={item.count} aria-label={item.name + '岗位数'} />
    </li>)}
  </ul>
}

export function MarketInsights() {
  const [days, setDays] = useState('30')
  const [city, setCity] = useState('')
  const [recruitment, setRecruitment] = useState('')
  const [result, setResult] = useState<MarketData>()
  const [cities, setCities] = useState<string[]>([])
  const [error, setError] = useState('')
  const [pending, setPending] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ days, city, recruitment })
    setPending(true)
    setError('')
    apiFetch<MarketData>('/market?' + query.toString(), { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return
        setCities(data.city_options)
        setResult(data)
      })
      .catch((problem: unknown) => { if (!controller.signal.aborted) setError(errorMessage(problem)) })
      .finally(() => { if (!controller.signal.aborted) setPending(false) })
    return () => controller.abort()
  }, [days, city, recruitment, attempt])

  const data = pending || error ? undefined : result
  const weekMax = Math.max(1, ...(data?.weeks.map(week => week.count) ?? []))
  return <div className="page market-page">
    <header className="page-header">
      <div>
        <h1>就业市场洞察</h1>
        <p className="muted">观察公开校招与实习岗位中的技能要求、城市分布和薪资披露。</p>
      </div>
    </header>
    <section className="panel market-filters" aria-label="筛选市场岗位">
      <label>时间范围<select value={days} onChange={event => setDays(event.target.value)}>
        <option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option>
      </select></label>
      <label>工作城市<select value={city} onChange={event => setCity(event.target.value)}>
        <option value="">全部城市</option>
        {cities.map(name => <option key={name} value={name}>{name}</option>)}
      </select></label>
      <label>招聘类型<select value={recruitment} onChange={event => setRecruitment(event.target.value)}>
        <option value="">实习与校招</option><option value="internship">实习</option><option value="graduate">校招</option>
      </select></label>
    </section>
    {error && <RequestError message={error} retry={() => setAttempt(value => value + 1)} />}
    {pending && <PageState title="正在汇总公开岗位" loading />}
    {data && <>
      <section className="panel market-sample">
        <div className="panel-header">
          <div><h2>岗位样本</h2><p className="muted">{data.period.from} 至 {data.period.through} · 北京时间</p></div>
          <span className="round-pill">已核验且标有发布日期</span>
        </div>
        <dl className="market-metrics">
          <div><dt>去重岗位</dt><dd>{data.sample_count}</dd></div>
          <div><dt>实习 / 校招</dt><dd>{data.categories.internship} / {data.categories.graduate}</dd></div>
          <div><dt>薪资可比较</dt><dd>{data.salary_disclosure_rate === null ? '—' : data.salary_disclosure_rate + '%'}</dd></div>
        </dl>
        <p className="muted">{data.unverified_count} 条待核验 · {data.undated_count} 条缺具体发布日期</p>
        {!data.sample_count && <p className="market-empty">当前条件下暂无可统计样本。下方仍可阅读公开供需报告。</p>}
        <details className="market-method">
          <summary>统计方法</summary>
          <p>公开来源、有原文链接、状态为已核验在招、未过期且在所选窗口内发布的实习与校招进入统计。岗位去重，多地点岗位可分别计入每个城市。薪资按已注明的计薪单位汇总，每种至少 5 条后显示区间中位值。</p>
          <p>近两期只比较站内现存符合条件的样本。招聘岗位数量代表发布条目。实际招聘人数和求职人数由独立的公开报告提供。</p>
        </details>
      </section>
      {!!data.sample_count && <>
        <section className="market-pair">
          <div className="panel">
            <h2>必备技能</h2>
            {data.skills.length ? <Ranking items={data.skills} denominator={data.sample_count} />
              : <p className="muted">样本暂未明确提及可汇总的必备技能。</p>}
          </div>
          <div className="panel">
            <h2>城市分布</h2>
            <Ranking items={data.cities} denominator={data.sample_count} />
          </div>
        </section>
        <section className="market-pair">
          <div className="panel">
            <h2>岗位发布时间</h2>
            <p className="muted">本期 {data.sample_count} 条 · 上一等长时段 {data.previous_count} 条</p>
            <Ranking items={data.weeks.map(week => ({ name: week.from + ' 起', count: week.count }))} denominator={weekMax} />
          </div>
          <div className="panel">
            <h2>岗位薪资</h2>
            {!data.salaries.length && <p className="muted">未找到可按单位比较的薪资。</p>}
            {data.salaries.map(item => <p key={item.unit}>
              <strong>{item.unit}</strong> · {item.count} 条 · {item.median_low === null
                ? '样本不足' : number.format(item.median_low) + '–' + number.format(item.median_high ?? item.median_low) + ' 元'}
            </p>)}
          </div>
        </section>
        <section className="panel">
          <h2>样本来源</h2>
          <ul className="market-source-list">{data.sources.map(source => <li key={source.name}>
            <a className="text-button" href={source.example_url} target="_blank" rel="noreferrer">{source.name}原文示例</a>
            <span className="muted">{source.count} 条 · 最近核验 {source.last_verified_on}</span>
          </li>)}</ul>
        </section>
      </>}
      <section className="panel market-reports">
        <h2>公开人才供需报告</h2>
        <p className="muted">每份报告按原文地区、人群和统计时期解读。站内岗位样本缺少可比求职人数，紧缺与饱和程度显示数据不足。</p>
        {data.reports.map(report => <article key={report.url}>
          <span className="round-pill">{report.region} · {report.period}</span>
          <h3>{report.title}</h3>
          <p>{report.summary}</p>
          {report.demand && report.seekers && <p className="market-ratio">
            {number.format(report.demand)} 个需求名额 / {number.format(report.seekers)} 人求职
            <strong>求人倍率 {(report.demand / report.seekers).toFixed(2)}</strong>
          </p>}
          <p className="muted">{report.scope} {report.publisher} · {report.released}</p>
          <a className="text-button" href={report.url} target="_blank" rel="noreferrer">查看报告原文</a>
          {report.previous_url && <a className="text-button" href={report.previous_url} target="_blank" rel="noreferrer">查看上一期</a>}
        </article>)}
      </section>
    </>}
  </div>
}
