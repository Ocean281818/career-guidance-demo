import { useEffect, useState } from 'react'
import { apiFetch } from '../lib/api'
import { errorMessage, type Skill } from '../lib/student'
import { RequestError } from './PageState'
type Group = { id: number; name: string; teacher?: string; code?: string; note?: string }
type Stats = {
  students: { id: number; name: string; skills: Skill[]; target: string; note: string; missing: string[]; projects?: {name:string;detail:string}[]; assessments?: {topic:string;score:number;total:number;updated:string}[]; growth_progress?:number; growth_milestones?:number }[]
  gaps: { name: string; missing: number; total: number }[]
  targets: Record<string, number>
}
type Market = { sample_count:number; salary_disclosed:number; salary_disclosure_rate:number|null; signal:string; skills:{name:string;count:number;rate:number}[]; cities:{name:string;count:number}[]; months:{month:string;count:number}[]; sources:string[] }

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
      <section className="panel">
        <h2>{teacher ? '班级学情' : '我的班级'}</h2>
        <p className="muted">
          {teacher
            ? '将班级码分享给学生。只有主动加入的学生会出现在这里。'
            : '加入后，任课教师可查看姓名、技能自评、职业目标和目标技能差距。简历、面试、测评答案和联系方式不会共享。'}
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
  const [advice, tell] = useState('')
  const [busy, wait] = useState(false)
  const [saved, done] = useState(0)
  const [market, setMarket] = useState<Market>()
  const path = '/classes/' + id
  useEffect(() => {
    apiFetch<Stats>(path)
      .then(set)
      .catch((e) => error(errorMessage(e)))
    apiFetch<Market>(path + '/market')
      .then(setMarket)
      .catch((e) => error(errorMessage(e)))
  }, [path])
  async function submit(sid?: number, note?: string) {
    wait(true)
    done(0)
    error('')
    try {
      if (sid) {
        await apiFetch(path + '/notes/' + sid, { method: 'PUT', body: JSON.stringify({ text: note }) })
        done(sid)
      } else tell((await apiFetch<{ advice: string }>(path + '/advice', { method: 'POST' })).advice)
    } catch (e) {
      error(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="panel">
      <RequestError message={err} />
      {!stats ? null : (
        <>
          <h2>学习概况 · {stats.students.length} 人</h2>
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
              <h3>待提升或未自评</h3>
              {stats.gaps.map((g) => (
                <div key={g.name}>
                  <p>
                    {g.name}　{g.missing} / {g.total} 人
                  </p>
                  <progress max={g.total} value={g.missing} />
                </div>
              ))}
              <p className="muted">按设置该技能为岗位要求的学生统计。未自评不代表未掌握。</p>
              {!!stats.gaps.length && (
                <button disabled={busy} className="secondary-button" onClick={() => submit()}>
                  生成 AI 教学建议
                </button>
              )}
            </div>
          </div>
          {advice && <p className="notice">{advice}</p>}
          {market && <section className="class-market learning-line">
            <div className="panel-header"><div><h3>公开就业市场</h3><p className="muted">只统计公开岗位样本，不使用学生收藏、意向或测评推断供需。</p></div><span className="round-pill">{market.sample_count} 个样本</span></div>
            <p className="muted">{market.signal}</p>
            <div className="market-grid">
              <div><strong>热门技能</strong>{market.skills.slice(0, 6).map(item => <p key={item.name}>{item.name}　{item.count} 个岗位 · {item.rate}%</p>)}</div>
              <div><strong>城市分布</strong>{market.cities.slice(0, 6).map(item => <p key={item.name}>{item.name}　{item.count} 个岗位</p>)}</div>
            </div>
            <p className="muted">薪资披露率：{market.salary_disclosure_rate == null ? '暂无样本' : market.salary_disclosure_rate + '%'}</p>
          </section>}
          {stats.students.map((s) => (
            <details key={s.id} className="learning-line explain">
              <summary>
                {s.name} · {s.target || '待选择目标'}
              </summary>
              <p>技能自评　{s.skills.map((v) => v.name + ' ' + v.level + ' 级').join('、') || '暂无'}</p>
              <p>待提升或待确认　{s.missing.join('、') || '暂无记录'}</p>
              <p>成长进度　{s.growth_progress || 0} 周 · {s.growth_milestones || 0} 项阶段成果</p>
              <p>项目证据　{s.projects?.map(project => project.name).join('、') || '暂无项目记录'}</p>
              <p>测评汇总　{s.assessments?.length ? s.assessments.slice(0, 4).map(item => item.topic + ' ' + item.score + '/' + item.total).join('、') : '暂无测评记录'}</p>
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
        </>
      )}
    </section>
  )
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
