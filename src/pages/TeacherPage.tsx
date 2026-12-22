import { jobOption, orderJobs } from '../lib/jobDisplay'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { downloadTeacherZip, getTeacherRecommendations, type Recommendation, getJobs, type JobApi } from '../lib/api'
import { PageState, RequestError } from '../components/PageState'
import { errorMessage } from '../lib/student'

export function TeacherPage() {
  const [params, setParams] = useSearchParams()
  const [students, setStudents] = useState<Recommendation[]>()
  const [jobs, setJobs] = useState<JobApi[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const jobId = Number(params.get('job')) || undefined

  useEffect(() => {
    setStudents(undefined)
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
      await downloadTeacherZip(selectedJob, resumeIds)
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
    <header className="page-header"><div><h1>人才推荐</h1><p className="muted">查看符合岗位条件且已授权的学生。</p></div></header>
    <section className="panel teacher-filter"><div className="inline-form"><label>选择招聘岗位<select value={jobId ?? ''} onChange={event => setParams(event.target.value ? { job: event.target.value } : {})}><option value="">全部授权岗位</option>{jobs.map(job => <option key={job.id} value={job.id}>{jobOption(job)}</option>)}</select></label><button className="secondary-button" disabled={!jobId || !students?.length || busy} onClick={() => { void batchDownload(jobId, students?.flatMap(student => student.resume_id ? [student.resume_id] : [])) }}><Icon name="download" />{busy ? '正在打包…' : '批量下载'}</button></div>{!jobId && <p className="muted">选择具体岗位后可批量下载简历。</p>}</section>
    {!students && <PageState title={error ? '未能读取推荐名单' : '正在读取推荐名单'} description={error || undefined} loading={!error} action={error && <button className="secondary-button" onClick={() => { setError(''); setStudents(undefined); getTeacherRecommendations(jobId).then(setStudents).catch(problem => setError(errorMessage(problem))) }}>重试</button>} />}
    {error && students && <RequestError message={error} />}
    {students && <section className="panel"><div className="panel-header"><h2 className="section-title">推荐名单</h2><span className="muted">{students.length} 份授权简历</span></div>
      {!students.length && <PageState title="暂无符合条件的授权学生" description="学生确认岗位简历并授权后，才会出现在这里。" />}
      {!!students.length && <div className="student-table"><div className="table-row table-head"><span>学生</span><span>技能匹配</span><span>可实习时间</span><span>状态</span><span /></div>
        {students.map(student => <div className="table-row" key={student.resume_id ?? student.student_id}><span className="student-cell"><span className="avatar small">{student.display_name.slice(0, 1)}</span><span><strong>{student.display_name}</strong><br/><small className="muted">{student.job_title}</small></span></span><span className="score" title={student.missing_skills?.length ? '待补足 ' + student.missing_skills.join('、') : '已匹配'}>{student.score == null ? '待补充' : student.score + '%'}</span><span className="student-time">{availability(student)}</span><span className="tag-green">已授权</span><button className="icon-button" aria-label={'下载' + student.display_name + '的简历'} disabled={busy || !student.resume_id} onClick={() => { if (student.resume_id) void batchDownload(student.job_id, [student.resume_id]) }}><Icon name="download" /></button></div>)}
      </div>}
    </section>}
    <section className="teacher-insight"><Icon name="lock" /><p>仅显示学生已授权的简历。学生撤回授权或修改简历后，原版本将不再可用。</p></section>
  </div>
}
