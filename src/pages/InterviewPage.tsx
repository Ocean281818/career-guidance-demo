import { VoiceCall,PauseSelect,prepareVoice,type VoiceDevice } from '../components/VoiceCall'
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
  const [pendingAnswer, setPendingAnswer] = useState('')
  const [pause,setPause]=useState(45)
  const launch=useRef<AbortController|null>(null)
  const device=useRef<VoiceDevice|undefined>(undefined)
  const takeDevice=()=>{
    const prepared=device.current
    device.current=undefined
    return prepared
  }
  const cancelStart=()=>{
    launch.current?.abort()
    launch.current=null
    takeDevice()?.release()
    setBusy('')
  }
  useEffect(()=>{
    const hide=()=>{if(document.hidden&&launch.current)cancelStart()}
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      document.removeEventListener('visibilitychange',hide)
      launch.current?.abort()
      takeDevice()?.release()
    }
  },[])
  const messages = useRef<HTMLDivElement>(null)
  const conversation = useRef<HTMLElement>(null)
  const report = useRef<HTMLElement>(null)
  const [startError, setStartError] = useState('')

  const recent=interviews?.find(i=>i.status==='active')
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
      const id = Number(params.get('interview'))
      const session = items.find(item => item.id === id)
      if (session){setSelectedId(id);setMode(session.mode||'综合面试')}
      const preset=saved.find(r=>r.id===Number(params.get('resume')||session?.resume_id))
      const requestedJob=Number(params.get('job'))
      const firstResume=String(preset?.id??(requestedJob?saved.find(r=>r.job_id===requestedJob)?.id:saved[0]?.id)??'')
      if (firstResume) setResumeId(firstResume)
      const resume = saved.find(item => item.id === Number(firstResume))
      const firstJob = params.get('job') || String(session?.job_id || resume?.job_id || '')
      if (firstJob) setJobId(firstJob)
    }).catch(problem => { if (mounted) setError(errorMessage(problem)) })
    return () => { mounted = false }
  }, [attempt])

  const start = async (voice:boolean) => {
    if (busy || launch.current || connected || incompatible) return
    const controller=new AbortController()
    launch.current=controller
    setBusy(voice?'microphone':'start')
    setStartError('')
    setError('')
    try {
      if(voice){
        const ready=await prepareVoice(controller.signal)
        if(controller.signal.aborted){ready.release();return}
        device.current=ready
        setBusy('dial')
      }
      const interview=await startInterview(Number(jobId)||null,selectedResume?.id??null,mode,controller.signal)
      if(controller.signal.aborted)return
      setInterviews(current => [interview, ...(current ?? [])])
      setSelectedId(interview.id)
      setParams({interview:String(interview.id)},{replace:true})
      setHistoryOpen(false)
      showSession()
    } catch (problem) {
      if(!controller.signal.aborted){
        takeDevice()?.release()
        setStartError(errorMessage(problem))
      }
    } finally {
      if(launch.current===controller){launch.current=null;setBusy('')}
    }
  }

  const newSession=()=>{
    setSelectedId(undefined)
    setHistoryOpen(false)
    setStartError('')
    setError('')
    setParams({},{replace:true})
  }

  const selectHistory = (interview: Interview) => {
    setError('')
    setStartError('')
    setJobId(String(interview.job_id || ''))
    setResumeId(String(interview.resume_id || ''))
    setSelectedId(interview.id)
    setMode(interview.mode||"综合面试")
    showSession()
    setParams({ interview: String(interview.id) }, { replace: true })
    setHistoryOpen(false)
  }

  const pending=useRef<{key:string;id:string}|null>(null)
  const respond=async(answer:string)=>{
    const clean = answer.trim()
    if(!canAnswer||!active||busy||!clean)return false
    const key=JSON.stringify([active.id,active.version,clean])
    if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()}
    setPendingAnswer(clean)
    setBusy('answer');setError('')
    try{
      const result=await answerInterview(active.id,clean,answers+1,active.version,pending.current.id)
      setInterviews(current=>current?.map(item=>item.id===active.id?result:item))
      pending.current=null
      setPendingAnswer('')
      return result.status==='active'
    }catch(problem){
      setPendingAnswer('')
      setError(errorMessage(problem))
      throw problem
    }finally{setBusy('')}
  }
  const submit=async(event:FormEvent)=>{
    event.preventDefault()
    const answer = input.trim()
    if(!active||!answer||busy||answer.length>1800)return
    setInput('')
    try{await respond(answer)}catch{setInput(answer)}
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
      <div><h1>模拟面试</h1><p className="muted">{selected?selected.mode||'综合面试':'五轮问答，结束后查看个人复盘。'}</p></div>
      {!connected&&<div className="header-actions">
      {selected&&<button className="text-button" disabled={!!busy} onClick={newSession}><Icon name="plus"/>新面试</button>}
      <button className={'secondary-button ' + (historyOpen ? 'tab-active' : '')} type="button"
        aria-expanded={historyOpen} disabled={!!busy||connected} onClick={() => setHistoryOpen(value => !value)}>
        <Icon name="history" />{historyOpen ? '收起记录' : '历史记录'}
      </button>
      </div>}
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
            <span>{dateLabel(interview.updated_at)} · {interview.mode||'综合面试'} · {interview.status === 'finished' ? reportTitle(interview.report) : interview.status === 'active' ? '进行中' : '待生成复盘'}</span>
          </div>
          <Icon name="next" size={16}/>
        </button>)}</div>
      </section>}

      {!selected&&<section className="panel interview-setup">
        <h2 className="section-title">准备面试</h2>
        <div className="setup-form">
          <label>面试资料
            <select value={resumeId} onChange={event => {
              const nextResume = resumes.find(item => item.id === Number(event.target.value))
              setResumeId(event.target.value)
              setStartError('')
              if (nextResume?.job_id) setJobId(String(nextResume.job_id))
            }} disabled={!!busy}>
              <option value="">使用个人资料</option>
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
        </div>
        {!selectedResume&&<p className="muted setup-hint">将参考个人资料中的技能和项目。也可以先<Link to={'/app/resume'+(jobId?'?job='+jobId:'')}>制作简历</Link>。</p>}
        {incompatible&&<p className="form-error">请重新选择与简历匹配的目标岗位。</p>}
        <div className="entry-options">
          <div className="entry-voice">
            <div className="entry-title"><span className="tile"><Icon name="phone" size={22}/></span>
            <h3>语音面试</h3></div>
            <p>可随时插话，停顿后自动提交。</p>
            <button className="primary-button" disabled={!!busy||incompatible} onClick={()=>start(true)}>
              <Icon name="phone"/>{busy==='microphone'?'等待麦克风授权…':busy==='dial'?'正在准备第一题…':'直接拨打语音'}
            </button>
          </div>
          <div className="entry-text">
            <div className="entry-title"><span className="tile"><Icon name="interview" size={22}/></span>
            <h3>文字面试</h3></div>
            <p>逐题输入回答，发送前可修改。中途可切换语音。</p>
            <button className="secondary-button" disabled={!!busy||incompatible} onClick={()=>start(false)}>
              <Icon name="interview"/>{busy==='start'?'正在准备第一题…':'开始文字面试'}
            </button>
          </div>
        </div>
        <div className="entry-preferences">
          <div className="pause-row"><PauseSelect pause={pause} onChange={setPause} disabled={!!busy}/><span>后自动提交语音回答</span></div>
          <div className="entry-note"><span><Icon name="lock" size={15}/> 语音由豆包处理，本站保存文字记录，不保存录音。</span>
          {!!busy&&<button className="text-button" onClick={cancelStart}>取消准备</button>}</div>
        </div>
        <RequestError message={startError} />
      </section>}
      {!selected&&recent&&!historyOpen&&<button className="panel continue-session" disabled={!!busy} onClick={()=>selectHistory(recent)}>
      <Icon name="history"/><span><strong>继续上次面试</strong><small>{recent.mode||'综合面试'} · {jobTitle(jobs.find(j=>j.id===recent.job_id))||'通用面试'} · 第 {recent.answers+1} 轮</small></span><Icon name="next"/></button>}

      {selected && <section ref={conversation} className={connected?"panel conversation-panel in-call":"panel conversation-panel"}>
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
          {connected&&selected.messages.length===1&&<span className="opening-icon" aria-hidden="true"><Icon name="spark" size={32}/></span>}
          {selected.messages.map((message, index) => <div key={index} className={'message-row ' + (message.role === 'user' ? 'me' : 'ai')}>
            <div className="message-bubble">{message.content}</div>
          </div>)}
          {pendingAnswer && busy === 'answer' && <div className="message-row me is-pending"><div className="message-bubble">{pendingAnswer}</div></div>}
          {busy === 'answer' && <div className="message-row ai is-thinking" aria-live="polite"><div className="message-bubble">面试官正在思考…</div></div>}
        </div>
        {canAnswer&&active&&<VoiceCall takeDevice={takeDevice} pause={pause} setPause={setPause} key={active.id} id={active.id} onConnection={setConnected} question={active.messages[active.messages.length-1]?.content||''}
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
        {active && !connected && <div className="conversation-footer">
          <span className="muted">{canAnswer ? 'Enter 发送，Shift + Enter 换行' : '已完成五轮问答，可以生成复盘了。'}</span>
          <button className="outline-button" type="button" disabled={connected || !!busy || !answers} onClick={finish}>
            {busy === 'finish' ? '正在生成…' : canAnswer ? '结束并查看报告' : '生成复盘报告'}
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
