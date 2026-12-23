import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import { errorMessage } from '../lib/student'
import { RequestError } from './PageState'

export type ClassInterests = { respondents: number; skills: { name: string; count: number }[] }
type Count = { name: string; count: number }
type Comparison = {
  name: string
  gap: { below: number; unknown: number; total: number } | null
  interested: number
  verified_required: number | null
  synced_mentions: number | null
}
type Market = {
  period: { from: string; through: string }
  sample_count: number
  synced_count: number
  previous_count: number
  unverified_count: number
  categories: { internship: number; graduate: number }
  city_options: string[]
  cities: Count[]
  skills: Count[]
  skill_mentions: Count[]
  comparison: Comparison[]
  weeks: { from: string; count: number }[]
  sources: (Count & { basis: 'verified' | 'synced'; example_url: string })[]
  undated_sources: Count[]
  reports: { title: string; region: string; period: string; summary: string; scope: string; url: string }[]
}

const INITIAL_ROWS = 6
const INITIAL_INTERESTS = 8

export function ClassInterestSummary({ count, interests }: { count: number; interests: ClassInterests }) {
  const [all, setAll] = useState(false)

  return <div className="learning-line class-interest-summary">
    <h3>学生想学的技能</h3>
    <p className="muted">本班 {count} 人中，{interests.respondents} 人自愿提交。每位学生可以选择多项。</p>
    {interests.skills.length ? <ul className="class-interest-totals">
      {(all ? interests.skills : interests.skills.slice(0, INITIAL_INTERESTS)).map(skill => <li key={skill.name}>
        <strong>{skill.name}</strong><span>{skill.count} 人</span>
      </li>)}
    </ul> : <p className="muted">暂无提交。学生可从「职业成长 → 我的班级」填写。</p>}
    {interests.skills.length > INITIAL_INTERESTS && <button className="text-button" type="button" aria-expanded={all}
      onClick={() => setAll(value => !value)}>{all ? '收起想学技能' : '展开全部 ' + interests.skills.length + ' 项'}</button>}
  </div>
}

export function ClassMarket({ id, canAdvise }: { id: number; canAdvise: boolean }) {
  const [days, setDays] = useState('30')
  const [scope, setScope] = useState('public')
  const [city, setCity] = useState('')
  const [recruitment, setRecruitment] = useState('')
  const [cities, setCities] = useState<string[]>([])
  const [result, setResult] = useState<{ query: string; data: Market }>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const path = '/classes/' + id
  const query = new URLSearchParams({ days, scope, city, recruitment }).toString()
  const data = result?.query === query ? result.data : undefined

  useEffect(() => {
    const controller = new AbortController()
    setResult(undefined)
    setError('')
    apiFetch<Market>(path + '/market?' + query, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return
      setResult({ query, data })
      setCities(data.city_options)
    }).catch(problem => { if (!controller.signal.aborted) setError(errorMessage(problem)) })
    return () => controller.abort()
  }, [path, query, attempt])

  return <section className="panel class-market-panel">
    <div className="panel-header">
      <div><h2>教学与市场对照</h2><p className="muted">在同一张表里查看班级差距、想学人数和招聘样本。</p></div>
      <Link className="secondary-button" to="/app/market">查看市场洞察</Link>
    </div>
    <div className="market-filters class-market-filters" aria-label="筛选班级对照的招聘样本">
      <label>时间范围<select value={days} onChange={event => setDays(event.target.value)}>
        <option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option>
      </select></label>
      <label>工作城市<select value={city} onChange={event => setCity(event.target.value)}>
        <option value="">全部城市</option>
        {city && !cities.includes(city) && <option value={city}>{city}</option>}
        {cities.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>招聘类型<select value={recruitment} onChange={event => setRecruitment(event.target.value)}>
        <option value="">实习与校招</option><option value="internship">实习</option><option value="graduate">校招</option>
      </select></label>
      <label>样本范围<select value={scope} onChange={event => setScope(event.target.value)}>
        <option value="public">公开发布样本</option><option value="verified">仅已核验岗位</option>
      </select></label>
    </div>
    <RequestError message={error} retry={() => setAttempt(value => value + 1)} />
    {!data && !error && <p role="status" className="muted">正在汇总班级与岗位样本…</p>}
    {data && <ComparisonReport key={query + ':' + attempt} path={path} query={query} scope={scope} canAdvise={canAdvise} data={data} />}
  </section>
}

