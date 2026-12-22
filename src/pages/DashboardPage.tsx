import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { profile, jobs } from '../data/mock'

export function DashboardPage() {
  const navigate = useNavigate()
  return <div className="page">
    <header className="page-header">
      <div><span className="eyebrow">MONDAY, DECEMBER 22</span><h1>早上好，{profile.name}<span className="title-dot">。</span></h1><p className="muted">今天也为目标岗位，向前走一点。</p></div>
      <button className="secondary-button" onClick={() => navigate('/app/resume')}><Icon name="resume" />查看简历</button>
    </header>
    <section className="hero-card">
      <div><span className="eyebrow light">YOUR NEXT STEP</span><h2>完成一次岗位匹配</h2><p>把你的技能和目标岗位对齐，找到下一项最值得投入的能力。</p><button className="light-button" onClick={() => navigate('/app/jobs')}>开始探索 <Icon name="arrow" /></button></div>
      <div className="hero-orbit"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit-core"><Icon name="spark" size={26} /></div></div>
    </section>
    <div className="stats-grid">
      <article className="stat-card"><span className="stat-label">当前匹配度</span><strong>78<span>%</span></strong><span className="stat-trend">↑ 12% 过去 30 天</span></article>
      <article className="stat-card"><span className="stat-label">已掌握技能</span><strong>12<span className="stat-unit"> 项</span></strong><span className="stat-trend neutral">还有 4 项待提升</span></article>
      <article className="stat-card"><span className="stat-label">成长连续</span><strong>18<span className="stat-unit"> 天</span></strong><span className="stat-trend">↑ 保持节奏</span></article>
    </div>
    <div className="dashboard-grid">
      <section className="panel">
        <div className="panel-header"><div><span className="eyebrow">RECOMMENDED</span><h3>为你推荐的岗位</h3></div><button className="text-button" onClick={() => navigate('/app/jobs')}>查看全部 <Icon name="arrow" /></button></div>
        <div className="job-list">{jobs.slice(0, 2).map(job => <button className="job-row" key={job.id} onClick={() => navigate('/app/jobs')}><div className="company-logo">{job.company.slice(0, 1)}</div><div className="job-main"><strong>{job.title}</strong><span>{job.company} · {job.location}</span></div><div className="match-ring">{job.match}%</div></button>)}</div>
      </section>
      <section className="panel progress-panel">
        <div className="panel-header"><div><span className="eyebrow">YOUR PROGRESS</span><h3>目标岗位准备度</h3></div><button className="icon-button"><Icon name="settings" /></button></div>
        <div className="progress-score"><strong>68</strong><span>/ 100</span></div><div className="progress-track"><div style={{ width: '68%' }} /></div><p className="muted">完成目标检测项目复盘后，预计提升 8 分。</p><button className="outline-button" onClick={() => navigate('/app/interview')}>开始一次模拟面试</button>
      </section>
    </div>
  </div>
}
