import { VoiceCall } from '../components/VoiceCall'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import { jobTitle, companyName, jobOption, orderJobs } from '../lib/jobDisplay'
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
  const [mode,setMode]=useState('综合面试')
  const [resumeId, setResumeId] = useState(params.get('resume') || '')
  const [jobId, setJobId] = useState(params.get('job') || '')
  const [selectedId, setSelectedId] = useState<number>()
  const [answersInProgress, setAnswersInProgress] = useState<Record<number, string>>({})
  const input = selectedId ? answersInProgress[selectedId] ?? '' : ''
  const setInput = (value: string) => {
    if (selectedId) setAnswersInProgress(current => ({ ...current, [selectedId]: value }))
  }
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [connected,setConnected]=useState(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const messages = useRef<HTMLDivElement>(null)
  const conversation = useRef<HTMLElement>(null)
  const report = useRef<HTMLElement>(null)
  const [startError, setStartError] = useState('')

  const selected = interviews?.find(interview => interview.id === selectedId)
  const active = selected && selected.status !== 'finished' ? selected : undefined
  const finished = selected?.status === 'finished' ? selected : undefined
  const selectedResume = resumes.find(item => item.id === Number(resumeId))
  const sessionJob = jobs.find(item => item.id === selected?.job_id)
  const answers = selected?.answers ?? 0
  const canAnswer = active?.status === 'active' && answers < 5
  const incompatible = !!selectedResume?.job_id && selectedResume.job_id !== Number(jobId)

  // Keep the latest reply visible across rotations, unless the reader scrolled up.
  useLayoutEffect(() => {
    const log = messages.current
    if (!log) return
    let follow = true
    const scroll = () => { if (follow) log.scrollTop = log.scrollHeight }
    const track = () => { follow = log.scrollHeight - log.scrollTop - log.clientHeight < 8 }
    const observer = new ResizeObserver(scroll)
    scroll()
    observer.observe(log)
    log.addEventListener('scroll', track)
    return () => {
      observer.disconnect()
      log.removeEventListener('scroll', track)
    }
  }, [selected?.id, selected?.messages.length, busy === 'answer'])

  const showSession = () => requestAnimationFrame(() => {
    conversation.current?.scrollIntoView({ block: 'nearest' })
  })

  useEffect(() => {
    let mounted = true
    Promise.all([listInterviews(), listResumes(), listStudentJobs()]).then(([items, saved, positions]) => {
      if (!mounted) return
      setInterviews(items)
      setResumes(saved)
      setJobs(orderJobs(positions))
      const interviewFromUrl = Number(params.get('interview'))
      const id = interviewFromUrl || (!params.has('resume') && !params.has('job') ? items[0]?.id : undefined)
      const session = items.find(item => item.id === id)
      if (id) setSelectedId(id)
      const firstResume = params.get('resume') || String(session?.resume_id || saved[0]?.id || '')
      if (firstResume) setResumeId(firstResume)
      const resume = saved.find(item => item.id === Number(firstResume))
      const firstJob = params.get('job') || String(session?.job_id || resume?.job_id || '')
      if (firstJob) setJobId(firstJob)
    }).catch(problem => { if (mounted) setError(errorMessage(problem)) })
    return () => { mounted = false }
  }, [attempt])

  const start = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || !resumeId || !selectedResume || incompatible) return
    setBusy('start')
    setStartError('')
    setError('')
    try {
      const interview = await startInterview(Number(jobId) || selectedResume.job_id, selectedResume.id,mode)
      setInterviews(current => [interview, ...(current ?? [])])
      setSelectedId(interview.id)
      setParams({
        interview: String(interview.id),
        resume: String(selectedResume.id),
        ...(jobId ? { job: jobId } : {}),
      }, { replace: true })
      setSetupOpen(false)
      setHistoryOpen(false)
      showSession()
    } catch (problem) {
      setStartError(errorMessage(problem))
    } finally {
      setBusy('')
    }
  }

  const selectHistory = (interview: Interview) => {
    setError('')
    setStartError('')
    setJobId(String(interview.job_id || ''))
    setResumeId(String(interview.resume_id || ''))
    setSelectedId(interview.id)
    setSetupOpen(false)
    showSession()
    setParams({ interview: String(interview.id) }, { replace: true })
    setHistoryOpen(false)
  }

  const pending=useRef<{key:string;id:string}|null>(null)
  const respond=async(answer:string)=>{
    if(!canAnswer||!active||busy||!answer.trim())return false
    const key=JSON.stringify([active.id,active.version,answer])
    if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()}
    setBusy('answer');setError('')
    try{
      const result=await answerInterview(active.id,answer,answers+1,active.version,pending.current.id)
      setInterviews(current=>current?.map(item=>item.id===active.id?result:item))
      pending.current=null
      return result.status==='active'
    }catch(problem){
      setError(errorMessage(problem))
      throw problem
    }finally{setBusy('')}
  }
  const submit=async(event:FormEvent)=>{
    event.preventDefault()
    if(!active||!input.trim()||busy||input.length>1800)return
    try{await respond(input.trim());setInput('')}catch{/* Keep the draft for retry. */}
  }

  const finish = async () => {
    if (!active || busy || connected) return
    setBusy('finish')
    setError('')
    try {
      const result = await finishInterview(active.id)
      requestAnimationFrame(() => report.current?.scrollIntoView({ block: 'nearest' }))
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
    <header className="page-header">
      <div><h1>模拟面试</h1><p className="muted">{selected?.mode||'五轮面试'} · 语音或文字作答</p></div>
      <button className={'secondary-button ' + (historyOpen ? 'tab-active' : '')} type="button"
        aria-expanded={historyOpen} disabled={!!busy||connected} onClick={() => setHistoryOpen(value => !value)}>
        <Icon name="history" />{historyOpen ? '收起记录' : '历史记录'}
      </button>
    </header>

    {!interviews && <PageState title={error ? '未能读取面试记录' : '正在读取面试记录'} description={error || undefined} loading={!error}
      action={error && <button className="secondary-button" onClick={() => { setError(''); setAttempt(attempt + 1) }}>重试</button>} />}

    {interviews && <div className="interview-flow">
      {historyOpen && <section className="panel interview-history-panel">
        <div className="panel-header"><h2 className="section-title">历史面试</h2><span className="muted">共 {interviews.length} 场</span></div>
        {!interviews.length && <p className="muted">还没有面试记录。</p>}
        <div className="history-grid">{interviews.map(interview => <button type="button" key={interview.id} disabled={!!busy}
          className={'history-card ' + (selectedId === interview.id ? 'selected' : '')} onClick={() => selectHistory(interview)}>
          <Icon name="interview" size={21}/>
          <div><strong>{jobs.find(job => job.id === interview.job_id)?.title || '通用面试'}</strong>
            <span>{dateLabel(interview.updated_at)} · {interview.status === 'finished' ? reportTitle(interview.report) : interview.status === 'active' ? '进行中' : '待生成复盘'}</span>
          </div>
          <Icon name="next" size={16}/>
        </button>)}</div>
      </section>}

      {resumes.length ? <section className={'panel interview-setup' + (selected && !setupOpen ? ' collapsed' : '')}>
        {selected && <button className="new-interview" type="button" aria-expanded={setupOpen} disabled={!!busy} onClick={() => setSetupOpen(!setupOpen)}>
          <Icon name={setupOpen ? 'close' : 'plus'} />{setupOpen ? '收起设置' : '开始新面试'}
        </button>}
        <form className="setup-form" onSubmit={start}>
          <label>面试简历
            <select value={resumeId} onChange={event => {
              const nextResume = resumes.find(item => item.id === Number(event.target.value))
              setResumeId(event.target.value)
              setStartError('')
              if (nextResume?.job_id) setJobId(String(nextResume.job_id))
            }} disabled={!!busy}>
              <option value="">请选择简历</option>
              {resumes.map(resume => <option key={resume.id} value={resume.id}>{resume.title}</option>)}
            </select>
          </label>
          <label>目标岗位
            <select value={jobId} onChange={event => {
              setJobId(event.target.value)
              setStartError('')
              const id = Number(event.target.value)
              if (selectedResume?.job_id && selectedResume.job_id !== id) {
                const next = resumes.find(r => r.job_id === id) ?? resumes.find(r => !r.job_id)
                setResumeId(String(next?.id ?? ''))
              }
            }} disabled={!!busy}>
              <option value="">通用面试</option>
              {jobs.map(job => <option key={job.id} value={job.id}>{jobOption(job)}</option>)}
            </select>
          </label>
          <label>面试类型<select disabled={!!busy} value={mode} onChange={e=>setMode(e.target.value)}>{['综合面试','技术一面','技术二面','HR 面试','自我介绍专项'].map(m=><option key={m}>{m}</option>)}</select></label>
          <button className="primary-button setup-start" type="submit" disabled={connected || !!busy || !selectedResume || incompatible}>
            {busy === 'start' ? '正在准备…' : '开始面试'} <Icon name="arrow" />
          </button>
        </form>
        {(!selectedResume || incompatible) && <p className="muted setup-hint">请选择匹配的简历，或
          <Link to={'/app/resume' + (jobId ? '?job=' + jobId : '')}>制作新简历</Link>。
        </p>}
        <RequestError message={startError} />
      </section> : <PageState title="先准备一份简历" description="面试官会根据简历中的项目和岗位要求提问。"
        action={<Link className="primary-button" to="/app/resume">制作简历 <Icon name="arrow" /></Link>} />}

      {selected && <section ref={conversation} className="panel conversation-panel">
        <div className="conversation-header">
          <div className="conversation-agent">
            <div className="ai-avatar"><Icon name="spark" size={22} /></div>
            <div><strong>AI 面试官</strong>
              <span>{sessionJob ? [jobTitle(sessionJob), companyName(sessionJob)].filter(Boolean).join(' · ') : '通用面试'}</span>
            </div>
          </div>
          <span className="round-pill">{finished ? '已完成' : canAnswer ? '第 ' + (answers + 1) + ' / 5 轮' : '待生成复盘'}</span>
        </div>
        <div className="chat-messages" role="log" aria-label="面试对话" ref={messages} tabIndex={0}>
          {selected.messages.map((message, index) => <div key={index} className={'message-row ' + (message.role === 'user' ? 'me' : 'ai')}>
            <div className="message-bubble">{message.content}</div>
          </div>)}
          {busy === 'answer' && <div className="message-row"><div className="message-bubble">面试官正在思考…</div></div>}
        </div>
        {canAnswer&&active&&<VoiceCall key={active.id} id={active.id} onConnection={setConnected} question={active.messages[active.messages.length-1]?.content||''}
          disabled={!!busy||!!input.trim()||historyOpen} draft={text=>setInput(text)} onAnswer={respond}/>}
        <RequestError message={error} />
        {canAnswer && <form className="conversation-composer" onSubmit={submit}>
          <textarea rows={2} aria-label="面试回答" value={input} onChange={event => setInput(event.target.value)}
            maxLength={1800} readOnly={!!busy} placeholder="输入你的回答…" onKeyDown={event => {
              if (window.matchMedia('(pointer: coarse)').matches) return
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
            }} />
          <small className="answer-limit">{input.length}/1800</small>
          <button className="send-button" type="submit" aria-label="发送回答" disabled={!!busy || !input.trim()||input.length>1800}><Icon name="send" size={21} /></button>
        </form>}
        {active && <div className="conversation-footer">
          <span className="muted">{canAnswer ? 'Enter 发送，Shift + Enter 换行' : '已完成五轮问答，可以生成复盘了。'}</span>
          <button className="outline-button" type="button" disabled={connected || !!busy || !answers} onClick={finish}>
            {busy === 'finish' ? '正在生成…' : connected ? '请先挂断再复盘' : canAnswer ? '结束并查看报告' : '生成复盘报告'}
          </button>
        </div>}
        {finished?.report && <section className="report-card" ref={report}>
          <h3>{reportTitle(finished.report)}</h3>
          {([['strengths','表现较好'],['weaknesses','可提升之处'],['suggestions','下一步建议']] as const).map(([field, title]) => {
            const lines = finished.report?.[field]
            return lines?.length ? <div key={field}><strong>{title}</strong><ul>{lines.map((item,i) => <li key={i}>{item}</li>)}</ul></div> : null
          })}
        </section>}
      </section>}
    </div>}
  </div>
}
