import { DetailedGuide, JobOutlook,type Plan } from './YearPlan'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import { errorMessage, dateLabel, getProfile, saveProfile, type Match, type StudentJob } from '../lib/student'
import { jobTitle, companyName } from '../lib/jobDisplay'
import { RequestError } from './PageState'
import { Icon } from './Icon'

type Stage = {
  id: number
  stage: number
  plan: Plan
  proof: string[]
  updated: string
}
type Goal = { job: StudentJob; match: Match; stages: Stage[] }
export function Target({ compact = false }: { compact?: boolean }) {
  const [item, set] = useState<Goal | null>()
  const [err, error] = useState('')
  const [preview,viewWeek]=useState<number>()
  const [proof, write] = useState('')
  const [busy, working] = useState(false)
  const [all, expand] = useState(false)
  const [message, tell] = useState('')
  useEffect(() => {
    apiFetch<Goal | null>('/target')
      .then(set)
      .catch((e) => error(errorMessage(e)))
  }, [])
  if (!item)
    return err ? (
      <RequestError message={err} />
    ) : compact || item === undefined ? null : (
      <Link className="panel first-step" to="/app/jobs">
        <span className="tile">
          <Icon name="jobs" />
        </span>
        <div>
          <h3>从一个心仪岗位开始</h3>
          <p>按岗位差距制定年度路线，逐月细化练习。</p>
        </div>
        <Icon name="next" />
      </Link>
    )
  const { job, match, stages } = item
  const stage = stages[0]
  const week = stage?.proof.length ?? 0
  const task = stage?.plan.weeks[week]
  const shown=preview??week
  const shownTask=stage?.plan.weeks[shown]
  const title = jobTitle(job)
  const status = task
    ? '第 ' + stage.stage + ' 月 · 第 ' + (week + 1) + ' 周 · ' + task.title
    : stage
      ? '本月已完成，准备下个月'
      : '制定年度路线与首月任务'
  async function act(fn: () => Promise<void>) {
    working(true)
    error('')
    tell('')
    try {
      await fn()
    } catch (e) {
      error(errorMessage(e))
    } finally {
      working(false)
    }
  }
  if (compact)
    return (
      <Link className="panel first-step" to="/app/growth">
        <span className="tile">
          <Icon name="jobs" />
        </span>
        <div>
          <h3>{title}</h3>
          <p>{status}</p>
        </div>
        <Icon name="next" />
      </Link>
    )
  return (
    <section className="panel learning target">
      <div className="panel-header">
        <span className="round-pill">我的目标 · {companyName(job)}</span>
        <button
          className="text-button"
          disabled={busy}
          onClick={() =>
            act(async () => {
              await apiFetch('/target', { method: 'DELETE' })
              set(null); viewWeek(undefined);write('')
            })
          }
        >
          取消目标并保留进度
        </button>
      </div>
      <h2>{title}</h2>
      <JobOutlook key={stage?.id} direction={job.title} stage={(stage?.stage??1)+(week===4?1:0)} plan={stages[stages.length-1]?.plan} skills={match.missing_skills.length?match.missing_skills:job.analysis.required_skills??[]}/>
      <div className="learning-split">
        <div>
          <h3>{task?'第 '+stage.stage+' 月 · 每周任务':status}</h3>
          {task&&<div className="weeks" aria-label="本月任务">{stage.plan.weeks.map((w,i)=>
          <button type="button" key={i} className="secondary-button" disabled={busy} aria-pressed={i===shown} onClick={()=>viewWeek(i)}>
            {i<week&&<Icon name="check" size={14}/>}第 {i+1} 周</button>)}</div>}
          {task ? (
            <>
              <strong>{shownTask.title}</strong>
              <p>{shownTask.task}</p>
              <p className="muted">验收标准 · {shownTask.result}</p>
              <DetailedGuide direction={job.title} phase={0} step={shownTask} skills={match.missing_skills.length?match.missing_skills:job.analysis.required_skills??[]}/>
              {shown!==week?<>{stage.proof[shown]&&<p className="notice">{stage.proof[shown]}</p>}<button className="text-button" onClick={()=>viewWeek(undefined)}>返回第 {week+1} 周</button></>:<>
              <textarea
                aria-label="本周项目成果"
                rows={3}
                maxLength={800}
                value={proof}
                onChange={(e) => write(e.target.value)}
                placeholder="我的实践、结果或作品链接"
                disabled={busy}
              />
              <button
                className="primary-button"
                disabled={busy || proof.trim().length < 3}
                onClick={() =>
                  act(async () => {
                    set(
                      await apiFetch<Goal>('/stages/' + stage.id + '/proof', {
                        method: 'POST',
                        body: JSON.stringify({ week, text: proof }),
                      }),
                    )
                    viewWeek(undefined);write('')
                  })
                }
              >
                保存本周成果
              </button></>}
            </>
          ) : (
            <>
              <p>结合自评、近期测评和面试反馈，只把接下来一个月的任务细化到每周。</p>
              <button
                className="primary-button"
                disabled={busy}
                onClick={() =>
                  act(async () => set(await apiFetch<Goal>('/target/' + job.id + '/stage', { method: 'POST' })))
                }
              >
                <Icon name="spark" />
                {busy ? '正在制定计划…' : stage ? '细化第 ' + (stage.stage+1) + ' 月任务' : '生成年度计划'}
              </button>
            </>
          )}
        </div>
        <div>
          <h3>岗位技能差距</h3>
          {match.breakdown?.slice(0, all ? undefined : 4).map((s) => (
            <div className="skill-meter" key={s.skill}>
              <strong>{s.skill}</strong>
              <progress value={Math.min(s.level, s.target)} max={s.target} />
              <small>
                {s.level ? '自评 ' + s.level + ' 级' : '未自评'} · {s.explicit ? '要求' : '参考'} {s.target} 级
              </small>
            </div>
          ))}
          {(match.breakdown?.length ?? 0) > 4 && (
            <p>
              <button className="text-button" onClick={() => expand(!all)}>
                {all ? '收起技能' : '查看全部 ' + match.breakdown?.length + ' 项技能'}
              </button>
            </p>
          )}
          <div className="header-actions"><Link className="text-button" to="/app/profile">
            更新自评
          </Link>

          <Link className="text-button" to={'/app/jobs?job=' + job.id}>
            岗位详情
          </Link></div>
        </div>
      </div>
      {stages
        .filter((s) => s.proof.length)
        .map((s) => (
          <details key={s.id} className="explain">
            <summary>
              第 {s.stage} 月 · 已保存 {s.proof.length} 项成果 · {dateLabel(s.updated)}
            </summary>
            {s.proof.map((detail, i) => (
              <div key={i} className="learning-line">
                <strong>{s.plan.weeks[i].title}</strong>
                <p>{detail}</p>
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      const profile = await getProfile()
                      const name = ('阶段 ' + s.stage + ' · ' + s.plan.weeks[i].title).slice(0, 80)
                      if (profile.projects.some((p) => p.name === name && p.detail === detail))
                        throw Error('已添加过这项成果')
                      if (profile.projects.length >= 12) throw Error('项目已满，请先整理个人资料')
                      await saveProfile({ ...profile, projects: [...profile.projects, { name, detail }] })
                      tell('已加入个人资料，可用于制作简历。')
                    })
                  }
                >
                  加入项目经历
                </button>
              </div>
            ))}
          </details>
        ))}
      <RequestError message={err} />
      {message && <p role="status">{message}</p>}
    </section>
  )
}

