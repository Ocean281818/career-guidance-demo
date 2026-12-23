import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import { type InsightDimension, type ProfileInsight, type ProfileAction, dateLabel, skillLevels, errorMessage } from '../lib/student'
import { CareerPoster } from './CareerPoster'
import './insight.css'

const point = (i: number, count: number, rate: number, radius = 88) => {
  const angle = i * 2 * Math.PI / count
  return [114 + Math.sin(angle) * radius * rate, 112 - Math.cos(angle) * radius * rate]
}

function Radar({ dimensions, active }: { dimensions: InsightDimension[]; active: string }) {
  const title = useId()
  const count = dimensions.length
  const shape = (rate: number) => dimensions.map((_, i) => point(i, count, rate).join(',')).join(' ')
  const values = dimensions.map((item, i) => item.score == null ? null : point(i, count, item.score / 100))
  return <svg className="insight-radar" viewBox="0 0 228 224" role="img" aria-labelledby={title}>
    <title id={title}>{dimensions.map(item =>
      item.label + (item.score == null ? '待补充' : ' ' + item.score + item.scale)
    ).join('，')}</title>
    {[.25, .5, .75, 1].map(rate => <polygon key={rate} className="radar-ring" points={shape(rate)} />)}
    {dimensions.map((item, i) => {
      const [x, y] = point(i, count, 1)
      const [tx, ty] = point(i, count, 1, 102)
      const value = values[i]
      return <g key={item.key}>
        <line x1="114" y1="112" x2={x} y2={y} className={item.key === active ? 'radar-axis active' : 'radar-axis'} />
        <text x={tx} y={ty} textAnchor="middle" dominantBaseline="middle">{i + 1}</text>
        {value && <rect x={value[0] - 4} y={value[1] - 4} width="8" height="8" className={item.key === active ? 'radar-point active' : 'radar-point'} />}
      </g>
    })}
    {values.every(Boolean) && <polygon className="radar-shape" points={values.map(value => value!.join(',')).join(' ')} />}
  </svg>
}

const actionLinks = {
  profile: ['/app/profile#profile-form', '更新个人资料'],
  growth: ['/app/growth', '打开职业成长'],
  assessment: ['/app/growth?view=test', '打开能力测评'],
  jobs: ['/app/jobs', '查看岗位'],
} as const

