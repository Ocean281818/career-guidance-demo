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
  const activeInterview = overview?.interviews.find(item => item.status === 'active')
  const nextStep = !overview ? undefined
    : activeInterview ? { title: '继续你的模拟面试', text: '回到上次停下的位置，完成回答并查看复盘。', to: '/app/interview?interview=' + activeInterview.id, label: '继续面试', icon: 'interview' }
    : overview.skills === 0 ? { title: '先完成你的用户画像', text: '填写技能、兴趣和经历，系统才能给出有依据的岗位匹配。', to: '/app/profile', label: '完善资料', icon: 'user' }
    : overview.resumes.length === 0 ? { title: '从一个心仪岗位开始', text: '选择目标岗位，查看技能差距并生成第一份岗位简历。', to: '/app/jobs', label: '探索岗位', icon: 'jobs' }
    : { title: '继续你的职业成长路线', text: '完成本周任务，保存成果，让下一阶段路线越来越具体。', to: '/app/growth', label: '查看路线', icon: 'growth' }

  return <div className="page dashboard pixel-dashboard">
    <section className="hero-card pixel-hero">
      <div className="pixel-hero-copy">
        <p className="pixel-kicker">WORLD 01 · 职业冒险地图</p>
        <h1>你好，{user.display_name}</h1>
        <p>收集技能方块，探索岗位世界，打造属于你的职业路线。</p>
        <div className="pixel-hud" aria-label="职业状态">
          <span><i className="pixel-dot pixel-dot-green" />在线学习</span>
          <span><i className="pixel-dot pixel-dot-blue" />海洋服务器</span>
        </div>
        <Link className="primary-button" to="/app/jobs">探索岗位 <Icon name="arrow" /></Link>
      </div>
      <div className="pixel-landscape" aria-hidden="true"><span className="pixel-sun" /><span className="pixel-cloud pixel-cloud-one" /><span className="pixel-cloud pixel-cloud-two" /><span className="pixel-island" /><span className="pixel-tree pixel-tree-one" /><span className="pixel-tree pixel-tree-two" /></div>
    </section>
    <RequestError message={error} retry={() => { setError(''); setAttempt(attempt + 1) }} />
    {!overview && !error && <PageState title="正在读取你的进度" loading />}
    {overview && <>
      <Target compact/>{nextStep&&<section className="panel dashboard-next pixel-card" aria-label="下一步">
        <span className={'tile '+nextStep.icon}><Icon name={nextStep.icon} size={23}/></span>
        <div><p className="eyebrow">下一步</p><h2>{nextStep.title}</h2><p className="muted">{nextStep.text}</p></div>
        <Link className="primary-button" to={nextStep.to}>{nextStep.label}<Icon name="arrow"/></Link>
      </section>}<NextSteps/><h2 className="pixel-section-title">求职进度</h2>
      <section className="stats-grid" aria-label="求职进度">
        {[
          {to:'profile', icon:'user', label:'已记录技能', count:overview.skills, unit:'项', action:'编辑资料'},
          {to:'resume', icon:'resume', label:'已保存简历', count:overview.resumes.length, unit:'份', action:'管理简历'},
          {to:'interview', icon:'interview', label:'已完成面试', count:overview.interviews.filter(i => i.status === 'finished').length, unit:'场', action:'面试练习'},
        ].map(item => <Link className="panel overview-link pixel-card" key={item.to} to={'/app/' + item.to}>
          <span className={'tile ' + item.icon}><Icon name={item.icon} size={22} /></span>
          <div><span className="muted">{item.label}</span><strong>{item.count}<small>{item.unit}</small></strong></div>
          <span className="stat-action">{item.action}<Icon name="next" size={14} /></span>
        </Link>)}
      </section>
      {!!recent.length && <>
        <h2 className="pixel-section-title">最近使用</h2>
        <section className="panel recent pixel-card">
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