type Quiz = {
  topics: Record<string, [string, string[]][]>
  history: { topic: string; score: number; total: number; updated: string }[]
}
type Feedback = { score: number; feedback: { answer: number; why: string; practice?: string }[] }

const topicFocus: Record<string, string> = {
  Python: '读写与函数',
  SQL: '查询与统计',
  机器学习: '验证与指标',
  团队协作: '协作与分工',
  'RAG 与评测': '文档检索与引用',
  工程实践: '排查、测试与交付',
  项目沟通: '需求与进度',
}

export function Assessment() {
  const [data, set] = useState<Quiz>()
  const [topic, choose] = useState('Python')
  const [answers, pick] = useState<number[]>([])
  const [result, mark] = useState<Feedback>()
  const [busy, wait] = useState(false)
  const [err, error] = useState('')
  const load = async () => {
    error('')
    try {
      set(await apiFetch<Quiz>('/assess'))
    } catch (e) {
      error(errorMessage(e))
    }
  }
  useEffect(() => {
    void load()
  }, [])
  const questions = data?.topics[topic] ?? []
  const answered = questions.filter((_, index) => answers[index] !== undefined).length
  const reset = () => {
    pick([])
    mark(undefined)
    error('')
  }
  return (
    <section className="panel learning">
      <h2>能力测评</h2>
      <p className="muted">选一组开始练习，提交后查看逐题解析。结果供个人成长参考，自评和人才推荐可独立使用。</p>
      {!data && !err && <p className="muted" role="status">正在读取题目…</p>}
      {!data && <RequestError message={err} retry={load} />}
      {data && (
        <>
          <div className="topic-grid" role="group" aria-label="测评主题">
            {Object.entries(data.topics).map(([name, items]) => {
              const latest = data.history.find((row) => row.topic === name)
              return (
                <button
                  type="button"
                  key={name}
                  className="topic"
                  aria-pressed={topic === name}
                  disabled={busy}
                  onClick={() => {
                    if (topic === name) return
                    choose(name)
                    reset()
                  }}
                >
                  <strong>{name}</strong>
                  {topicFocus[name] && <span>{topicFocus[name]}</span>}
                  <span>{latest ? `上次 ${latest.score} / ${latest.total} 题` : `${items.length} 题 · 未测`}</span>
                  <progress aria-hidden="true" value={latest?.score ?? 0} max={latest?.total ?? items.length} />
                </button>
              )
            })}
          </div>
          <h3>{topic}</h3>
          {result && <section className="assessment-result" aria-label="测评结果" role="status">
            <div>
              <p className="muted">本次成绩 · 已记录</p>
              <strong className="assessment-result-score">{result.score}<span> / {questions.length} 题</span></strong>
            </div>
            <div>
              <p>答对 {result.score} 题 · 答错 {questions.length - result.score} 题</p>
              <button type="button" className="secondary-button" onClick={reset} disabled={busy}>重新练习</button>
            </div>
          </section>}
          {questions.map(([question, options], index) => {
            const correction = result?.feedback[index]
            const isCorrect = correction?.answer === answers[index]
            return (
              <fieldset className={'unstyled-fieldset learning-line assessment-question' + (result ? ' reviewed' : '')} key={question} disabled={busy || !!result}>
                <legend>{index + 1}. {question}</legend>
                {options.map((option, optionIndex) => {
                  const chosen = answers[index] === optionIndex
                  const correctChoice = correction?.answer === optionIndex
                  const choiceClass = correction
                    ? correctChoice ? ' correct-choice' : chosen ? ' incorrect-choice' : ''
                    : ''
                  return <label className={'checkbox-label assessment-option' + choiceClass} key={option}>
                    <input
                      type="radio"
                      name={'q' + index}
                      checked={chosen}
                      onChange={() => {
                        const next = answers.slice()
                        next[index] = optionIndex
                        pick(next)
                      }}
                    />
                    <span>{option}</span>
                    {correction && (chosen || correctChoice) && <small className="assessment-choice-status">
                      {correctChoice ? (chosen ? '已选 · 正确' : '正确答案') : '已选 · 错误'}
                    </small>}
                  </label>
                })}
                {correction && (
                  <div className={'assessment-feedback ' + (isCorrect ? 'correct' : 'incorrect')}>
                    <p>
                      <strong>
                        {isCorrect
                          ? '回答正确'
                          : '回答错误 · 正确选项：' + options[correction.answer]}
                      </strong>
                      <br />
                      {correction.why}
                    </p>
                    {correction.practice && <p><strong>接下来可以练</strong>　{correction.practice}</p>}
                  </div>
                )}
              </fieldset>
            )
          })}
          <RequestError message={err} />
          {!result && (
            <div className="header-actions">
              <button
              type="button"
              className="primary-button"
              disabled={busy || !questions.length || answered < questions.length}
              onClick={async () => {
                wait(true)
                error('')
                try {
                  mark(
                    await apiFetch<Feedback>('/assess', {
                      method: 'POST',
                      body: JSON.stringify({ topic, answers }),
                    }),
                  )
                  await load()
                } catch (e) {
                  error(errorMessage(e))
                } finally {
                  wait(false)
                }
              }}
            >
              {busy ? '正在提交…' : '提交并查看解析'}
              </button>
              <p className="muted">已答 {answered} / {questions.length} 题</p>
            </div>
          )}
          <h3>最近练习</h3>
          {data.history.length ? (
            data.history.slice(0, 10).map((h, i) => (
              <p className="muted" key={i}>
                {dateLabel(h.updated)}　{h.topic}　答对 {h.score} / {h.total} 题
              </p>
            ))
          ) : (
            <p className="muted">完成第一次测评后，这里会记录你的进步。</p>
          )}
        </>
      )}
    </section>
  )
}

