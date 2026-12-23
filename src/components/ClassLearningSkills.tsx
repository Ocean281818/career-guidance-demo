import { useEffect, useState } from 'react'
import { apiFetch } from '../lib/api'
import { errorMessage } from '../lib/student'
import { RequestError } from './PageState'

type Catalog = { categories: Record<string, string[]>; limit: number }

export function ClassLearningSkills({ id, initial, onSaved }: {
  id: number
  initial: string[]
  onSaved: (skills: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState(initial)
  const [catalog, setCatalog] = useState<Catalog>()
  const [catalogError, setCatalogError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!open || catalog) return
    const controller = new AbortController()
    setCatalogError('')
    apiFetch<Catalog>('/classes/learning-skills/catalog', { signal: controller.signal })
      .then(setCatalog)
      .catch(problem => { if (!controller.signal.aborted) setCatalogError(errorMessage(problem)) })
    return () => controller.abort()
  }, [open, catalog, attempt])

  const dirty = initial.length !== selected.length || selected.some(skill => !initial.includes(skill))

  async function save(skills: string[]) {
    setPending(true)
    setError('')
    setMessage('')
    try {
      const result = await apiFetch<{ skills: string[] }>('/classes/' + id + '/learning-skills', {
        method: 'PUT', body: JSON.stringify({ skills }),
      })
      setSelected(result.skills)
      onSaved(result.skills)
      setMessage(result.skills.length ? '已计入班级想学技能统计。' : '已撤回，你的选择已从班级统计中移除。')
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setPending(false)
    }
  }

  return <details className="class-sharing class-interest-editor" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>我想学的技能 · {initial.length ? '已提交 ' + initial.length + ' 项' : '自愿填写'}</summary>
    <p className="muted">个人选项只计入本班汇总，老师可将汇总用于 AI 教学建议。教师名单不显示个人选项，随时可撤回，退班后也会移除。</p>
    {!!initial.length && <p className="class-interest-selection">已提交　{initial.join('、')}</p>}
    {!catalog && !catalogError && open && <p role="status" className="muted">正在读取技能选项…</p>}
    <RequestError message={catalogError} retry={() => setAttempt(value => value + 1)} />
    {catalog && <form onSubmit={event => { event.preventDefault(); void save(selected) }}>
      <p className="muted">可选 {catalog.limit} 项，当前选择 {selected.length} 项。</p>
      <div className="class-interest-categories">
        {Object.entries(catalog.categories).map(([category, skills]) => <fieldset key={category} className="unstyled-fieldset" disabled={pending}>
          <legend>{category}</legend>
          <div className="class-interest-options">{skills.map(skill => {
            const checked = selected.includes(skill)
            return <label className="checkbox-label" key={skill}>
              <input type="checkbox" checked={checked} disabled={!checked && selected.length >= catalog.limit} onChange={() => {
                setSelected(previous => checked ? previous.filter(item => item !== skill) : [...previous, skill])
                setMessage('')
              }} />
              {skill}
            </label>
          })}</div>
        </fieldset>)}
      </div>
      <div className="header-actions class-actions">
        <button type="submit" className="primary-button" disabled={pending || !dirty}>
          {pending ? '正在保存…' : '保存想学技能'}
        </button>
        {!!initial.length && <button type="button" className="secondary-button" disabled={pending} onClick={() => void save([])}>撤回全部</button>}
      </div>
    </form>}
    <RequestError message={error} />
    {message && <p role="status" className="notice">{message}</p>}
  </details>
}
