import { useEffect, useId, useRef, useState } from 'react'
import { apiFetch } from '../lib/api'
import { dateLabel, errorMessage } from '../lib/student'
import { Icon } from './Icon'
import { RequestError } from './PageState'
import './assessment.css'

type Paper = 'foundation' | 'application'
type Question = [text: string, options: string[]]
type Attempt = { topic: string; paper: Paper; score: number; total: number; updated: string }
type Bank = {
  bank: Record<string, { group: string; focus: string; papers: Record<Paper, Question[]> }>
  history: Attempt[]
}
type Feedback = { score: number; total: number; updated: string; feedback: { answer: number; why: string; practice?: string }[] }
type Draft = { index: number; answers: number[]; result?: Feedback }

const papers = [
  { id: 'foundation', label: '基础题', description: '核对核心概念与常用方法' },
  { id: 'application', label: '情境题', description: '在任务场景中选择解决办法' },
] as const
const labelFor = (paper: Paper) => papers.find(item => item.id === paper)?.label ?? '基础题'
const blank: Draft = { index: 0, answers: [], result: undefined }

export function Assessment() {
  const id = useId()
  const questionPanel = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<Bank>()
  const [topic, chooseTopic] = useState('Python')
  const [paper, choosePaper] = useState<Paper>('foundation')
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    apiFetch<Bank>('/assess', { signal: controller.signal })
      .then(setData)
      .catch((e: unknown) => { if (!controller.signal.aborted) setLoadError(errorMessage(e)) })
    return () => controller.abort()
  }, [reload])

  const active = data?.bank[topic]
  const questions = active?.papers[paper] ?? []
  const key = topic + ':' + paper
  const { index, answers, result } = drafts[key] ?? blank
  const answered = questions.filter((_, i) => answers[i] !== undefined).length
  const question = questions[index]
  const correction = result?.feedback[index]
  const topics = Object.entries(data?.bank ?? {})
  const groups = [...new Set(topics.map(([, entry]) => entry.group))]
  const totalQuestions = topics.reduce((sum, [, entry]) => sum + Object.values(entry.papers).reduce((count, items) => count + items.length, 0), 0)
  const latest = (name: string, kind: Paper) => data?.history.find(row => row.topic === name && row.paper === kind)
  const focusQuestion = () => requestAnimationFrame(() => questionPanel.current?.focus())
  const update = (change: Partial<Draft>) => setDrafts(prev => ({ ...prev, [key]: { ...(prev[key] ?? blank), ...change } }))
  const select = (name: string) => {
    chooseTopic(name)
    setSubmitError('')
  }
  const move = (next: number) => {
    update({ index: next })
    focusQuestion()
  }

  async function submit() {
    if (busy || !questions.length || answered < questions.length) return
    setBusy(true)
    setSubmitError('')
    try {
      const report = await apiFetch<Feedback>('/assess', { method: 'POST', body: JSON.stringify({ topic, paper, answers }) })
      const missed = report.feedback.findIndex((item, i) => item.answer !== answers[i])
      update({ result: report, index: Math.max(0, missed) })
      setData(previous => previous && ({
        ...previous, history: [{ topic, paper, score: report.score, total: report.total, updated: report.updated }, ...previous.history],
      }))
      focusQuestion()
    } catch (e) {
      setSubmitError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return <section className="panel learning assessment">
    <div className="assessment-heading">
      <div><h2>能力测评</h2><p className="muted">按主题练习，提交后查看答题依据与实践任务。测评供个人成长参考。</p></div>
      {data && <span className="round-pill">{topics.length} 个主题 · {totalQuestions} 道题</span>}
    </div>
    {!data && !loadError && <p className="muted" role="status">正在读取题库…</p>}
    {!data && <RequestError message={loadError} retry={() => { setLoadError(''); setReload(value => value + 1) }} />}
    {data && <>
      <div className="assessment-groups" role="group" aria-label="测评领域">
        {groups.map(group => <button key={group} type="button" className="secondary-button"
          disabled={busy} aria-pressed={active?.group === group} onClick={() => {
            const first = topics.find(([, entry]) => entry.group === group)?.[0]
            if (group !== active?.group && first) select(first)
          }}>{group}</button>)}
      </div>
      <div className="assessment-topic-grid topic-grid" role="group" aria-label="测评主题">
        {topics.filter(([, entry]) => entry.group === active?.group).map(([name, entry]) => {
          const previous = latest(name, paper)
          return <button type="button" className="topic" key={name} aria-pressed={topic === name}
            disabled={busy} onClick={() => select(name)}>
            <strong>{name}</strong>
            <span>{entry.focus}</span>
            <small>{previous ? `${labelFor(paper)}上次 ${previous.score} / ${previous.total} 题` : labelFor(paper) + '尚未练习'}</small>
          </button>
        })}
      </div>

      {question && <div className="assessment-session">
        <div className="assessment-session-heading">
          <h3>{topic}</h3>
          <div className="assessment-papers" role="group" aria-label="练习难度">
            {papers.map(item => <button type="button" key={item.id} className="secondary-button" aria-label={item.label}
              aria-pressed={paper === item.id} disabled={busy} onClick={() => { choosePaper(item.id); setSubmitError('') }}>
              {item.label}<small>{item.description}</small>
            </button>)}
          </div>
        </div>
        {result && <div className="assessment-result" role="status">
          <div><p className="muted">本次成绩 · 已记录</p>
            <strong className="assessment-result-score">{result.score}<span> / {result.total} 题</span></strong>
          </div>
          <div className="header-actions"><span className="muted">答错 {result.total - result.score} 题</span>
            <button type="button" className="secondary-button" onClick={() => { update(blank); focusQuestion() }}>重新练习</button>
          </div>
        </div>}
        <div className="assessment-progress">
          <span className="muted">第 {index + 1} / {questions.length} 题{!result && ' · 已答 ' + answered + ' 题'}</span>
          <div className="assessment-question-index" role="group" aria-label="选择题目">
            {questions.map((_, i) => {
              const selected = answers[i] !== undefined
              const isCorrect = result?.feedback[i]?.answer === answers[i]
              const state = result ? isCorrect ? '回答正确' : '回答错误' : selected ? '已答' : '未答'
              return <button type="button" key={i} className="secondary-button"
                data-question-state={result ? isCorrect ? 'correct' : 'incorrect' : selected ? 'answered' : undefined}
                aria-pressed={index === i} aria-label={`第 ${i + 1} 题，${state}`} disabled={busy} onClick={() => move(i)}>
                {i + 1} {result && (isCorrect ? <Icon name="check" size={14} /> : <Icon name="close" size={12} />)}
              </button>
            })}
          </div>
        </div>

        <div ref={questionPanel} tabIndex={-1} className="assessment-question-panel" role="group" aria-label={`第 ${index + 1} 题，${question[0]}`}>
          <fieldset className={'unstyled-fieldset assessment-question' + (result ? ' reviewed' : '')} disabled={busy || !!result}>
            <legend>{question[0]}</legend>
            {question[1].map((option, optionIndex) => {
              const chosen = answers[index] === optionIndex
              const correctChoice = correction?.answer === optionIndex
              const state = correction ? correctChoice ? ' correct-choice' : chosen ? ' incorrect-choice' : '' : ''
              return <label key={optionIndex} className={'checkbox-label assessment-option' + state}>
                <input type="radio" name={id + '-' + index} checked={chosen} onChange={() => {
                  const next = answers.slice()
                  next[index] = optionIndex
                  update({ answers: next })
                }} />
                <span>{option}</span>
                {correction && (chosen || correctChoice) && <small className="assessment-choice-status">
                  {correctChoice ? chosen ? '已选 · 正确' : '正确答案' : '已选 · 错误'}
                </small>}
              </label>
            })}
            {correction && <div className={'assessment-feedback ' + (correction.answer === answers[index] ? 'correct' : 'incorrect')}>
              <p><strong>答案解析</strong><br />{correction.why}</p>
              {correction.practice && <p><strong>接下来可以练</strong>　{correction.practice}</p>}
            </div>}
          </fieldset>
        </div>
        <RequestError message={submitError} />
        <div className="assessment-actions">
          <div className="header-actions">
            <button type="button" className="secondary-button" disabled={busy || index <= 0} onClick={() => move(index - 1)}>上一题</button>
            <button type="button" className="secondary-button" disabled={busy || index + 1 >= questions.length} onClick={() => move(index + 1)}>下一题</button>
          </div>
          {!result && <button type="button" className="primary-button" disabled={busy || answered < questions.length} onClick={submit}>
            {busy ? '正在提交…' : '提交并查看解析'}
          </button>}
        </div>
      </div>}

      <details className="assessment-history">
        <summary>最近练习{data.history.length ? ' · ' + Math.min(10, data.history.length) + ' 次' : ''}</summary>
        {data.history.length ? <ul>{data.history.slice(0, 10).map((attempt, i) =>
          <li key={i}><span>{attempt.topic} · {labelFor(attempt.paper)}</span><strong>{attempt.score} / {attempt.total} 题</strong>
            <time>{dateLabel(attempt.updated)}</time></li>
        )}</ul> : <p className="muted">完成第一次测评后，可以在这里查看结果。</p>}
      </details>
    </>}
  </section>
}
