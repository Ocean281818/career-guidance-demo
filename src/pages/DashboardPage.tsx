import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import type { ApiUser } from '../lib/api'
import { errorMessage, getProfile, listInterviews, listResumes } from '../lib/student'

type Overview = { skills: number; resumes: number; interviews: number }

export function DashboardPage({ user }: { user: ApiUser }) {
  const [overview, setOverview] = useState<Overview>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    Promise.all([getProfile(), listResumes(), listInterviews()]).then(([profile, resumes, interviews]) => {
      if (active) setOverview({
        skills: profile.skills.length,
        resumes: resumes.length,
        interviews: interviews.filter(interview => interview.status === 'finished').length,
      })
    }).catch(problem => { if (active) setError(errorMessage(problem)) })
    return () => { active = false }
  }, [attempt])

  return <div className="page">
    <header className="page-header">
      <div><h1>你好，{user.display_name}</h1><p className="muted">在一个地方整理求职资料、探索岗位和练习面试。</p></div>
    </header>
    <section className="hero-card">
      <div>
        <h2>从目标岗位出发</h2>
        <p>看看岗位需要哪些技能，把与你最相关的项目写进简历，再用一轮面试练习检验表达。</p>
        <Link className="light-button" to="/app/jobs">探索岗位 <Icon name="arrow" /></Link>
      </div>
      <div className="hero-orbit" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit-core"><Icon name="spark" size={26} /></div></div>
    </section>
    <RequestError message={error} retry={() => { setError(''); setAttempt(attempt + 1) }} />
    {!overview && !error && <PageState title="正在读取你的进度" loading />}
    {overview && <section className="stats-grid" aria-label="求职进度">
      <Link className="stat-card overview-link" to="/app/profile"><span className="stat-label">已记录技能</span><strong>{overview.skills}<span> 项</span></strong><span className="stat-trend neutral">编辑技能与项目 <Icon name="arrow" /></span></Link>
      <Link className="stat-card overview-link" to="/app/resume"><span className="stat-label">已保存简历</span><strong>{overview.resumes}<span> 份</span></strong><span className="stat-trend neutral">打开简历工作区 <Icon name="arrow" /></span></Link>
      <Link className="stat-card overview-link" to="/app/interview"><span className="stat-label">已完成面试</span><strong>{overview.interviews}<span> 次</span></strong><span className="stat-trend neutral">开始练习或查看复盘 <Icon name="arrow" /></span></Link>
    </section>}
  </div>
}