function InsightActions({ actions }: { actions: ProfileAction[] }) {
  const [order, setOrder] = useState<string[]>([])
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(false)
  const [ranked, setRanked] = useState(false)
  const list = order.length ? order.flatMap(id => actions.filter(action => action.id === id)) : actions
  const cards = (items: ProfileAction[]) => items.map(action => <li key={action.id}>
    <strong>{action.title}</strong>
    <p>{action.detail}</p>
    <p className="muted">依据 · {action.evidence}</p>
    {action.target === 'profile'
      ? <a className="text-button" href="#profile-form">{actionLinks.profile[1]}</a>
      : <Link className="text-button" to={actionLinks[action.target][0]}>{actionLinks[action.target][1]}</Link>}
  </li>)
  const rank = async () => {
    setLoading(true)
    setStatus('')
    try {
      const result = await apiFetch<{mode: 'ai' | 'rules'; order: string[]}>('/profile/insight/priorities', {method: 'POST'})
      const ids = new Set(actions.map(action => action.id))
      if (result.order.length !== ids.size || new Set(result.order).size !== ids.size || result.order.some(id => !ids.has(id))) {
        setStatus('画像依据已变化，请刷新后重新排序。')
      } else if (result.mode === 'ai') {
        setOrder(result.order)
        setRanked(true)
        setStatus('已按 AI 建议重排，评分与证据来源保持原样。')
      } else {
        setStatus('暂时无法使用 AI 排序，已保留当前建议。')
      }
    } catch (err) {
      setStatus(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }
  return <div className="insight-next">
    <div className="panel-header">
      <div><h3>接下来可以做什么</h3><p className="muted">依据已保存的资料与记录整理，供你选择。</p></div>
      {actions.length > 1 && <button className="secondary-button" onClick={rank} disabled={loading || ranked}>
        {loading ? '正在排序…' : ranked ? '已完成 AI 排序' : '用 AI 排行动顺序'}
      </button>}
    </div>
    {actions.length > 1 && !ranked && <p className="muted">排序请求只发送行动类别，不发送姓名、成绩和个人经历原文。</p>}
    {status && <p role="status" className="muted">{status}</p>}
    <ol className="insight-action-list">{cards(list.slice(0, 2))}</ol>
    {list.length > 2 && <details className="explain">
      <summary>查看其余 {list.length - 2} 项建议</summary>
      <ol className="insight-action-list" start={3}>{cards(list.slice(2))}</ol>
    </details>}
  </div>
}

export function InsightPanel({ insight, teacher = false }: { insight: ProfileInsight; teacher?: boolean }) {
  const [selected, choose] = useState(insight.dimensions[0]?.key)
  const item = insight.dimensions.find(dimension => dimension.key === selected) ?? insight.dimensions[0]
  const target = insight.target
  return <section className={'profile-insight' + (teacher ? ' teacher-insight-panel' : ' panel')} aria-label="综合能力画像">
    <div className="panel-header">
      <div>
        <h2 className="section-title">综合能力画像</h2>
        <p className="muted">{insight.direction || '职业方向待选择'}{target && ' · ' + target.title}</p>
      </div>
      {target?.score != null && <span className="round-pill">岗位匹配 {target.score}%</span>}
    </div>
    {!teacher && insight.evidence_overview && <dl className="insight-overview">
      <div><dt>技能自评</dt><dd>{insight.evidence_overview.self_rated} 项</dd>
        <small>{insight.evidence_overview.self_rated_independent} 项自评可独立应用或以上</small></div>
      <div><dt>测评覆盖</dt><dd>基础 {insight.evidence_overview.foundation_topics} 组</dd>
        <small>应用 {insight.evidence_overview.application_topics} 组</small></div>
      <div><dt>项目记录</dt><dd>{insight.evidence_overview.project_count} 项</dd>
        <small>以项目说明与可复核成果为依据</small></div>
    </dl>}
    <div className="insight-layout">
      <Radar dimensions={insight.dimensions} active={item?.key} />
      <div className="insight-options">
        <div className="insight-tabs" role="group" aria-label="能力证据">
          {insight.dimensions.map((dimension, i) => <button type="button" key={dimension.key}
            className="secondary-button" aria-pressed={item?.key === dimension.key} onClick={() => choose(dimension.key)}>
            <span aria-hidden="true">{i + 1}</span>{dimension.label}
            <small>{dimension.score == null ? '待补充' : dimension.score + dimension.scale}</small>
          </button>)}
        </div>
        {item && <div className="insight-evidence" aria-live="polite">
          <strong>{item.label}</strong>
          {item.evidence.map(evidence => <p key={evidence}>{evidence}</p>)}
          {item.key === 'skills' && insight.skills.map(skill => <p key={skill.name}>{skill.name} · {skillLevels[skill.level - 1]}</p>)}
          {item.key === 'assessment' && insight.assessments.map(result => <p key={result.topic + (result.paper ?? 'foundation')}>{result.topic} · {result.paper === 'application' ? '应用卷' : '基础卷'} · {result.score}/{result.total} · {dateLabel(result.updated)}</p>)}
          {item.key === 'growth' && <p>阶段成果 {insight.growth.milestones} 项</p>}
          {item.key === 'match' && target?.breakdown.map(row => <p key={row.skill}>
            {row.skill} · {row.level ? '自评 ' + row.level + ' 级' : '未自评'} / {row.explicit ? '要求' : '参考'} {row.target} 级
          </p>)}
        </div>}
      </div>
    </div>
    <p className="muted insight-scale-note">各项分值用途不同，未评估的维度留空，不合成总能力分。</p>
    {insight.projects?.length ? <details className="insight-projects"><summary>项目证据 · {insight.projects.length} 项</summary>
      {insight.projects.map((project, i) => <article key={i}><strong>{project.name}</strong><p>{project.detail}</p></article>)}
    </details> : null}
    {!teacher && insight.actions?.length
      ? <InsightActions key={insight.generated_at} actions={insight.actions} />
      : <div className="insight-next"><strong>下一步练习</strong>{insight.suggestions.map(suggestion => <p key={suggestion}>{suggestion}</p>)}
        {!teacher && <Link className="text-button" to="/app/growth">打开职业成长</Link>}
      </div>}
    {!teacher && <CareerPoster direction={insight.direction} dimensions={insight.dimensions} matchScore={target?.score} />}
  </section>
}