const blank = { direction: '', destination: '', journey: '', advice: '' }
type Story = typeof blank & { mine: number; updated: string }
export function Stories({ editor = false }: { editor?: boolean }) {
  const [stories, set] = useState<Story[]>()
  const [story, edit] = useState(blank)
  const [err, error] = useState('')
  const [busy, wait] = useState(false)
  const [note, tell] = useState('')
  const refresh = async (method?: string) => {
    wait(true)
    error('')
    tell('')
    try {
      if (method)
        await apiFetch('/stories', { method, body: method === 'PUT' ? JSON.stringify(story) : undefined })
      const rows = await apiFetch<Story[]>('/stories')
      set(rows)
      edit(rows.find((s) => s.mine) ?? blank)
      if (method) tell(method === 'PUT' ? '已发布到校友足迹。' : '已撤下分享。')
    } catch (e) {
      error(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void refresh()
  }, [])
  return (
    <div className={editor ? 'page learning' : 'learning'}>
      {editor && <header className="page-header">
        <div><h1>校友足迹</h1><p className="muted">分享自己的毕业去向、实践经历和建议。</p></div>
      </header>}
      {editor && (
        <form
          className="panel form-stack"
          onSubmit={(e) => {
            e.preventDefault()
            void refresh('PUT')
          }}
        >
          <h2>分享我的毕业去向</h2>
          <p className="muted">面向站内用户匿名展示。请只填写自己的经历，避免透露姓名、联系方式和企业内部资料。</p>
          <div className="form-grid">
            <label>
              方向
              <input
                required
                maxLength={60}
                value={story.direction}
                onChange={(e) => edit({ ...story, direction: e.target.value })}
              />
            </label>
            <label>
              毕业去向
              <input
                required
                maxLength={100}
                placeholder="例如，杭州 · 算法工程师"
                value={story.destination}
                onChange={(e) => edit({ ...story, destination: e.target.value })}
              />
            </label>
          </div>
          <label>
            大学期间的关键经历
            <textarea
              required
              minLength={10}
              maxLength={800}
              rows={4}
              value={story.journey}
              onChange={(e) => edit({ ...story, journey: e.target.value })}
            />
          </label>
          <label>
            给学弟学妹的建议
            <textarea
              required
              minLength={2}
              maxLength={400}
              value={story.advice}
              onChange={(e) => edit({ ...story, advice: e.target.value })}
            />
          </label>
          <div className="header-actions">
            <button className="primary-button" disabled={busy || !stories}>
              保存并发布
            </button>
            {stories?.some((s) => s.mine) && (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => {
                  if (confirm('撤下后内容将被删除，确认撤下？')) void refresh('DELETE')
                }}
              >
                撤下分享
              </button>
            )}
          </div>
          {note && <p role="status">{note}</p>}
        </form>
      )}
      <RequestError message={err} />
      <section className="panel">
        <h2>{editor ? '校友分享' : '校友足迹'}</h2>
        {stories?.map((s, i) => (
          <article className="learning-line" key={i}>
            <span className="round-pill">
              {s.direction} · {dateLabel(s.updated)}
            </span>
            <h3>{s.destination}</h3>
            <p>{s.journey}</p>
            <p className="notice">{s.advice}</p>
          </article>
        ))}
        {stories?.length === 0 && (
          <p className="muted">还没有校友分享。校友发布毕业去向、实践经历和建议后，会在这里展示。</p>
        )}
      </section>
    </div>
  )
}
