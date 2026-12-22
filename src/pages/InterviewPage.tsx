import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import type { ApiUser } from '../lib/api'
import {
  answerInterview,
  dateLabel,
  errorMessage,
  finishInterview,
  listInterviews,
  listResumes,
  listStudentJobs,
  startInterview,
  type Interview,
  type InterviewReport,
  type Message,
  type Resume,
  type StudentJob,
} from '../lib/student'

function reportTitle(report: InterviewReport | undefined) {
  return report?.score == null ? '面试复盘' : '面试复盘 · ' + report.score + ' 分'
}

export function InterviewPage() {
  const [params, setParams] = useSearchParams()
  const [interviews, setInterviews] = useState<Interview[]>()
  const [resumes, setResumes] = useState<Resume[]>([])
  const [jobs, setJobs] = useState<StudentJob[]>([])
  const [resumeId, setResumeId] = useState(params.get('resume') || '')
  const [jobId, setJobId] = useState(params.get('job') || '')
  const [selectedId, setSelectedId] = useState<number>()
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [historyOpen, setHistoryOpen] = useState(false)
  const user = useOutletContext<ApiUser>()

  const selected = interviews?.find(interview => interview.id === selectedId)
  const active = selected && selected.status !== 'finished' ? selected : undefined
  const finished = selected?.status === 'finished' ? selected : undefined
  const selectedResume = resumes.find(item => item.id === Number(resumeId))
  const selectedJob = jobs.find(item => item.id === Number(jobId)) ||
    jobs.find(item => item.id === selected?.job_id)

  const historyItems = useMemo(() => interviews || [], [interviews])

  useEffect(() => {
    let mounted = true
    Promise.all([listInterviews(), listResumes(), listStudentJobs()]).then(([items, saved, positions]) => {
      if (!mounted) return
      setInterviews(items)
      setResumes(saved)
      setJobs(positions)
      const interviewFromUrl = Number(params.get('interview'))
      const id = interviewFromUrl || items[0]?.id
      if (id) setSelectedId(id)
      const firstResume = params.get('resume') || String(saved[0]?.id || '')
      if (firstResume) setResumeId(firstResume)
      const resume = saved.find(item => item.id === Number(firstResume))
      const firstJob = params.get('job') || String(resume?.job_id || '')
      if (firstJob) setJobId(firstJob)
    }).catch(problem => { if (mounted) setError(errorMessage(problem)) })
    return () => { mounted = false }
  }, [attempt])

  const start = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || !resumeId || !selectedResume) return
    setBusy('start')
    setError('')
    try {
      const interview = await startInterview(Number(jobId) || selectedResume.job_id, selectedResume.id)
      setInterviews(current => [interview, ...(current ?? [])])
      setSelectedId(interview.id)
      setParams({
        interview: String(interview.id),
        resume: String(selectedResume.id),
        ...(jobId ? { job: jobId } : {}),
      }, { replace: true })
      setInput('')
      setHistoryOpen(false)
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy('')
    }
  }

  const selectHistory = (interview: Interview) => {
    setSelectedId(interview.id)
    setParams({ interview: String(interview.id) }, { replace: true })
    setHistoryOpen(false)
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
      setInterviews(current => current?.map(item => item.id === active.id
        ? { ...item, messages: result.messages, status: result.status || (result.is_finished ? 'awaiting_report' : 'active') }
        : item))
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
      setInterviews(current => current?.map(item => item.id === active.id
        ? { ...item, status: 'finished', report: result.report }
        : item))
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy('')
    }
  }

  return <div className="page interview-page">
    <header className="page-header interview-page-header">
      <div>
        <span className="eyebrow">TEXT INTERVIEW · FIVE ROUNDS</span>
        <h1>模拟面试</h1>
        <p className="muted">先选目标岗位和简历，再在同一条流程里完成对话与复盘。</p>
      </div>
      <button className={'secondary-button ' + (historyOpen ? 'tab-active' : '')} type="button" onClick={() => setHistoryOpen(value => !value)}>
        <Icon name="resume" />{historyOpen ? '收起历史记录' : '历史记录'}
      </button>
    </header>

    {!interviews && <PageState title={error ? '未能读取面试记录' : '正在读取面试记录'} description={error || undefined} loading={!error}
      action={error && <button className="secondary-button" onClick={() => { setError(''); setAttempt(attempt + 1) }}>重试</button>} />}

    {interviews && <div className="interview-flow">
      <section className="panel interview-setup">
        <div className="setup-heading">
          <div>
            <span className="eyebrow">START A SESSION</span>
            <h2>准备一场新面试</h2>
          </div>
          <span className="setup-hint">约 5 轮 · 技术与沟通问题</span>
        </div>
        <form className="setup-form" onSubmit={start}>
          <label>目标岗位
            <select value={jobId} onChange={event => setJobId(event.target.value)} disabled={!!busy}>
              <option value="">从岗位中选择</option>
              {jobs.map(job => <option key={job.id} value={job.id}>{job.title}{job.company ? ' · ' + job.company : ''}</option>)}
            </select>
          </label>
          <label>用于面试的简历
            <select value={resumeId} onChange={event => {
              const nextResume = resumes.find(item => item.id === Number(event.target.value))
              setResumeId(event.target.value)
              if (nextResume?.job_id) setJobId(String(nextResume.job_id))
            }} disabled={!!busy}>
              <option value="">请选择简历</option>
              {resumes.map(resume => <option key={resume.id} value={resume.id}>{resume.title}</option>)}
            </select>
          </label>
          <button className="primary-button setup-start" type="submit" disabled={!!busy || !resumeId}>
            {busy === 'start' ? '正在准备…' : '开始新面试'} <Icon name="arrow" />
          </button>
        </form>
        {selectedJob && <div className="setup-summary"><span className="avatar small">{selectedJob.title.slice(0, 1)}</span><div><strong>{selectedJob.title}</strong><span>{selectedJob.company || '未填写企业'} · {selectedJob.location || '地点待确认'}</span></div><span className="round-pill">当前目标</span></div>}
        <RequestError message={error} />
      </section>

      {historyOpen && <section className="panel interview-history-panel">
        <div className="panel-header"><div><span className="eyebrow">HISTORY</span><h2>历史面试</h2></div><span className="muted">{historyItems.length} 场记录</span></div>
        {!historyItems.length && <p className="muted">还没有面试记录。</p>}
        <div className="history-grid">{historyItems.map(interview => <button type="button" key={interview.id} className={'history-card ' + (selectedId === interview.id ? 'selected' : '')} onClick={() => selectHistory(interview)}>
          <div className="history-card-icon"><Icon name="interview" /></div>
          <div><strong>{interview.status === 'finished' ? reportTitle(interview.report) : '进行中的面试'}</strong><span>{jobs.find(job => job.id === interview.job_id)?.title || '通用面试'}</span><small>{dateLabel(interview.updated_at)}</small></div>
          <span className="history-arrow">→</span>
        </button>)}</div>
      </section>}

      <section className="panel conversation-panel">
        {!selected && <PageState title="选择一份简历开始面试" description={resumes.length ? '在上方选择岗位和简历，点击开始新面试。' : '请先在简历页面生成一份简历。'} action={!resumes.length && <Link className="primary-button" to="/app/resume">前往简历</Link>} />}
        {selected && <>
          <div className="conversation-header">
            <div className="conversation-agent"><div className="ai-avatar"><Icon name="spark" /></div><div><strong>大海大海浪浪浪面试官</strong><span>{selectedJob?.title || '通用面试'} · {selectedJob?.company || '岗位待确认'}</span></div></div>
            <div className="conversation-meta"><span className="round-pill">{selected.status === 'finished' ? '已完成' : selected.status === 'awaiting_report' ? '待生成报告' : (selected.messages.filter(message => message.role === 'user').length + ' / 5 轮')}</span><button className="icon-button" type="button" title="打开历史记录" onClick={() => setHistoryOpen(true)}><Icon name="resume" /></button></div>
          </div>
          <div className="conversation-body">
            <div className="chat-messages">{selected.messages.map((message: Message, index) => <div key={index} className={'message-row ' + (message.role === 'user' ? 'me' : 'ai')}><div className="message-bubble">{message.content}</div></div>)}
              {finished?.report && <div className="report-card"><div className="report-heading"><span className="eyebrow">SESSION REPORT</span><h3>{reportTitle(finished.report)}</h3></div>{finished.report.strengths?.length ? <div><strong>表现较好的地方</strong><ul>{finished.report.strengths.map(item => <li key={item}>{item}</li>)}</ul></div> : null}{finished.report.weaknesses?.length ? <div><strong>可以继续提升</strong><ul>{finished.report.weaknesses.map(item => <li key={item}>{item}</li>)}</ul></div> : null}{finished.report.suggestions?.length ? <div><strong>下一步建议</strong><ul>{finished.report.suggestions.map(item => <li key={item}>{item}</li>)}</ul></div> : null}</div>}
            </div>
            {active && <form className="conversation-composer" onSubmit={submit}><input value={input} onChange={event => setInput(event.target.value)} maxLength={8000} disabled={!!busy} placeholder="输入你的回答，按 Enter 发送…" /><button className="send-button" type="submit" disabled={!!busy || !input.trim()}><Icon name="arrow" /></button></form>}
            {active && <div className="conversation-footer"><span className="muted">回答完成后可结束面试并生成复盘。</span><button className="outline-button" type="button" disabled={!!busy} onClick={finish}>{busy === 'finish' ? '正在生成…' : '结束并查看报告'}</button></div>}
          </div>
        </>}
      </section>
    </div>}
  </div>
}
