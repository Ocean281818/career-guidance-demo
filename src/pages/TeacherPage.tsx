import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { downloadTeacherZip, getTeacherRecommendations, type Recommendation } from '../lib/api'
import { PageState, RequestError } from '../components/PageState'
import { errorMessage } from '../lib/student'

export function TeacherPage() {
  const [params] = useSearchParams()
  const [students, setStudents] = useState<Recommendation[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const jobId = Number(params.get('job')) || undefined

  useEffect(() => {
    getTeacherRecommendations(jobId).then(setStudents).catch(problem => setError(errorMessage(problem)))
  }, [jobId])

  const batchDownload = async () => {
    if (!jobId || !students?.length || busy) return
    setBusy(true)
    setError('')
    try {
      await downloadTeacherZip(jobId, students.flatMap(student => student.resume_id ? [student.resume_id] : []))
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }

  return <div className="page">
    <header className="page-header"><div><span className="eyebrow">TEACHER WORKSPACE</span><h1>人才推荐</h1><p className="muted">只显示学生明确授权且符合岗位时间条件的资料。</p></div><button className="secondary-button" disabled={!jobId || !students?.length || busy} onClick={() => { void batchDownload() }}><Icon name="download" />{busy ? '正在打包…' : '批量下载'}</button></header>
    <section className="teacher-summary"><div><span className="eyebrow light">AUTHORIZED CANDIDATES</span><h2>{jobId ? '指定岗位推荐' : '已授权简历'}</h2><p>按学生的技能覆盖、岗位时间和授权版本筛选</p></div><div className="teacher-summary-count"><strong>{students?.length || 0}</strong><span>位学生</span></div></section>
    {!students && <PageState title={error ? '未能读取推荐名单' : '正在读取推荐名单'} description={error || undefined} loading={!error} action={error && <button className="secondary-button" onClick={() => { setError(''); setStudents(undefined); getTeacherRecommendations(jobId).then(setStudents).catch(problem => setError(errorMessage(problem))) }}>重试</button>} />}
    {error && students && <RequestError message={error} />}
    {students && <section className="panel"><div className="panel-header"><div><span className="eyebrow">MATCHED STUDENTS</span><h3>推荐名单</h3></div><span className="muted">仅包含当前授权版本</span></div>
      {!students.length && <PageState title="暂无符合条件的授权学生" description="学生确认岗位简历并授权后，才会出现在这里。" />}
      {!!students.length && <div className="student-table"><div className="table-row table-head"><span>学生</span><span>技能匹配</span><span>时间</span><span>状态</span><span /></div>
        {students.map(student => <div className="table-row" key={student.resume_id ?? student.student_id}><span className="student-cell"><span className="avatar small">{student.display_name.slice(0, 1)}</span><strong>{student.display_name}</strong></span><span className="score">{student.score == null ? '待补充' : student.score + '%'}</span><span>{student.time_reasons?.[0] || '符合岗位要求'}</span><span className="tag-green">已授权</span><button className="icon-button" aria-label="下载该简历" disabled><Icon name="download" /></button></div>)}
      </div>}
    </section>}
    <section className="teacher-insight"><Icon name="spark" size={22} /><div><strong>数据范围</strong><p>名单来源于学生自己授权的岗位简历，撤销授权或修改简历后会自动失效。</p></div></section>
  </div>
}
