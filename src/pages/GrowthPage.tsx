import { useEffect, useState } from 'react'
import { Assessment, Stories, Target } from '../components/Learning'
import { Classroom } from '../components/Classroom'
import { Link,useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PageState, RequestError } from '../components/PageState'
import { apiFetch } from '../lib/api'
import { errorMessage, getProfile, saveProfile, skillLevels, type Profile } from '../lib/student'

const tracks = [
  ['计算机视觉','让计算机读懂图片和视频','Python','OpenCV','PyTorch','图像分割','给照片生成一张物体轮廓图'],
  ['大模型应用','搭建会查资料的问答助手','Python','API','RAG','模型评测','让助手引用课程笔记回答问题'],
  ['数据分析','从数据中发现规律','Excel','SQL','Python','数据可视化','用图表解释一周的校园消费'],
  ['AI 产品','把用户需求变成可验证的产品','用户研究','原型设计','需求分析','产品评测','设计并测试一版选课助手原型'],
  ['后端开发','让应用安全可靠地处理请求','Python','HTTP','SQL','Docker','实现一个带检索的图书接口'],
  ['自然语言处理','让机器理解文本与语义','Python','分词','Transformer','文本分类','分类校园通知并评估误差'],
  ['推荐系统','让内容找到合适的读者','SQL','Python','召回','排序','制作一个课程推荐器'],
  ['前端开发','设计流畅的网页交互','HTML','CSS','TypeScript','React','搭建一个移动端课程表'],
  ['移动开发','开发手机应用','Kotlin','Android','网络请求','性能分析','编写一个离线笔记应用'],
  ['软件测试','发现问题并守护质量','测试用例','Python','接口测试','自动化测试','制作一组可回归的接口测试'],
  ['嵌入式开发','把软件带到硬件上','C语言','单片机','串口通信','传感器','用仿真器制作温度记录器'],
  ['机器人感知','让机器人读懂周围环境','Python','C++','OpenCV','ROS','用模拟传感器数据识别障碍物'],
]
const questions = [
  ['你更想亲手做出什么？','能识别物体的相机','会答疑的学习助手','一份可交互的数据报告','一个有人用的校园产品','能服务很多人的系统','能避障的小车'],
  ['哪种工作让你更投入？','独立钻研原理','和人交流、组织协作','做实验、反复调试','把信息梳理成结论'],
  ['你目前的编程基础如何？','还没有写过代码','能照着示例运行','能独立完成小项目','有团队项目经验'],
  ['每周能拿出多少时间？','1–2 小时','3–5 小时','6 小时以上'],
]
type Week = {title:string;task:string;result:string}
export type Growth = { direction:string; progress:Record<string,Record<string,string>>; routes:Record<string,{weeks:Week[]}> }
type Suggestion = {direction:string;reason:string}
export const getGrowth = () => apiFetch<Growth>('/growth')
export function weeksFor(direction:string) {
  const track=tracks.find(t=>t[0]===direction)??tracks[0]
  return track.slice(2,6).map((title,i)=>({title,task:[
    '搭好 '+title+' 环境，跟着入门示例完成第一次操作。',
    '用 '+title+' 完成一个小练习，替换输入并观察结果。',
    '尝试用 '+title+' 解决练习中遇到的一个问题，记录前后差异。',
    track[6]+'，用 '+title+' 检查效果，整理成作品。',
  ][i],result:['保存示例与运行截图','写下两组输入和结果','记录一次排错过程','提交可复现的作品与改进思路'][i]}))
}

