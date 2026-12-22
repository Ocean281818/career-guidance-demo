import { useEffect, useState, type FormEvent } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import type { ApiUser } from '../lib/api'
import { answerInterview, dateLabel, errorMessage, finishInterview, listInterviews, listResumes, listStudentJobs, startInterview, type Interview, type InterviewReport, type Message, type Resume, type StudentJob } from '../lib/student'

function reportTitle(report: InterviewReport | undefined) {
  return report?.score == null ? '面试复盘' : '面试复盘 · ' + report.score + ' 分'
}

export function InterviewPage() {
  const user = useOutletContext<ApiUser>()
  const [params, setParams] = useSearchParams()
  const [interviews, setInterviews] = useState<Interview[]>()
  const [resumes, setResumes] = useState<Resume[]>([])
  const [jobs, setJobs] = useState<StudentJob[]>([])
  const [resumeId, setResumeId] = useState(params.get('resume') || '')
  const [selectedId, setSelectedId] = useState<number>()
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [attempt, setAttempt] = useState(0)
  const selected = interviews?.find(interview => interview.id === selectedId)
  const active = selected && selected.status !== 'finished' ? selected : undefined
  const finished = selected?.status === 'finished' ? selected : undefined

  useEffect(() => {
    let mounted = true
    Promise.all([listInterviews(), listResumes(), listStudentJobs()]).then(([items, saved, positions]) => {
      if (!mounted) return
      setInterviews(items)
      setResumes(saved)
      setJobs(positions)
      const id = Number(params.get('interview')) || items[0]?.id
      if (id) setSelectedId(id)
    }).catch(problem => { if (mounted) setError(errorMessage(problem)) })
    return () => { mounted = false }
  }, [attempt])

  const start = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || !resumeId) return
    setBusy('start')
    setError('')
    try {
      const resume = resumes.find(item => item.id === Number(resumeId))
      if (!resume) throw new Error('简历不存在')
      const interview = await startInterview(resume.job_id, resume.id)
      setInterviews(current => [interview, ...(current ?? [])])
      setSelectedId(interview.id)
      setParams({ interview: String(interview.id) }, { replace: true })
      setResumeId('')
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy('')
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!active || busy || !input.trim()) return
    const answer = input.trim()
    const round = active.messages.filter(message => message.role === 'user').length + 1
    if (round > 5) {
      setError('这场面试已经完成五轮回答，请查看报告')
      return
    }
    setBusy('answer')
    setError('')
    try {
      const result = await answerInterview(active.id, answer, round)
      setInterviews(current => current?.map(item => item.id === active.id ? { ...item, messages: result.messages, status: result.status || (result.is_finished ? 'awaiting_report' : 'active') } : item))
      setInput('')
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy('')
    }
  }

  const finish = async () => {
    if (!active || busy) return
    setBusy('finish')
    setError('')
    try {
      const result = await finishInterview(active.id)
      setInterviews(current => current?.map(item => item.id === active.id ? { ...item, status: 'finished', report: result.report } : item))
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy('')
    }
  }

  return <div className="page interview-page">
    <header className="page-header"><div><h1>模拟面试</h1><p className="muted">根据岗位和简历进行五轮文字问答，结束后得到针对性的复盘。</p></div></header>
    {!interviews && <PageState title={error ? '未能读取面试记录' : '正在读取面试记录'} description={error || undefined} loading={!error}
      action={error && <button className="secondary-button" onClick={() => { setError(''); setAttempt(attempt + 1) }}>重试</button>} />}
    {interviews && <div className="interview-layout">
      <aside className="panel interview-side">
        <span className="eyebrow">START A SESSION</span><h2>选择一份简历</h2><p className="muted">面试官会依据你简历里的项目和目标岗位提问。</p>
        <form className="form-stack" onSubmit={start}><label>用于面试的简历<select value={resumeId} onChange={e => setResumeId(e.target.value)} required disabled={!!busy}><option value="">请选择</option>{resumes.map(resume => <option key={resume.id} value={resume.id}>{resume.title}</option>)}</select></label><button className="primary-button full" type="submit" disabled={!!busy || !resumeId}>{busy === 'start' ? '正在开始…' : '开始新面试'}</button></form>
        <div className="side-divider" /><span className="eyebrow">HISTORY</span><div className="history-list">{interviews.length === 0 && <p className="muted">还没有面试记录。</p>}{interviews.map(interview => <button type="button" key={interview.id} className={'history-item ' + (selectedId === interview.id ? 'selected' : '')} onClick={() => { setSelectedId(interview.id); setParams({ interview: String(interview.id) }, { replace: true }) }}><strong>{interview.status === 'finished' ? reportTitle(interview.report) : '进行中的面试'}</strong><span>{dateLabel(interview.updated_at)}</span></button>)}</div>
      </aside>
      <section className="panel chat-panel">
        {!selected && <PageState title="从左侧开始一次面试" description={resumes.length ? '选择一份简历即可开始。' : '请先在简历页面生成一份简历。'} action={!resumes.length && <Link className="primary-button" to="/app/resume">前往简历</Link>} />}
        {selected && <><div className="chat-top"><div className="ai-avatar"><Icon name="spark" /></div><div><strong>大海大海浪浪浪面试官</strong><span>{jobs.find(job => job.id === selected.job_id)?.title || '通用面试'}</span></div><span className="round-pill">{selected.status === 'finished' ? '已完成' : selected.status === 'awaiting_report' ? '待生成报告' : (selected.messages.filter(message => message.role === 'user').length + ' / 5 轮')}</span></div><div className="chat-messages">{selected.messages.map((message: Message, index) => <div key={index} className={'message-row ' + (message.role === 'user' ? 'me' : 'ai')}><div className="message-bubble">{message.content}</div></div>)}{finished?.report && <div className="report-card"><h3>{reportTitle(finished.report)}</h3>{finished.report.strengths?.length ? <><strong>表现较好的地方</strong><ul>{finished.report.strengths.map(item => <li key={item}>{item}</li>)}</ul></> : null}{finished.report.weaknesses?.length ? <><strong>可以继续提升</strong><ul>{finished.report.weaknesses.map(item => <li key={item}>{item}</li>)}</ul></> : null}{finished.report.suggestions?.length ? <><strong>下一步建议</strong><ul>{finished.report.suggestions.map(item => <li key={item}>{item}</li>)}</ul></> : null}</div>}</div>{active && <form className="chat-composer" onSubmit={submit}><input value={input} onChange={e => setInput(e.target.value)} maxLength={8000} disabled={!!busy} placeholder="输入你的回答…" /><button className="send-button" type="submit" disabled={!!busy || !input.trim()}><Icon name="arrow" /></button></form>}{active && <div className="chat-actions"><span className="muted">回答完成后可结束面试并生成复盘。</span><button className="outline-button" type="button" disabled={!!busy} onClick={finish}>{busy === 'finish' ? '正在生成…' : '结束并查看报告'}</button></div>}</>}
        <RequestError message={error} />
      </section>
    </div>}
  </div>
}
