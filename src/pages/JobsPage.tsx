import { useEffect, useState } from 'react'
import { jobs as mockJobs, type Job } from '../data/mock'
import { Icon } from '../components/Icon'
import { analyzeJob, getJobs, type JobApi } from '../lib/api'

export function JobsPage() {
  const [jobs, setJobs] = useState<Job[]>(mockJobs)
  const [selected, setSelected] = useState<Job>(mockJobs[0])
  const [analyzing, setAnalyzing] = useState(false)
  useEffect(() => {
    void getJobs().then(apiJobs => {
      if (!apiJobs.length) return
      const mapped = apiJobs.map((job: JobApi) => ({
        id: String(job.id),
        title: job.title,
        company: job.company,
        location: job.location,
        tags: job.analysis?.required_skills?.slice(0, 3) || [],
        match: 80,
        days: job.analysis?.days_per_week ? '每周 ' + job.analysis.days_per_week + ' 天' : '时间待确认',
        duration: job.analysis?.minimum_months ? '连续 ' + job.analysis.minimum_months + ' 个月' : '周期待确认',
        skills: job.analysis?.required_skills || [],
        description: job.description,
      }))
      setJobs(mapped)
      setSelected(mapped[0])
    }).catch(() => undefined)
  }, [])
  const analyze = async () => {
    setAnalyzing(true)
    if (/^\d+$/.test(selected.id)) {
      try {
        const analysis = await analyzeJob(Number(selected.id))
        const updated = { ...selected, skills: analysis.required_skills || selected.skills, days: analysis.days_per_week ? '每周 ' + analysis.days_per_week + ' 天' : selected.days, duration: analysis.minimum_months ? '连续 ' + analysis.minimum_months + ' 个月' : selected.duration }
        setSelected(updated)
        setJobs(current => current.map(job => job.id === updated.id ? updated : job))
      } catch {
        // Keep the local demo state available when the model service is unavailable.
      }
    } else {
      await new Promise(resolve => window.setTimeout(resolve, 500))
    }
    setAnalyzing(false)
  }
  return <div className="page">
    <header className="page-header"><div><span className="eyebrow">OPPORTUNITIES</span><h1>岗位探索</h1><p className="muted">从真实招聘需求中，找到你的下一步。</p></div><button className="primary-button" onClick={analyze}><Icon name="spark" />{analyzing ? '分析中…' : 'AI 分析岗位'}</button></header>
    <div className="jobs-layout">
      <section className="panel job-browser"><div className="filter-row"><span className="filter-chip active">为你推荐</span><span className="filter-chip">最近发布</span><span className="filter-chip">已收藏</span></div>{jobs.map(job => <button key={job.id} className={'job-card ' + (selected.id === job.id ? 'selected' : '')} onClick={() => setSelected(job)}><div className="job-card-top"><div className="company-logo">{job.company.slice(0, 1)}</div><span className="match-pill">{job.match}% 匹配</span></div><strong>{job.title}</strong><span className="muted">{job.company} · {job.location}</span><div className="tag-row">{job.tags.map(tag => <span key={tag}>{tag}</span>)}</div></button>)}</section>
      <section className="panel job-detail"><div className="detail-top"><div><span className="eyebrow">JOB DETAIL</span><h2>{selected.title}</h2><p className="muted">{selected.company} · {selected.location}</p></div><div className="detail-match"><strong>{selected.match}%</strong><span>匹配度</span></div></div><p className="detail-description">{selected.description}</p><div className="detail-meta"><div><span>实习时间</span><strong>{selected.days}</strong></div><div><span>实习周期</span><strong>{selected.duration}</strong></div></div><div className="skill-section"><div className="panel-header"><h3>岗位技能要求</h3><span className="muted">4 / 5 已匹配</span></div>{selected.skills.map((skill, i) => <div className="skill-line" key={skill}><span>{skill}</span><span className={i < 3 ? 'skill-ok' : 'skill-pending'}>{i < 3 ? '已掌握' : '待提升'}</span></div>)}</div><button className="primary-button full">生成岗位定制简历 <Icon name="arrow" /></button></section>
    </div>
  </div>
}
