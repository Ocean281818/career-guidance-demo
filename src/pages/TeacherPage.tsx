import { jobOption, orderJobs } from '../lib/jobDisplay'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { apiFetch, downloadTeacherZip, getTeacherRecommendations, type Recommendation, getJobs, type JobApi } from '../lib/api'
import { PageState, RequestError } from '../components/PageState'
import { errorMessage, skillLevels, type Match, type Profile } from '../lib/student'

type Candidate = Match & Pick<Profile,'major'|'grade'|'skills'|'projects'> & {student_id:number;display_name:string;invitation:string|null}
function Candidates({job}:{job:number}){
  const [list,setList]=useState<Candidate[]>()
  const [error,setError]=useState('')
  const [pending,setPending]=useState<number>()
  const path='/teacher/candidates/'+job
  useEffect(()=>{apiFetch<Candidate[]>(path).then(setList).catch(e=>setError(errorMessage(e)))},[path])
  const invite=async(id:number)=>{
    setPending(id);setError('')
    try{
      await apiFetch(path+'/'+id,{method:'POST'})
      setList(items=>items?.map(c=>c.student_id===id?{...c,invitation:'pending'}:c))
    }catch(e){setError(errorMessage(e))}finally{setPending(undefined)}
  }
  return <section className="panel candidate-panel"><div className="panel-header"><h2 className="section-title">可邀请学生</h2>
    <span className="muted">仅显示已开启推荐的学生</span></div>
    <RequestError message={error}/>
    {!error&&!list?.length&&<p className="muted">{list?'暂无符合条件的学生，请确认岗位已分析且未过期。':'正在读取…'}</p>}
    {list?.map(c=><article key={c.student_id} className="candidate">
      <div className="panel-header"><strong>{c.display_name}　{c.major} {c.grade}</strong>
        <span className="round-pill">{c.score==null?'待分析':'匹配度 '+c.score+'%'}</span></div>
      <p className="muted">{c.time_reasons.join(' ')}</p>
      <div className="tag-row requirements">{c.skills.map(s=><span key={s.name} className={c.matched_skills.includes(s.name)?'matched':''}>{s.name} · {skillLevels[s.level-1]}</span>)}</div>
      {!!c.missing_skills.length&&<p>待补充技能 · {c.missing_skills.join('、')}</p>}
      {!!c.projects.length&&<details className="explain"><summary>查看项目经历</summary>{c.projects.map((p,i)=><p key={i}><strong>{p.name}</strong>　{p.detail}</p>)}</details>}
      <button className="secondary-button" disabled={!!pending||!!c.invitation||c.time_status==='unknown'} onClick={()=>invite(c.student_id)}>{pending===c.student_id?'正在邀请…':c.invitation==='pending'?'已邀请':c.invitation==='shared'?'已授权':c.invitation?'已婉拒':c.time_status==='unknown'?'等待补齐时间':'邀请制作简历'}</button>
    </article>)}
  </section>
}

