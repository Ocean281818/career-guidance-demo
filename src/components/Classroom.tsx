import { useEffect, useState } from 'react'
import { apiFetch } from '../lib/api'
import { errorMessage, skillLevels, type ProfileInsight, type Skill } from '../lib/student'
import { InsightPanel } from './InsightPanel'
import { ClassInterestSummary, ClassMarket, type ClassInterests } from './ClassMarket'
import { ClassLearningSkills } from './ClassLearningSkills'
import { RequestError } from './PageState'
import './classroom.css'

type Group = {
  id: number
  name: string
  teacher?: string
  code?: string
  note?: string
  profile_shared?: boolean | number
  project_summary?: string
  learning_skills?: string[]
}
type Student = {
  id: number
  name: string
  skills: Skill[]
  target: string
  note: string
  missing: string[]
  profile_shared: boolean
}
type Stats = {
  students: Student[]
  gaps: { name: string; missing: number; total: number; meets: number; below: number; unknown: number }[]
  targets: Record<string, number>
  learning_interests: ClassInterests
  insights: { shared: number; assessed: number; active_growth: number; levels: { level: number; count: number }[] }
}

const sharingNote = '共享后，本班任课教师可查看能力雷达图、测评成绩、职业目标与成长进度，以及你在下方确认的项目摘要。简历授权独立设置。面试对话、测评答案和联系方式为私密内容。'

function SharingForm({ group, onSaved }: { group: Group; onSaved: (enabled: boolean, summary: string) => void }) {
  const [summary, setSummary] = useState(group.project_summary ?? '')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  async function save(enabled: boolean) {
    setPending(true)
    setError('')
    setSaved('')
    try {
      const value = enabled ? summary.trim().normalize('NFKC') : ''
      await apiFetch('/classes/' + group.id + '/profile-sharing', {
        method: 'PUT',
        body: JSON.stringify({ enabled, project_summary: value }),
      })
      setSummary(value)
      onSaved(enabled, value)
      setSaved(enabled ? '已向本班任课教师共享' : '已收回本班画像访问权')
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setPending(false)
    }
  }

  return <details className="class-sharing">
    <summary>画像共享 · {group.profile_shared ? '已共享' : '仅基础学情'}</summary>
    <p className="muted">{sharingNote}</p>
    <form onSubmit={event => { event.preventDefault(); void save(true) }}>
      <label>教师可见的项目摘要（选填）
        <textarea rows={3} maxLength={400} value={summary} onChange={event => setSummary(event.target.value)}
          placeholder="项目名称、个人贡献和成果。请移除联系信息和私密内容。" />
      </label>
      <div className="header-actions class-actions">
        <button className="primary-button" disabled={pending} type="submit">
          {pending ? '正在保存…' : group.profile_shared ? '更新共享内容' : '确认共享完整画像'}
        </button>
        {group.profile_shared ? <button className="secondary-button" disabled={pending} type="button"
          onClick={() => void save(false)}>收回画像共享</button> : null}
      </div>
    </form>
    <RequestError message={error} />
    {saved && <p role="status">{saved}</p>}
  </details>
}

