import { Link } from 'react-router-dom'
import { type Match, skillLevels } from '../lib/student'
import { Icon } from './Icon'
import './job-match.css'

const timeLabels = { unspecified: '企业未明确', eligible: '时间符合', ineligible: '时间不足', unknown: '时间待确认' }
const timeUnits = { days_per_week: ['每周出勤', '天'], minimum_months: ['连续实习', '个月'] } as const
const scoreLabels = { required: '必备技能自评', projects: '项目关键词', experience: '实习、竞赛与作品关键词', preferred: '加分技能' }
const preferenceLabels = { city: '意向城市', target: '意向岗位', interests: '兴趣领域' }
const preferenceStatuses = { not_set: '未填写偏好', not_available: '岗位未提供信息', keyword_match: '关键词一致', review: '需核对' }

export function JobMatchPanel({ match }: { match: Match }) {
  const counts = match.skill_counts
  const hasBreakdown = !!match.breakdown?.length
  const skills = match.breakdown ?? []
  const skillDetail = (skill: string[]) => skill.length ? skill.slice(0, 3).join('、') + (skill.length > 3 ? ' 等' : '') : '暂无'
  const checks = match.time_checks ?? []
  const preferences = (match.preference_checks ?? []).filter(row => row.status !== 'not_set')
  return <section className="match-result job-match" aria-label="岗位匹配分析">
    <div className="panel-header"><h3><Icon name="spark" />岗位匹配分析</h3><span className={match.time_status}>{timeLabels[match.time_status]}</span></div>
    <p>匹配度反映已记录的能力与经历对照。实习时间独立判断，仅供准备申请时参考。</p>
    {hasBreakdown && counts ? <dl className="job-match-grid">
      <div><dt>达到目标</dt><dd>{counts.met} 项</dd><small>{skillDetail(match.matched_skills)}</small></div>
      <div><dt>需要练习</dt><dd>{counts.below} 项</dd><small>{skillDetail(skills.filter(row => 0 < row.level && row.level < row.target).map(row => row.skill))}</small></div>
      <div><dt>尚未自评</dt><dd>{counts.unreported} 项</dd><small>{skillDetail(match.unreported ?? [])}</small></div>
    </dl> : <p className="muted">岗位缺少明确的必备技能，暂无法计算匹配度。</p>}
    {hasBreakdown && !match.has_profile && <p>保存技能自评或经历后，可查看匹配度。</p>}
    <div className="job-match-block">
      <strong>最低实习时间</strong>
      {checks.length ? <ul>
        {checks.map(row => <li key={row.key}>
          <span>{timeUnits[row.key][0]}至少 {row.required} {timeUnits[row.key][1]}</span>
          <span>{row.available == null ? '你的资料尚未填写' : `已填 ${row.available} ${timeUnits[row.key][1]} · ${timeLabels[row.status]}`}</span>
        </li>)}
      </ul> : match.time_reasons.map(reason => <p key={reason}>{reason}</p>)}
    </div>
    {!!match.qualification_checks?.length && <details className="explain job-match-block">
      <summary>学历与项目经验</summary>
      {match.qualification_checks.map(row => <p key={row.key}><strong>{row.key === 'education' ? '学历专业' : '项目经验'}</strong> · {row.requirement || '岗位分析未提供相关要求'}。
        {row.has_material ? '你的资料已有相关类型的材料，请对照原文核验。' : '你的资料暂无该类材料，可在个人资料补充。'}
      </p>)}
      {counts && hasBreakdown && <p className="muted">
        必备技能关联 · 项目材料提及 {counts.project_mentions} 项，实习、竞赛与作品提及 {counts.experience_mentions} 项。
      </p>}
      <p className="muted">这些要求目前由本人核对，系统不根据文本关键词认定资格。</p>
    </details>}
    {hasBreakdown && <details className="explain job-match-block">
      <summary>查看逐项差距与计分依据</summary>
      {match.has_profile && !!match.score_parts?.length && <ul>
        {match.score_parts.map(part => <li key={part.key}><span>{scoreLabels[part.key]}</span><span>{part.points} / {part.maximum} 分</span></li>)}
      </ul>}
      <p>未自评的技能不计掌握分。项目和其他经历的关键词是找材料的线索，无法直接证明熟练度。</p>
      {skills.map(row => <div key={row.skill} className="skill-meter"><strong>{row.skill}</strong>
        <progress aria-label={row.skill + ' 技能对照'} max={row.target} value={Math.min(row.level, row.target)} />
        <span>{skillLevels[row.level - 1] || '未自评'} → {skillLevels[row.target - 1]}{row.explicit ? '' : '（参考）'}{row.project ? ' · 项目提及' : ''}{row.experience ? ' · 实践提及' : ''}</span>
      </div>)}
      {!!match.bonus?.length && <p>已记录的加分技能 · {match.bonus.join('、')}</p>}
    </details>}
    <div className="job-match-block">
      <strong>我的偏好</strong>
      {preferences.length ? <ul>{preferences.map(row => <li key={row.key}>
        <span>{preferenceLabels[row.key]}</span><span>{preferenceStatuses[row.status]}</span>
      </li>)}</ul> : <p>可在个人资料填写城市、岗位与兴趣，用于关键字对照。</p>}
      <p className="muted">仅本人可见，不计入岗位匹配度或教师推荐条件。</p>
    </div>
    {match.has_profile && hasBreakdown && <div className="job-match-block">
      <strong>下一步准备</strong>
      <p>{match.time_status === 'ineligible' ? '当前实习时间尚未达到要求。请先核实到岗安排，或对照其他岗位。' : match.time_status === 'unknown' ? '请先在个人资料补全实习时间，再核对这个岗位。' : match.learning_suggestion}</p>
    </div>}
    <Link className="text-button" to="/app/profile#profile-form">更新技能和实习时间 <Icon name="arrow" size={16} /></Link>
  </section>
}