export function GrowthPage(){
  const [params,route]=useSearchParams()
  const tab=params.get('view')||'route'
  const [state,setState]=useState<Growth>()
  const [profile,setProfile]=useState<Profile>()
  const [quiz,setQuiz]=useState(false)
  const [answers,setAnswers]=useState<string[]>([])
  const [suggestions,setSuggestions]=useState<Suggestion[]>([])
  const [busy,setBusy]=useState('')
  const [failure,setFailure]=useState('')
  const [note,setNote]=useState('')
  const [proof,setProof]=useState('')
  const [view,setView]=useState(0)
  const [attempt,setAttempt]=useState(0)
  useEffect(()=>{
    let active=true
    Promise.all([getGrowth(),getProfile()]).then(([saved,p])=>{
      if(!active)return
      setState(saved);setProfile(p)
      setView(Math.min(Object.keys(saved.progress[saved.direction]||{}).length,3))
    }).catch(e=>{if(active)setFailure(errorMessage(e))})
    return ()=>{active=false}
  },[attempt])
  if(!state||!profile)return <div className="page"><PageState loading={!failure} title={failure||'正在读取成长路线'} action={failure&&<button className="secondary-button" onClick={()=>{setFailure('');setAttempt(attempt+1)}}>重新加载</button>}/></div>
  const direction=state.direction
  const track=tracks.find(t=>t[0]===direction)
  const progress=state.progress[direction]||{}
  const weeks=state.routes[direction]?.weeks??weeksFor(direction)
  const current=weeks[view]
  const done=Object.keys(progress).length
  const level=(name:string)=>profile.skills.find(s=>s.name.toLowerCase()===name.toLowerCase())?.level||0
  const act=async(name:string,fn:()=>Promise<void>)=>{
    if(busy)return
    setBusy(name);setFailure('');setNote('')
    try{await fn()}catch(e){setFailure(errorMessage(e))}finally{setBusy('')}
  }
  const save=async(next:Growth)=>{
    const result=await apiFetch<Growth>('/growth',{method:'PUT',body:JSON.stringify(next)})
    setState(result);setProof('')
  }
  const choose=(name:string)=>act('选择',async()=>{
    await save({...state,direction:name})
    setView(Math.min(Object.keys(state.progress[name]||{}).length,3));setQuiz(false)
    requestAnimationFrame(()=>document.getElementById('roadmap')?.scrollIntoView({block:'start'}))
  })
  const finish=()=>act('完成',async()=>{
    const next={...progress,[view]:proof.trim()||current.result}
    await save({...state,progress:{...state.progress,[direction]:next}})
    setNote('本周任务已完成，成果已保存。')
    if(view<3)setView(view+1)
  })
  const addProject=(detail:string,i:number)=>act('添加',async()=>{
    const name=(direction+' · '+weeks[i].title).slice(0,80)
    const latest=await getProfile()
    if(latest.projects.some(p=>p.name===name))throw Error('个人资料里已有同名项目。')
    if(latest.projects.length>=12)throw Error('最多保存 12 个项目，请先整理个人资料。')
    setProfile(await saveProfile({...latest,projects:[...latest.projects,{name,detail}]}))
    setNote('已添加到个人资料，生成简历时可使用。')
  })
  return <div className="page growth-page">
    <header className="page-header"><div><h1>职业成长</h1><p className="muted">选一个方向，从四周实践开始。随时切换，进度分别保留。</p></div>
      {tab==="route"&&<button className="primary-button" onClick={()=>setQuiz(!quiz)}><Icon name="spark"/>{quiz?'收起测评':'帮我选方向'}</button>}
    </header>
    <nav className="switcher" aria-label="成长空间">{[['route','成长路线'],['test','能力测评'],['stories','校友足迹'],['class','我的班级']].map(([key,label])=><button key={key} aria-pressed={tab===key} onClick={()=>route({view:key})}>{label}</button>)}</nav>
    {tab==='test'?<Assessment/>:tab==='stories'?<Stories/>:tab==='class'?<Classroom/>:<>
    <Target/>
    {quiz&&<section className="panel quiz"><h2>兴趣与基础测评</h2><p className="muted">答案只用于本次方向建议，不进入教师推荐。</p>
      {questions.map(([q,...options],i)=><fieldset className="unstyled-fieldset" key={q}><legend>{i+1}. {q}</legend>
        {options.map(option=><button className="secondary-button" key={option} aria-pressed={answers[i]===option} onClick={()=>{const next=[...answers];next[i]=option;setAnswers(next);setSuggestions([])}} disabled={!!busy}>{option}</button>)}
      </fieldset>)}
      <button className="primary-button" disabled={!!busy||!questions.every((_,i)=>answers[i])} onClick={()=>act('推荐',async()=>setSuggestions(await apiFetch('/growth/suggest',{method:'POST',body:JSON.stringify({choices:questions.map(([q],i)=>q+answers[i])})})))}>{busy==='推荐'?'正在分析…':'查看 AI 推荐'}</button>
      {suggestions.map(s=><div className="skill-line" key={s.direction}><p>{s.reason}</p><button className="text-button" disabled={!!busy} onClick={()=>choose(s.direction)}>选择{s.direction}<Icon name="arrow"/></button></div>)}
    </section>}
    <details className="track-picker" open={!track}><summary>{track?'切换探索方向 · '+direction:'选择探索方向'}</summary>
    <section className="track-grid" aria-label="选择方向">{tracks.map(([name,desc],i)=><button key={name} className="panel track" aria-pressed={name===direction} disabled={!!busy} onClick={()=>choose(name)}>
      <span className={'tile tone-'+i%5}><Icon name={['eye','spark','growth','interview','home','teacher'][i]} size={22}/></span>
      <span><strong>{name}</strong><small>{desc}</small></span>{name===direction&&<Icon name="check"/>}
    </button>)}</section></details>
    <RequestError message={failure}/>
    {note&&<p role="status" className="notice">{note}</p>}
    {track&&<div className="growth-columns" id="roadmap">
      <section className="panel"><div className="panel-header"><h2>{direction}</h2><span className="round-pill">{done} / 4 周</span></div>
        <p className="muted">{state.routes[direction]?'个性化路线':'入门路线'} · {track[6]}</p>
        {!done&&!state.routes[direction]&&<button className="text-button" disabled={!!busy} onClick={()=>act('路线',async()=>{
          const plan=await apiFetch<{weeks:Week[]}>('/growth/plan',{method:'POST',body:JSON.stringify({direction,skills:track.slice(2,6),preferences:answers.filter(Boolean)})})
          await save({...state,routes:{...state.routes,[direction]:plan}})
        })}><Icon name="spark"/>{busy==='路线'?'正在生成…':'根据我的基础定制路线'}</button>}
        <div className="weeks">{weeks.map((w,i)=><button className="secondary-button" key={i} aria-pressed={view===i} disabled={!!busy} onClick={()=>{setView(i);setProof('')}}>{progress[i]&&<Icon name="check" size={14}/>}第 {i+1} 周</button>)}</div>
        <h3>{current.title}</h3><p>{current.task}</p><p className="muted">完成标准 · {current.result}</p>
        {progress[view]?<><p className="notice">{progress[view]}</p><button className="text-button" disabled={!!busy} onClick={()=>addProject(progress[view],view)}>确认将本周成果加入项目经历 <Icon name="plus"/></button></>:<>
        <label>我的实践成果 <small>还可填 {800-proof.length} 字</small><textarea rows={3} maxLength={800} value={proof} placeholder="记录具体做了什么、学到了什么，或粘贴作品链接" onChange={e=>setProof(e.target.value)}/></label>
        <button className="primary-button" disabled={!!busy||!proof.trim()||view!==done} onClick={finish}>{view===done?'保存成果并完成本周':'请先完成之前的任务'}</button></>}
      </section>
      <section className="panel"><h2>能力差距</h2><p className="muted">以可独立应用为阶段目标，对照个人资料中的自评。</p>
        {track.slice(2,6).map(name=><div className="skill-meter" key={name}><strong>{name}</strong><progress max={5} value={level(name)}/><span>{skillLevels[level(name)-1]||'未填写'} · {level(name)>=3?'已达阶段目标':'待练习'}</span></div>)}
        <Link className="text-button" to="/app/profile">更新技能自评 <Icon name="arrow"/></Link>
      </section>
    </div>}
    </>}
  </div>
}
