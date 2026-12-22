import { useState,useEffect } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch } from '../lib/api'
import { errorMessage } from '../lib/student'
import { getGrowth, weeksFor, type Growth } from '../pages/GrowthPage'
import { Icon } from './Icon'
import { RequestError } from './PageState'

type Invitation={id:number;teacher_id:number;job_id:number;display_name:string;title:string;company:string}
export function NextSteps(){
  const [growth,setGrowth]=useState<Growth>()
  const [invites,setInvites]=useState<Invitation[]>([])
  const [error,setError]=useState('')
  useEffect(()=>{
    getGrowth().then(setGrowth).catch(e=>setError(errorMessage(e)))
    apiFetch<Invitation[]>('/invitations').then(setInvites).catch(e=>setError(errorMessage(e)))
  },[])
  const dir=growth?.direction||''
  const count=Object.keys(growth?.progress[dir]||{}).length
  const phase=growth?.milestones?.[dir]?.length??0
  const week=(growth?.routes[dir]?.weeks??weeksFor(dir))[count]
  return <>
    <RequestError message={error}/>
    <Link className="panel first-step" to="/app/growth">
      <span className="tile"><Icon name="growth" size={24}/></span>
      <div><h3>{dir?dir+' · '+(week?'第 '+(count+1)+' 周 · '+week.title:['第 2–3 月 · 巩固基础','第 4–6 月 · 独立项目','第 7–12 月 · 岗位实践','年度实践已完成'][phase]):'从兴趣找到职业方向'}</h3>
      <p className="muted">{dir?week?.task||'查看年度路线和阶段建议，整理实践成果。':'选择方向或做一次短测评，获得年度路线与首月任务。'}</p></div><Icon name="next"/>
    </Link>
    {invites.map(i=><section className="panel first-step" key={i.id}><div><h3>{i.display_name} 邀请你制作岗位简历</h3><p>{i.title} · {i.company}</p><p className="muted">生成后仍需单独授权，教师才能下载。</p></div>
      <Link className="text-button" to={'/app/resume?job='+i.job_id+'&teacher='+i.teacher_id}>查看并制作 <Icon name="arrow"/></Link>
      <button className="secondary-button" onClick={async()=>{try{await apiFetch('/invitations/'+i.id,{method:'DELETE'});setInvites(items=>items.filter(x=>x.id!==i.id))}catch(e){setError(errorMessage(e))}}}>婉拒</button>
    </section>)}
  </>
}
