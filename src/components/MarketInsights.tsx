import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import { errorMessage } from '../lib/student'
import { PageState, RequestError } from './PageState'
import { Icon } from './Icon'
import './market.css'

type Count = { name: string; count: number }
type SampleSource = Count & { example_url: string }
type MarketData = {
  period: { from: string; through: string; days: number }
  sample_count: number
  synced_count: number
  previous_count: number
  unverified_count: number
  undated_count: number
  salary_disclosed: number
  salary_disclosure_rate: number | null
  salaries: { unit: string; count: number; median_low: number | null; median_high: number | null }[]
  skills: (Count & { rate: number })[]
  skill_mentions: Count[]
  cities: Count[]
  city_options: string[]
  categories: { internship: number; graduate: number }
  weeks: { from: string; count: number }[]
  sources: (SampleSource & {
    basis: 'verified' | 'synced'
    last_verified_on: string | null
    last_synced_on: string | null
  })[]
  undated_sources: SampleSource[]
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
  const [scope, setScope] = useState('public')
  const [result, setResult] = useState<MarketData>()
  const [cities, setCities] = useState<string[]>([])
  const [error, setError] = useState('')
  const [pending, setPending] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ days, city, recruitment, scope })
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
  }, [days, city, recruitment, scope, attempt])

  const data = pending || error ? undefined : result
  const weekMax = Math.max(1, ...(data?.weeks.map(week => week.count) ?? []))
  const hasFilters = days !== '30' || city !== '' || recruitment !== ''
  const undatedLeads = data?.undated_sources.reduce((total, source) => total + source.count, 0) ?? 0

  function resetFilters() {
    setDays('30')
    setCity('')
    setRecruitment('')
  }

  return <div className="page market-page">
    <header className="page-header">
      <div>
        <h1>就业市场洞察</h1>
        <p className="muted">查看公开校招与实习的发布数量、技能、城市分布和薪资。</p>
      </div>
    </header>
    <section className="panel market-filters" aria-label="筛选市场岗位">
      <label>时间范围<select aria-label="时间范围" value={days} onChange={event => setDays(event.target.value)}>
        <option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option>
      </select></label>
      <label>工作城市<select aria-label="工作城市" value={city} onChange={event => setCity(event.target.value)}>
        <option value="">全部城市</option>
        {city && !cities.includes(city) && <option value={city}>{city}</option>}
        {cities.map(name => <option key={name} value={name}>{name}</option>)}
      </select></label>
      <label>招聘类型<select aria-label="招聘类型" value={recruitment} onChange={event => setRecruitment(event.target.value)}>
        <option value="">实习与校招</option><option value="internship">实习</option><option value="graduate">校招</option>
      </select></label>
      <label>样本范围<select aria-label="样本范围" value={scope} onChange={event => setScope(event.target.value)}>
        <option value="public">公开发布样本</option><option value="verified">仅已核验岗位</option>
      </select></label>
    </section>
    {error && <RequestError message={error} retry={() => setAttempt(value => value + 1)} />}
    {pending && <PageState title="正在汇总公开岗位" loading />}
    {data && <>
      <section className="panel market-sample">
        <div className="panel-header">
          <div><h2>岗位样本</h2><p className="muted">{data.period.from} 至 {data.period.through} · 北京时间</p></div>
        </div>
        <dl className="market-metrics">
          <div><dt><Icon name="jobs" size={16} />去重岗位</dt><dd>{number.format(data.sample_count)}</dd></div>
          <div><dt><Icon name="teacher" size={16} />实习 / 校招</dt><dd>{data.categories.internship} / {data.categories.graduate}</dd></div>
          <div><dt><Icon name="market" size={16} />薪资可比较</dt><dd>{data.salary_disclosure_rate === null ? '—' : data.salary_disclosure_rate + '%'}</dd></div>
        </dl>
        <div className="market-coverage" aria-label="样本组成">
          <span>站内已核验 {data.sample_count - data.synced_count} 条</span>
          {scope === 'public' && <span>公开渠道同步 {data.synced_count} 条</span>}
        </div>
        {(data.unverified_count > 0 || data.undated_count > 0 || undatedLeads > 0) && <p className="muted market-note">
          {[
            data.unverified_count > 0 && `岗位库另有 ${data.unverified_count} 条待核验`,
            data.undated_count > 0 && `${data.undated_count} 条已核验岗位未标发布日期`,
            undatedLeads > 0 && `${undatedLeads} 条公开线索未标发布日期`,
          ].filter(Boolean).join(' · ')}
        </p>}
        {!data.sample_count && <div className="market-empty">
          <p>{scope === 'verified' ? '所选条件下暂无已核验的发布样本。'
            : undatedLeads ? '当前匹配的渠道线索缺少发布日期，可查看下方原文。'
            : '所选条件下暂无带发布日期的岗位。'}</p>
          <div className="market-actions">
            {scope === 'verified' && <button type="button" className="secondary-button" onClick={() => setScope('public')}>查看公开发布样本</button>}
            {hasFilters && <button type="button" className="secondary-button" onClick={resetFilters}>清除筛选</button>}
            <Link className="text-button" to="/app/jobs/sources">浏览招聘渠道</Link>
          </div>
        </div>}
        <details className="market-method">
          <summary>统计方法</summary>
          <p>时间筛选使用原文发布日期。公开发布样本涵盖站内已核验岗位和公开渠道最近同步的记录。结果按岗位去重，多地岗位可分别计入每个城市。</p>
          <p>薪资以原文的计薪单位汇总，每种至少 5 条才能显示区间中位值。月薪按单月金额汇总。供需倍率以公开报告所列的招聘名额和求职人数为准。</p>
        </details>
      </section>
      {!!data.sample_count && <>
        <section className="market-pair">
          <div className="panel">
            <h2>{data.skills.length ? '已核验岗位的必备技能' : '岗位文本提及的技能'}</h2>
            {data.skills.length > 0 && <Ranking items={data.skills} denominator={data.sample_count - data.synced_count} />}
            {data.skill_mentions.length > 0 && <>
              {data.skills.length > 0 && <h3 className="market-skill-heading">公开渠道的技能提及</h3>}
              <p className="muted market-note">按同步岗位的标题和摘要统计关键词。</p>
              <Ranking items={data.skill_mentions} denominator={data.synced_count} />
            </>}
            {!data.skills.length && !data.skill_mentions.length && <p className="muted">当前样本的技能信息不足。</p>}
          </div>
          <div className="panel">
            <h2>城市分布</h2>
            {data.cities.length ? <Ranking items={data.cities} denominator={data.sample_count} />
              : <p className="muted">当前样本未标明工作城市。</p>}
          </div>
        </section>
        <section className="market-pair">
          <div className="panel">
            <h2>岗位发布时间</h2>
            <p className="muted">{scope === 'verified'
              ? `本期 ${data.sample_count} 条 · 上一等长时段 ${data.previous_count} 条`
              : '按照当前样本标注的发布日期分周展示。'}</p>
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
      </>}
      {(data.sources.length > 0 || data.undated_sources.length > 0) && <section className="panel">
        <h2>样本来源</h2>
        {data.sources.length > 0 && <ul className="market-source-list">{data.sources.map(source => <li key={source.name + source.basis}>
          <a className="text-button" href={source.example_url} target="_blank" rel="noreferrer"
            aria-label={`数据来源：${source.name}，查看原文示例`}>数据来源 · {source.name} ↗</a>
          <span className="muted">{source.count} 条 · {source.basis === 'synced'
            ? '最近同步 ' + source.last_synced_on : '最近核验 ' + source.last_verified_on}</span>
        </li>)}</ul>}
        {data.undated_sources.length > 0 && <>
          <h3 className="market-skill-heading">未标发布日期的公开线索</h3>
          <ul className="market-source-list">{data.undated_sources.map(source => <li key={source.name}>
            <a className="text-button" href={source.example_url} target="_blank" rel="noreferrer">数据来源 · {source.name} ↗</a>
            <span className="muted">{source.count} 条 · 最近同步</span>
          </li>)}</ul>
        </>}
      </section>}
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
