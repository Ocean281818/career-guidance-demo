import { jobOption, orderJobs } from '../lib/jobDisplay'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { apiFetch, downloadTeacherZip, getTeacherRecommendations, type Recommendation, getJobs, type JobApi } from '../lib/api'
import { PageState, RequestError } from '../components/PageState'
import { errorMessage, skillLevels, type Match, type Profile } from '../lib/student'

type Candidate = Match & Pick<Profile, 'major' | 'grade' | 'skills' | 'projects'> & {
  student_id: number
  display_name: string
  invitation: string | null
  teacher_eligible?: boolean
}

const candidateGroups = [
  { status: 'available', title: '可邀请', description: '可以向这些学生发送简历制作邀请。' },
  { status: 'incomplete', title: '待补资料', description: '请展开候选人，查看暂时不能邀请的原因。' },
  { status: 'invited', title: '已邀请', description: '等待学生处理邀请。' },
  { status: 'authorized', title: '已授权', description: '可下载的简历见下方授权名单。' },
  { status: 'declined', title: '已婉拒', description: '学生已婉拒这份岗位的邀请。' },
] as const

function candidateStatus(candidate: Candidate): typeof candidateGroups[number]['status'] {
  if (candidate.invitation === 'shared') return 'authorized'
  if (candidate.invitation === 'pending') return 'invited'
  if (candidate.invitation) return 'declined'
  if (candidate.teacher_eligible === false || candidate.time_status === 'unknown' || candidate.time_status === 'ineligible') return 'incomplete'
  return 'available'
}

function Candidates({ job }: { job: number }) {
  const [list, setList] = useState<Candidate[]>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState<number>()
  const [announcement, setAnnouncement] = useState('')
  const path = '/teacher/candidates/' + job

  useEffect(() => {
    let active = true
    apiFetch<Candidate[]>(path)
      .then(items => { if (active) setList(items) })
      .catch(problem => { if (active) setError(errorMessage(problem)) })
    return () => { active = false }
  }, [path])

  const invite = async (candidate: Candidate) => {
    setPending(candidate.student_id)
    setError('')
    setAnnouncement('')
    try {
      await apiFetch(path + '/' + candidate.student_id, { method: 'POST' })
      setList(items => items?.map(item =>
        item.student_id === candidate.student_id ? { ...item, invitation: 'pending' } : item,
      ))
      setAnnouncement('已向 ' + candidate.display_name + ' 发送邀请')
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setPending(undefined)
    }
  }

  return <section className="panel candidate-panel">
    <div className="panel-header">
      <h2 className="section-title">候选学生</h2>
      <span className="muted">仅显示已开启人才推荐的学生</span>
    </div>
    <RequestError message={error} />
    {announcement && <p role="status" className="notice">{announcement}</p>}
    {!error && !list?.length && <p className="muted" role="status">
      {list ? '暂无候选学生，请确认岗位已分析且未过期。' : '正在读取候选学生…'}
    </p>}

    {list && candidateGroups.map(group => {
      const items = list.filter(candidate => candidateStatus(candidate) === group.status)
      if (!items.length) return null

      return <section className="candidate-group" key={group.status}>
        <div className="candidate-group-heading">
          <h3>{group.title} <span>{items.length}</span></h3>
          <p className="muted">{group.description}</p>
        </div>
        {items.map(candidate => {
          const education = [candidate.major, candidate.grade].filter(Boolean).join(' · ')

          return <article key={candidate.student_id} className="candidate">
            <div className="panel-header">
              <div>
                <h4 className="candidate-name">{candidate.display_name}</h4>
                {education && <p className="muted">{education}</p>}
              </div>
              <span className="round-pill">{candidate.score == null ? '待分析' : '匹配度 ' + candidate.score + '%'}</span>
            </div>
            {group.status === 'incomplete' && <p className="candidate-gap">
              {candidate.time_status === 'unknown' && '实习时间待确认。'}
              {candidate.time_status === 'ineligible' && '实习时间暂未满足要求。'}
              {candidate.missing_skills.length > 0 && '需补充技能 · ' + candidate.missing_skills.join('、')}
              {candidate.time_status !== 'unknown' && candidate.time_status !== 'ineligible' &&
                candidate.missing_skills.length === 0 && '请确认该学生的匹配资料。'}
            </p>}
            <details className="candidate-details">
              <summary>查看技能与匹配依据</summary>
              <div className="candidate-explain">
                <p><strong>已满足</strong>　{candidate.matched_skills.join('、') || '暂未显示符合要求的技能'}</p>
                <p><strong>待提升</strong>　{candidate.missing_skills.join('、') || '暂无'}</p>
                <p><strong>时间条件</strong>　{candidate.time_reasons.join(' ') || '暂无'}</p>
                {candidate.skills.length > 0 && <div className="tag-row requirements">
                  {candidate.skills.map(skill => <span key={skill.name}
                    className={candidate.matched_skills.includes(skill.name) ? 'matched' : ''}>
                    {skill.name} · {skillLevels[skill.level - 1] ?? '未自评'}
                  </span>)}
                </div>}
                {candidate.projects.length > 0 && <div>
                  <strong>相关项目</strong>
                  {candidate.projects.map((project, index) => <p key={index}><strong>{project.name}</strong>　{project.detail}</p>)}
                </div>}
              </div>
            </details>
            {group.status === 'available' && <button type="button" className="secondary-button"
              disabled={pending != null} onClick={() => void invite(candidate)}>
              {pending === candidate.student_id ? '正在邀请…' : '邀请制作简历'}
            </button>}
          </article>
        })}
      </section>
    })}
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
  const [expandedRecommendation,setExpandedRecommendation]=useState<Record<number,boolean>>({})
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
        {students.map(student => {
          const key = student.resume_id ?? student.student_id
          const detailsId = 'recommendation-details-' + key
          const open = !!expandedRecommendation[key]
          const score = student.score == null ? '待补充' : student.score + '%'

          return <div className="recommendation-row" key={key}>
            <div className="table-row">
              <span className="student-cell">
                <span className="avatar small" aria-hidden="true">{student.display_name.slice(0, 1)}</span>
                <span><strong>{student.display_name}</strong><br /><small className="muted">{student.job_title}</small></span>
              </span>
              <button type="button" className="score score-toggle" aria-expanded={open} aria-controls={detailsId}
                aria-label={student.display_name + '的匹配依据，匹配度' + score}
                onClick={() => setExpandedRecommendation(current => ({ ...current, [key]: !open }))}>
                {score}<small>{open ? '收起依据' : '查看依据'}</small>
              </button>
              <span className="student-time">{availability(student)}</span>
              <span className="tag-green">已授权</span>
              <button type="button" className="icon-button" aria-label={'下载' + student.display_name + '的简历'}
                disabled={busy || !student.resume_id}
                onClick={() => { if (student.resume_id) void batchDownload(student.job_id, [student.resume_id]) }}>
                <Icon name="download" />
              </button>
            </div>
            <div className="recommendation-detail" id={detailsId} hidden={!open}>
              <p><strong>技能缺口</strong>　{student.missing_skills?.join('、') || '暂无'}</p>
              <p><strong>已匹配</strong>　{student.matched_skills?.join('、') || '暂无'}</p>
              <p><strong>时间条件</strong>　{student.time_reasons?.join(' ') || availability(student)}</p>
            </div>
          </div>
        })}
      </div>}
    </section>}
    <section className="teacher-insight"><Icon name="lock" /><p>仅显示学生已授权的简历。学生撤回授权或修改简历后，原版本将不再可用。</p></section>
  </div>
}
