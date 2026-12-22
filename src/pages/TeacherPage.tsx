import { useEffect, useState } from 'react'
import { profile } from '../data/mock'
import { Icon } from '../components/Icon'
import { getTeacherRecommendations, type Recommendation } from '../lib/api'

export function TeacherPage() {
  const [students, setStudents] = useState<Recommendation[]>([])
  useEffect(() => { void getTeacherRecommendations().then(setStudents).catch(() => undefined) }, [])

  return <div className="page">
    <header className="page-header"><div><span className="eyebrow">TEACHER WORKSPACE</span><h1>人才推荐</h1><p className="muted">根据岗位要求，找到更合适的人选。</p></div><button className="secondary-button"><Icon name="download" />批量下载</button></header>
    <section className="teacher-summary"><div><span className="eyebrow light">ACTIVE REQUEST</span><h2>计算机视觉算法实习生</h2><p>星海智能 · 每周 4 天 · 连续 3 个月</p></div><div className="teacher-summary-count"><strong>{students.length || 12}</strong><span>位匹配学生</span></div></section>
    <section className="panel"><div className="panel-header"><div><span className="eyebrow">MATCHED STUDENTS</span><h3>推荐名单</h3></div><span className="muted">按匹配度排序</span></div>
      <div className="student-table"><div className="table-row table-head"><span>学生</span><span>技能匹配</span><span>时间要求</span><span>状态</span><span /></div>
        <div className="table-row"><span className="student-cell"><span className="avatar small">{profile.name.slice(0,1)}</span><strong>{profile.name}</strong></span><span className="score">86%</span><span>符合</span><span className="tag-green">已授权</span><button className="icon-button"><Icon name="download" /></button></div>
        <div className="table-row"><span className="student-cell"><span className="avatar small">周</span><strong>周予安</strong></span><span className="score">81%</span><span>符合</span><span className="tag-green">已授权</span><button className="icon-button"><Icon name="download" /></button></div>
        <div className="table-row"><span className="student-cell"><span className="avatar small">陈</span><strong>陈思远</strong></span><span className="score">77%</span><span>每周 3 天</span><span className="tag-yellow">待确认</span><button className="icon-button"><Icon name="download" /></button></div>
        {students.map(student => <div className="table-row" key={student.id}><span className="student-cell"><span className="avatar small">{student.display_name.slice(0, 1)}</span><strong>{student.display_name}</strong></span><span className="score">{student.resume_id ? '已匹配' : '待补充'}</span><span>{student.availability?.days_per_week ? '每周 ' + String(student.availability.days_per_week) + ' 天' : '待确认'}</span><span className={student.resume_id ? 'tag-green' : 'tag-yellow'}>{student.resume_id ? '已授权' : '待确认'}</span><button className="icon-button"><Icon name="download" /></button></div>)}
      </div>
    </section>
    <section className="teacher-insight"><Icon name="spark" size={22} /><div><strong>AI 教学提示</strong><p>班级学生在 OpenCV 基础上表现较好，目标检测和模型部署仍是最常见的能力差距。</p></div></section>
  </div>
}
