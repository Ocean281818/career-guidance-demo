import { useId, useState, type ReactNode } from 'react'

type Skill = { name: string; level: number; max: number; detail: string }

type Props = {
  title: string
  description: string
  skills: Skill[]
  actions: ReactNode
}

export function RoadmapSkills({ title, description, skills, actions }: Props) {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? skills : skills.slice(0, 4)

  return <section className="roadmap-skills" aria-labelledby={id}>
    <header className="panel-header">
      <div><h3 id={id}>{title}</h3><p className="muted">{description}</p></div>
      <div className="header-actions">{actions}</div>
    </header>
    {visible.length ? <ul className="roadmap-skill-grid" id={id + '-list'}>
      {visible.map(skill => <li className="skill-meter" key={skill.name}>
        <strong>{skill.name}</strong>
        <progress aria-label={skill.name + ' 自评'} value={Math.min(skill.level, skill.max)} max={skill.max} />
        <span>{skill.detail}</span>
      </li>)}
    </ul> : <p className="muted">暂无可对照的技能。</p>}
    {skills.length > 4 && <button className="text-button roadmap-skills-more" type="button"
      aria-expanded={expanded} aria-controls={id + '-list'} onClick={() => setExpanded(value => !value)}>
      {expanded ? '收起技能' : '查看全部 ' + skills.length + ' 项技能'}
    </button>}
  </section>
}
