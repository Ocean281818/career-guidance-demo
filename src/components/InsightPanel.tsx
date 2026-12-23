import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { type InsightDimension, type ProfileInsight, dateLabel, skillLevels } from '../lib/student'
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
          {item.key === 'assessment' && insight.assessments.map(result => <p key={result.topic}>{result.topic} · {result.score}/{result.total} · {dateLabel(result.updated)}</p>)}
          {item.key === 'growth' && <p>阶段成果 {insight.growth.milestones} 项</p>}
          {item.key === 'match' && target?.breakdown.map(row => <p key={row.skill}>
            {row.skill} · {row.level ? '自评 ' + row.level + ' 级' : '未自评'} / {row.explicit ? '要求' : '参考'} {row.target} 级
          </p>)}
        </div>}
      </div>
    </div>
    {insight.projects?.length ? <details className="insight-projects"><summary>项目证据 · {insight.projects.length} 项</summary>
      {insight.projects.map((project, i) => <article key={i}><strong>{project.name}</strong><p>{project.detail}</p></article>)}
    </details> : null}
    <div className="insight-next"><strong>下一步练习</strong>{insight.suggestions.map(suggestion => <p key={suggestion}>{suggestion}</p>)}
      {!teacher && <Link className="text-button" to="/app/growth">打开职业成长</Link>}
    </div>
    {!teacher && <CareerPoster direction={insight.direction} dimensions={insight.dimensions} matchScore={target?.score} />}
  </section>
}
