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

  useEffect(() => { void getJobs().then(setJobs).catch(problem => setError(errorMessage(problem))) }, [])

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

  return <div className="page">
    <header className="page-header"><div><h1>人才推荐</h1><p className="muted">查看符合岗位条件且已授权的学生。</p></div><button className="secondary-button" disabled={!jobId || !students?.length || busy} onClick={() => { void batchDownload(jobId, students?.flatMap(student => student.resume_id ? [student.resume_id] : [])) }}><Icon name="download" />{busy ? '正在打包…' : '批量下载'}</button></header>
    <section className="panel form-stack" style={{ marginBottom: 18 }}><label>选择招聘岗位<select value={jobId ?? ''} onChange={event => setParams(event.target.value ? { job: event.target.value } : {})}><option value="">全部授权岗位</option>{jobs.map(job => <option key={job.id} value={job.id}>{job.title}{job.company ? ' · ' + job.company : ''}</option>)}</select></label>{!jobId && <p className="muted">选择具体岗位后可批量下载简历。</p>}</section>
    <section className="teacher-summary"><div><h2>{jobs.find(job => job.id === jobId)?.title || '已授权简历'}</h2><p>按学生的技能覆盖、岗位时间和授权版本筛选</p></div><div className="teacher-summary-count"><strong>{students?.length || 0}</strong><span>份简历</span></div></section>
    {!students && <PageState title={error ? '未能读取推荐名单' : '正在读取推荐名单'} description={error || undefined} loading={!error} action={error && <button className="secondary-button" onClick={() => { setError(''); setStudents(undefined); getTeacherRecommendations(jobId).then(setStudents).catch(problem => setError(errorMessage(problem))) }}>重试</button>} />}
    {error && students && <RequestError message={error} />}
    {students && <section className="panel"><div className="panel-header"><div><span className="eyebrow">MATCHED STUDENTS</span><h3>推荐名单</h3></div><span className="muted">仅包含当前授权版本</span></div>
      {!students.length && <PageState title="暂无符合条件的授权学生" description="学生确认岗位简历并授权后，才会出现在这里。" />}
      {!!students.length && <div className="student-table"><div className="table-row table-head"><span>学生</span><span>技能匹配</span><span>时间</span><span>状态</span><span /></div>
        {students.map(student => <div className="table-row" key={student.resume_id ?? student.student_id}><span className="student-cell"><span className="avatar small">{student.display_name.slice(0, 1)}</span><span><strong>{student.display_name}</strong><br/><small className="muted">{student.job_title}</small></span></span><span className="score" title={student.missing_skills?.length ? '待补足 ' + student.missing_skills.join('、') : '已匹配'}>{student.score == null ? '待补充' : student.score + '%'}</span><span>{student.time_reasons?.[0] || '符合岗位要求'}</span><span className="tag-green">已授权</span><button className="icon-button" aria-label="下载该简历" disabled={busy || !student.resume_id} onClick={() => { if (student.resume_id) void batchDownload(student.job_id, [student.resume_id]) }}><Icon name="download" /></button></div>)}
      </div>}
    </section>}
    <section className="teacher-insight"><Icon name="spark" size={22} /><div><strong>数据范围</strong><p>名单来源于学生自己授权的岗位简历，撤销授权或修改简历后会自动失效。</p></div></section>
  </div>
}