export function Classroom({ teacher = false }: { teacher?: boolean }) {
  const [groups, set] = useState<Group[]>()
  const [id, select] = useState(0)
  const [text, edit] = useState('')
  const [err, error] = useState('')
  const [busy, wait] = useState(false)
  async function load(path?: string, method = 'POST') {
    wait(true)
    error('')
    try {
      if (path)
        await apiFetch(path, { method, body: method === 'POST' ? JSON.stringify({ name: text }) : undefined })
      const rows = await apiFetch<Group[]>('/classes')
      set(rows)
      select(rows[0]?.id ?? 0)
      edit('')
    } catch (e) {
      error(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  return (
    <div className={teacher ? 'page learning' : 'learning'}>
      {teacher && <header className="page-header">
        <div><h1>班级学情</h1><p className="muted">查看班级学情、学生想学技能与岗位需求。</p></div>
      </header>}
      <section className="panel">
        <h2 className="section-title">{teacher ? '班级管理' : '我的班级'}</h2>
        <p className="muted">
          {teacher
            ? '将班级码分享给学生。只有主动加入的学生会出现在这里。'
            : '加入后，任课教师可查看姓名、技能自评、职业目标和目标技能差距。你可以按班级选择共享完整画像，也可以单独提交想学技能。'}
        </p>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault()
            void load(teacher ? '/classes' : '/classes/join')
          }}
        >
          <label>
            {teacher ? '班级名称' : '教师提供的班级码'}
            <input
              required
              maxLength={60}
              value={text}
              onChange={(e) => edit(e.target.value)}
              placeholder={teacher ? '例如，人工智能 2601' : '12 位班级码'}
            />
          </label>
          <button className="primary-button" disabled={busy || !text.trim()}>
            {teacher ? '创建班级' : '同意并加入'}
          </button>
        </form>
        <RequestError message={err} />
        {teacher && !!groups?.length && (
          <div className="learning-line">
            <label>
              当前班级
              <select value={id} onChange={(e) => select(Number(e.target.value))}>
                {groups.map((g) => (
                  <option value={g.id} key={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <p>
              班级码　<strong>{groups.find((g) => g.id === id)?.code}</strong>
            </p>
          </div>
        )}
        {!teacher &&
          groups?.map((g) => (
            <div key={g.id} className="learning-line">
              <h3>
                {g.name} · {g.teacher}
              </h3>
              <p>{g.note || '教师的个人指导将在这里显示。'}</p>
              <SharingForm group={g} onSaved={(enabled, summary) => set(rows => rows?.map(row =>
                row.id === g.id ? { ...row, profile_shared: enabled, project_summary: summary } : row
              ))} />
              <ClassLearningSkills id={g.id} initial={g.learning_skills ?? []} onSaved={skills => set(rows => rows?.map(row =>
                row.id === g.id ? { ...row, learning_skills: skills } : row
              ))} />
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => {
                  if (confirm('退出后教师不再能通过此班级查看你的资料，指导留言将删除。'))
                    void load('/classes/' + g.id, 'DELETE')
                }}
              >
                退出班级
              </button>
            </div>
          ))}
      </section>
      {teacher && !!id && <Report key={id} id={id} />}
    </div>
  )
}
function Report({ id }: { id: number }) {
  const [stats, set] = useState<Stats>()
  const [err, error] = useState('')
  const [busy, wait] = useState(false)
  const [saved, done] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const path = '/classes/' + id
  useEffect(() => {
    const controller = new AbortController()
    apiFetch<Stats>(path, { signal: controller.signal })
      .then(set)
      .catch((e) => { if (!controller.signal.aborted) error(errorMessage(e)) })
    return () => controller.abort()
  }, [path, refresh])
  async function submit(sid: number, note: string) {
    wait(true)
    done(0)
    error('')
    try {
      await apiFetch(path + '/notes/' + sid, { method: 'PUT', body: JSON.stringify({ text: note }) })
      set(current => current && { ...current, students: current.students.map(s => s.id === sid ? { ...s, note } : s) })
      done(sid)
    } catch (e) {
      error(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  function reload() {
    error('')
    set(undefined)
    setRefresh(value => value + 1)
  }

  return <>
    <section className="panel">
      <RequestError message={err} retry={!stats ? reload : undefined} />
      {!stats && !err && <p role="status" className="muted">正在读取班级学情…</p>}
      {stats && <>
        <div className="panel-header">
          <h2>学习概况 · {stats.students.length} 人</h2>
          <div className="header-actions">
            <button type="button" className="secondary-button" onClick={reload}>
              刷新学情
            </button>
          </div>
        </div>
        <dl className="class-overview">
          <div><dt>已共享完整画像</dt><dd>{stats.insights.shared} 人</dd></div>
          <div><dt>已完成测评</dt><dd>{stats.insights.assessed} 人</dd></div>
          <div><dt>已记录成长成果</dt><dd>{stats.insights.active_growth} 人</dd></div>
        </dl>
        <p className="muted">测评和成长人数依据已共享画像的学情汇总。</p>
        <div className="learning-split">
          <div>
            <h3>职业目标</h3>
            {Object.entries(stats.targets).map(([k, v]) => (
              <p key={k}>
                {k} · {v} 人
              </p>
            ))}
            {!Object.keys(stats.targets).length && <p>暂无目标记录</p>}
          </div>
          <div>
            <h3>目标岗位技能差距</h3>
            {stats.gaps.map((g) => (
              <div className="class-gap" key={g.name}>
                <p>
                  <strong>{g.name}</strong><span className="muted"> {g.total} 人涉及</span>
                </p>
                <div className="class-gap-bar" aria-hidden="true">
                  <span style={{ flex: g.meets }} />
                  <span style={{ flex: g.below }} />
                  <span style={{ flex: g.unknown }} />
                </div>
                <p className="muted">自评达标 {g.meets} 人 · 有差距 {g.below} 人 · 未自评 {g.unknown} 人</p>
              </div>
            ))}
            {!stats.gaps.length && <p className="muted">学生选择目标岗位后显示技能差距。</p>}
          </div>
        </div>
        <ClassInterestSummary count={stats.students.length} interests={stats.learning_interests} />
        <div className="learning-line class-levels">
          <h3>技能自评等级</h3>
          {stats.insights.levels.length ? <p className="muted">{stats.insights.levels.map(level =>
            skillLevels[level.level - 1] + ' ' + level.count + ' 项').join(' · ')}</p>
            : <p className="muted">暂无自评记录。</p>}
        </div>
      </>}
    </section>
    {stats && <ClassMarket id={id} canAdvise={stats.gaps.some(gap => gap.missing > 0) || stats.learning_interests.respondents > 0} />}
    {stats && <section className="panel">
      <h2>学生与一对一指导</h2>
      {!stats.students.length && <p className="muted">将班级码发给学生，学生加入后可查看学情。</p>}
      {stats.students.map(s => (
        <details key={s.id} className="learning-line explain">
          <summary>
            {s.name} · {s.target || '待选择目标'}
          </summary>
          <p>技能自评　{s.skills.map((v) => v.name + ' ' + v.level + ' 级').join('、') || '暂无'}</p>
          <p>待提升或待确认　{s.missing.join('、') || '暂无记录'}</p>
          {s.profile_shared && <SharedInsight key={s.id} path={path + '/students/' + s.id + '/profile'} />}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit(s.id, String(new FormData(e.currentTarget).get('note') || ''))
            }}
          >
            <label>
              一对一指导
              <textarea maxLength={600} name="note" defaultValue={s.note} onChange={() => done(0)} />
            </label>
            <button className="secondary-button" disabled={busy}>
              保存给学生
            </button>
            {saved === s.id && <span role="status"> 已更新至学生的班级页</span>}
          </form>
        </details>
      ))}
    </section>}
  </>
}

function SharedInsight({ path }: { path: string }) {
  const [open, setOpen] = useState(false)
  const [insight, setInsight] = useState<(ProfileInsight & { project_summary: string })>()
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setError('')
    setInsight(undefined)
    apiFetch<ProfileInsight & { project_summary: string }>(path, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setInsight(value) })
      .catch((problem: unknown) => { if (!controller.signal.aborted) setError(errorMessage(problem)) })
    return () => controller.abort()
  }, [path, open, version])

  return <div className="class-shared-insight">
    <div className="header-actions">
      <button type="button" className="secondary-button" aria-expanded={open}
        onClick={() => { setInsight(undefined); setError(''); setOpen(value => !value) }}>
        {open ? '收起能力画像' : '查看能力画像'}
      </button>
      {open && insight && <button type="button" className="text-button" onClick={() => setVersion(value => value + 1)}>刷新画像</button>}
    </div>
    {open && (insight ? <>
      <InsightPanel insight={insight} teacher />
      {insight.project_summary && <section className="class-project-summary">
        <h3>学生共享的项目摘要</h3><p>{insight.project_summary}</p>
      </section>}
    </> : error ? <RequestError message={error} retry={() => setVersion(value => value + 1)} />
      : <p role="status" className="muted">正在读取已授权的能力画像…</p>)}
  </div>
}

export function Usage({ actions }: { actions: Record<string, string> }) {
  const [data, set] = useState<{
    active: number
    rows: { day: string; action: string; events: number; people: number }[]
  }>()
  const [err, error] = useState('')
  const [kind, filter] = useState('')
  useEffect(() => {
    apiFetch<typeof data>('/admin/usage')
      .then(set)
      .catch((e) => error(errorMessage(e)))
  }, [])
  const rows = data?.rows.filter((r) => !kind || r.action === kind) ?? []
  function download() {
    const csv = [
      '日期（北京时间）,操作,次数,独立账号数',
      ...rows.map((r) => [r.day, actions[r.action] || r.action, r.events, r.people].join(',')),
    ].join('\r\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
    link.download = '使用统计.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
  }
  return (
    <section className="panel learning">
      <h2>过去 7 天活跃成员 · {data?.active ?? '…'}</h2>
      <p className="muted">统计不包含管理员，导出文件不包含姓名、账号或用户内容。</p>
      <div className="inline-form">
        <label>
          功能
          <select value={kind} onChange={(e) => filter(e.target.value)}>
            <option value="">全部功能</option>
            {Array.from(new Set(data?.rows.map((r) => r.action))).map((v) => (
              <option key={v} value={v}>
                {actions[v] || v}
              </option>
            ))}
          </select>
        </label>
        <button className="secondary-button" disabled={!rows.length} onClick={download}>
          导出每日统计 CSV
        </button>
      </div>
      {rows.slice(0, 5).map((r) => (
        <p key={r.day + r.action}>
          {r.day}　{actions[r.action] || r.action}　{r.people} 人 · {r.events} 次
        </p>
      ))}
      <RequestError message={err} />
    </section>
  )
}
