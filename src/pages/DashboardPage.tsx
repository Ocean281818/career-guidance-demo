import { Target } from '../components/Learning'
import { NextSteps } from '../components/NextSteps'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import type { ApiUser } from '../lib/api'
import { dateLabel, errorMessage, getProfile, listInterviews, listResumes, listStudentJobs, type Interview, type Resume, type StudentJob } from '../lib/student'
import { jobTitle } from '../lib/jobDisplay'

type Overview = { skills: number; resumes: Resume[]; interviews: Interview[] }

export function DashboardPage({ user }: { user: ApiUser }) {
  const [overview, setOverview] = useState<Overview>()
  const [jobs, setJobs] = useState<StudentJob[]>([])
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    Promise.all([getProfile(), listResumes(), listInterviews()]).then(([profile, resumes, interviews]) => {
      if (active) setOverview({ skills: profile.skills.length, resumes, interviews })
    }).catch(problem => { if (active) setError(errorMessage(problem)) })
    listStudentJobs().then(result => { if (active) setJobs(result) }).catch(() => { /* Job titles are optional here. */ })
    return () => { active = false }
  }, [attempt])

  const recent = [
    ...(overview?.resumes ?? []).map(r => ({ icon: 'resume', label: '简历', title: r.title, url: '/app/resume?resume=' + r.id, time: r.updated_at })),
    ...(overview?.interviews ?? []).map(i => ({
      icon: 'interview', label: i.status === 'finished' ? '面试复盘' : i.status === 'active' ? '继续面试' : '生成复盘',
      title: jobTitle(jobs.find(j => j.id === i.job_id)) || (i.job_id ? '岗位面试' : '通用面试'),
      url: '/app/interview?interview=' + i.id, time: i.updated_at,
    })),
  ].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 4)

  return <div className="page dashboard">
    <section className="hero-card">
      <h1>你好，{user.display_name}</h1>
      <p>找到感兴趣的岗位，看看你已经掌握了哪些技能。</p>
      <Link className="primary-button" to="/app/jobs">探索岗位 <Icon name="arrow" /></Link>
    </section>
    <RequestError message={error} retry={() => { setError(''); setAttempt(attempt + 1) }} />
    {!overview && !error && <PageState title="正在读取你的进度" loading />}
    {overview && <>
      <Target compact/><NextSteps/><h2>求职进度</h2>
      <section className="stats-grid" aria-label="求职进度">
        {[
          {to:'profile', icon:'user', label:'已记录技能', count:overview.skills, unit:'项', action:'编辑资料'},
          {to:'resume', icon:'resume', label:'已保存简历', count:overview.resumes.length, unit:'份', action:'管理简历'},
          {to:'interview', icon:'interview', label:'已完成面试', count:overview.interviews.filter(i => i.status === 'finished').length, unit:'场', action:'面试练习'},
        ].map(item => <Link className="panel overview-link" key={item.to} to={'/app/' + item.to}>
          <span className={'tile ' + item.icon}><Icon name={item.icon} size={22} /></span>
          <div><span className="muted">{item.label}</span><strong>{item.count}<small>{item.unit}</small></strong></div>
          <span className="stat-action">{item.action}<Icon name="next" size={14} /></span>
        </Link>)}
      </section>
      {!!recent.length && <>
        <h2>最近使用</h2>
        <section className="panel recent">
          {recent.map(item => <Link key={item.url} to={item.url}>
            <Icon name={item.icon} size={21}/><span>{item.title}</span><small>{item.label}</small>
            <time>{dateLabel(item.time)}</time><Icon name="next" size={15}/>
          </Link>)}
        </section>
      </>}
      {!recent.length && <section className="panel first-step">
        <span className="tile"><Icon name="spark" size={23} /></span>
        <div><h3>{overview.skills ? '准备第一份简历' : '从一项技能开始'}</h3>
          <p className="muted">{overview.skills ? '选择目标岗位，用已填写的资料生成初稿。' : '填写技能和实习时间，查看与目标岗位的匹配情况。'}</p></div>
        <Link className="text-button" to={overview.skills ? '/app/resume' : '/app/profile'}>{overview.skills ? '制作简历' : '完善资料'}<Icon name="arrow" /></Link>
      </section>}
    </>}
  </div>
}