export function TeacherPage() {
  const [params, setParams] = useSearchParams()
  const [students, setStudents] = useState<Recommendation[]>()
  const [jobs, setJobs] = useState<JobApi[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [batch,setBatch]=useState(0)
  const [completed,setCompleted]=useState<number[]>([])
  const jobId = Number(params.get('job')) || undefined

  useEffect(() => {
    setStudents(undefined)
    setBatch(0);setCompleted([])
    setError('')
    let active = true
    getTeacherRecommendations(jobId).then(result => { if (active) setStudents(result) }).catch(problem => { if (active) setError(errorMessage(problem)) })
    return () => { active = false }
  }, [jobId])

  useEffect(() => { void getJobs().then(items => setJobs(orderJobs(items))).catch(problem => setError(errorMessage(problem))) }, [])

  const batchDownload = async (selectedJob?: number, resumeIds?: number[]) => {
    if (!selectedJob || !resumeIds?.length || busy) return
    setBusy(true)
    setError('')
    try {
      await downloadTeacherZip(selectedJob, resumeIds, batch+1)
      if(resumeIds.length>1||students?.length===batch*20+1)setCompleted(items=>[...items,batch])
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }

  const availability = (student: Recommendation) => {
    const { days_per_week: days, months } = student.availability
    return [days && '每周 ' + days + ' 天', months && '连续 ' + months + ' 个月'].filter(Boolean).join(' · ') || '时间未填写'
  }

  return <div className="page teacher-page">
    <header className="page-header"><div><h1>人才推荐</h1><p className="muted">选择岗位发现合适的学生，或下载已授权的简历。</p></div></header>
    <section className="panel teacher-filter"><div className="inline-form"><label>选择招聘岗位<select disabled={busy} value={jobId ?? ''} onChange={event => setParams(event.target.value ? { job: event.target.value } : {})}><option value="">全部授权岗位</option>{jobs.map(job => <option key={job.id} value={job.id}>{jobOption(job)}</option>)}</select></label><button className="secondary-button" disabled={!jobId || !students?.length || busy} onClick={() => { void batchDownload(jobId, students?.flatMap(student => student.resume_id ? [student.resume_id] : []).slice(batch*20,batch*20+20)) }}><Icon name="download" />{busy ? '正在打包…' : '批量下载'}</button></div>{!jobId && <p className="muted">选择具体岗位后可邀请学生或批量下载简历。</p>}</section>
    {jobId && <Candidates job={jobId} key={jobId}/>}
    {jobId && students && students.length>20 && <div className="batch-list"><label>下载批次（每批最多 20 份）<select value={batch} disabled={busy} onChange={e=>setBatch(Number(e.target.value))}>
      {Array.from({length:Math.ceil(students.length/20)},(_,i)=><option key={i} value={i}>第 {i+1} 批 · {i*20+1}–{Math.min(students.length,i*20+20)} 份{completed.includes(i)?" · 已打包":""}</option>)}
    </select></label></div>}
    {!students && <PageState title={error ? '未能读取推荐名单' : '正在读取推荐名单'} description={error || undefined} loading={!error} action={error && <button className="secondary-button" onClick={() => { setError(''); setStudents(undefined); getTeacherRecommendations(jobId).then(setStudents).catch(problem => setError(errorMessage(problem))) }}>重试</button>} />}
    {error && students && <RequestError message={error} />}
    {students && <section className="panel"><div className="panel-header"><h2 className="section-title">已授权名单</h2><span className="muted">{students.length} 份授权简历</span></div>
      {!students.length && <PageState title="暂无符合条件的授权学生" description="学生确认岗位简历并授权后，才会出现在这里。" />}
      {!!students.length && <div className="student-table"><div className="table-row table-head"><span>学生</span><span>岗位匹配</span><span>可实习时间</span><span>状态</span><span /></div>
        {students.map(student => <div className="table-row" key={student.resume_id ?? student.student_id}><span className="student-cell"><span className="avatar small">{student.display_name.slice(0, 1)}</span><span><strong>{student.display_name}</strong><br/><small className="muted">{student.job_title}</small></span></span><span className="score" title={student.missing_skills?.length ? '待补足 ' + student.missing_skills.join('、') : '已匹配'}>{student.score == null ? '待补充' : student.score + '%'}</span><span className="student-time">{availability(student)}</span><span className="tag-green">已授权</span><button className="icon-button" aria-label={'下载' + student.display_name + '的简历'} disabled={busy || !student.resume_id} onClick={() => { if (student.resume_id) void batchDownload(student.job_id, [student.resume_id]) }}><Icon name="download" /></button></div>)}
      </div>}
    </section>}
    <section className="teacher-insight"><Icon name="lock" /><p>仅显示学生已授权的简历。学生撤回授权或修改简历后，原版本将不再可用。</p></section>
  </div>
}