function ComparisonReport({ path, query, scope, canAdvise, data }: {
  path: string; query: string; scope: string; canAdvise: boolean; data: Market
}) {
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [advice, setAdvice] = useState('')
  const verified = data.sample_count - data.synced_count
  const undated = data.undated_sources.reduce((count, source) => count + source.count, 0)
  const display = all ? data.comparison : data.comparison.slice(0, INITIAL_ROWS)
  const peak = Math.max(1, ...data.weeks.map(week => week.count))
  const evidenceText = (value: number | null, total: number) => value !== null ? value + ' 条' : total ? '样本未见' : '无样本'

  async function suggest() {
    setError('')
    setAdvice('')
    setBusy(true)
    try {
      const result = await apiFetch<{ advice: string }>(path + '/advice?' + query, { method: 'POST' })
      setAdvice(result.advice)
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }

  return <>
    <p className="muted">{data.period.from} 至 {data.period.through} · 按北京时间和原文发布日期统计</p>
    <dl className="class-overview class-market-overview">
      <div><dt>去重岗位</dt><dd>{data.sample_count} 条</dd></div>
      <div><dt>已核验</dt><dd>{verified} 条</dd></div>
      <div><dt>公开同步</dt><dd>{data.synced_count} 条</dd></div>
    </dl>
    <p className="muted">实习 {data.categories.internship} 条，校招 {data.categories.graduate} 条。{undated > 0 && `另有 ${undated} 条公开线索缺少发布日期。`}
      {data.unverified_count > 0 && `岗位库另有 ${data.unverified_count} 条待核验。`}
      {!data.sample_count && ' 当前条件下缺少可用样本。'}</p>
    {display.length > 0 ? <>
      <div className="class-comparison">
        <table>
          <caption>班级技能与招聘样本</caption>
          <thead><tr>
            <th scope="col">技能</th><th scope="col">目标岗位差距</th><th scope="col">班级想学</th>
            <th scope="col">核验必备</th>{scope === 'public' && <th scope="col">同步提及</th>}
          </tr></thead>
          <tbody>{display.map(row => <tr key={row.name}>
            <th scope="row">{row.name}</th>
            <td data-label="目标岗位差距">{row.gap
              ? <><strong>{row.gap.below} 人低于目标</strong><small>{row.gap.unknown} 人未自评 · 共 {row.gap.total} 人涉及</small></>
              : '无对照岗位'}</td>
            <td data-label="班级想学">{row.interested} 人</td>
            <td data-label="核验必备">{evidenceText(row.verified_required, verified)}</td>
            {scope === 'public' && <td data-label="同步提及">{evidenceText(row.synced_mentions, data.synced_count)}</td>}
          </tr>)}</tbody>
        </table>
      </div>
      {data.comparison.length > INITIAL_ROWS && <button className="text-button" type="button" aria-expanded={all}
        onClick={() => setAll(value => !value)}>{all ? '收起对照' : '查看全部 ' + data.comparison.length + ' 项对照'}</button>}
      <p className="muted">班级差距按未达目标和未自评人数列出最多 8 项，市场按规范化后的同名技能对照。核验必备取自已核验岗位的必备技能，同步提及取自标题和摘要。样本未见不代表市场没有需求。</p>
    </> : <p className="muted">班级尚无目标岗位差距或想学技能记录。仍可查看本期市场样本。</p>}

    {!!data.sample_count && <details className="class-sharing">
      <summary>样本来源、发布时间与技能统计</summary>
      <div className="class-market-details">
        <div><h3>岗位发布时间</h3>
          {scope === 'verified' && <p className="muted">本期 {data.sample_count} 条，上一等长时段 {data.previous_count} 条。</p>}
          <ul className="class-market-trend">{data.weeks.map(week => <li key={week.from}>
            <span>{week.from} 起 · {week.count} 条</span><progress aria-label={week.from + ' 起的发布数'} value={week.count} max={peak} />
          </li>)}</ul>
        </div>
        <div><h3>样本技能</h3>
          <p>已核验必备　{data.skills.slice(0, 5).map(item => item.name + ' ' + item.count + ' 条').join('、') || '暂无记录'}</p>
          {scope === 'public' && <p>公开同步提及　{data.skill_mentions.slice(0, 5).map(item => item.name + ' ' + item.count + ' 条').join('、') || '暂无记录'}</p>}
          <p>城市　{data.cities.slice(0, 5).map(item => item.name + ' ' + item.count + ' 条').join('、') || '暂无记录'}</p>
          <ul className="class-market-sources">{data.sources.map(source => <li key={source.name + source.basis}>
            <a href={source.example_url} target="_blank" rel="noreferrer" className="text-button">{source.name} ↗</a>
            <span className="muted">{source.basis === 'verified' ? '已核验' : '公开同步'} {source.count} 条</span>
          </li>)}</ul>
        </div>
      </div>
    </details>}

    <details className="class-sharing">
      <summary>供需与紧缺报告</summary>
      <p className="muted">本站岗位样本没有可比的求职人数。技能紧缺与饱和程度暂无充足数据，请按报告的地区、时期与对象解读。</p>
      {data.reports.map(report => <article className="learning-line" key={report.url}>
        <strong>{report.title}</strong>
        <p className="muted">{report.region} · {report.period} · {report.scope}</p>
        <p>{report.summary}</p>
        <a href={report.url} target="_blank" rel="noreferrer" className="text-button">查看原文 ↗</a>
      </article>)}
    </details>

    <div className="learning-line">
      <h3>AI 教学建议</h3>
      <p className="muted">结合当前班级汇总和选定的市场样本，给出分组练习与验收建议。模型不会收到学生名单、联系方式或个人回答。</p>
      <button type="button" className="primary-button" disabled={!canAdvise || busy} onClick={() => void suggest()}>
        {busy ? '正在生成…' : advice ? '重新生成教学建议' : '生成 AI 教学建议'}
      </button>
      {!canAdvise && <p className="muted">请先收集想学技能或目标岗位技能差距。</p>}
      <RequestError message={error} />
      {advice && <p className="notice" role="status">{advice}</p>}
    </div>
  </>
}
