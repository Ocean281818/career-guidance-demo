import {DetailedGuide,Timeline,directionOutlook,type Plan} from '../components/YearPlan'
import { useEffect, useState,useRef } from 'react'
import { Assessment, Stories, Target } from '../components/Learning'
import { Classroom } from '../components/Classroom'
import { Link,useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { RoadmapSkills } from '../components/RoadmapSkills'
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
export type Growth = { direction:string; progress:Record<string,Record<string,string>>; routes:Record<string,Plan>; milestones?:Record<string,string[]> }
type Suggestion = {direction:string;reason:string}
export const getGrowth = () => apiFetch<Growth>('/growth')
const practiceTasks:Record<string,string[]>={
  '计算机视觉':['用 Python 读取一张校园照片，查看尺寸和像素范围。','用 OpenCV 做灰度转换和边缘检测，比较两组阈值。','运行一个预训练模型，记录识别出错的图片。','生成物体轮廓图，比较明暗场景下的分割效果。'],
  '大模型应用':['用 Python 读取一份自己的课程笔记，按小节切成带编号的段落。','通过 API 发送两个课程问题，比较有无笔记上下文的回答。','从笔记里检索相关段落，要求助手作答时附上段落编号。','准备 10 个问题，加入笔记没有答案的例子，核对引用和拒答是否正确。'],
  '数据分析':['用 Excel 清理一周的匿名消费记录，统一日期和分类。','用 SQL 按天和类别汇总金额，与原表总额核对。','用 Python 计算日均支出，找出异常值和可能原因。','用两张图解释消费变化，标明数据来源和样本局限。'],
  'AI 产品':['访谈三名同学，整理他们上次选课时遇到的问题。','为最常见的问题画一条操作流程，制作可点击的原型。','写出解决方案和不做的功能，说明优先级依据。','请同学试用选课助手，观察卡住的步骤并改版。'],
  '后端开发':['用 Python 读入图书清单，实现按标题搜索。','把搜索封装为 HTTP 接口，处理缺少关键词的请求。','用 SQL 保存和检索数据，核对分页时有无重复。','用 Docker 打包图书服务，请同学按照说明启动并查询。'],
  '自然语言处理':['收集公开的校园通知，用 Python 清理标题并标注类别。','为通知标题分词，比较保留和移除停用词的结果。','运行预训练文本分类模型，分析容易混淆的类别。','在留出的通知上评估分类结果，展示误差案例和改进方法。'],
  '推荐系统':['用 SQL 汇总一份模拟的选课记录，列出热门课程。','用 Python 比较两种排序方式对推荐结果的影响。','根据已选课程生成候选列表，排除重复项。','结合兴趣给候选课程排序，检查不同用户的推荐是否有区别。'],
  '前端开发':['用 HTML 构建一张语义清晰的课程表。','用 CSS 让课程表适配手机和电脑，检查长课程名。','用 TypeScript 实现周次切换，测试学期起止边界。','用 React 组合筛选和课程卡片，邀请同学试用。'],
  '移动开发':['用 Kotlin 建立笔记数据模型，实现新增和修改。','在 Android 模拟器中制作列表与详情页。','加载远端示例笔记，处理断网和超时。','加入离线读取，测量重启后的加载耗时。'],
  '软件测试':['为图书检索写出正常、空输入和边界测试用例。','用 Python 批量检查输入与预期结果是否一致。','验证查询接口的状态码、字段和异常返回。','把关键用例做成可重复运行的测试，输出失败报告。'],
  '嵌入式开发':['用 C 解析模拟的温度采样值，处理异常读数。','用单片机仿真器定时采样，比较两种采样周期。','用串口输出带时间戳的读数，检查丢失数据。','在仿真器中运行完整记录器，验证温度越界告警。'],
  '机器人感知':['用 Python 读取模拟距离序列，标记过近的障碍物。','用 C++ 实现同一判断，检查两版结果是否一致。','用 OpenCV 找出画面中的障碍区域并记录误检。','在 ROS 仿真中跑通一次避障，记录轨迹和失败场景。'],
}
export function weeksFor(direction:string) {
  const track=tracks.find(t=>t[0]===direction)??tracks[0]
  const results=direction==='大模型应用'?['一份分段脚本和三段有编号的笔记。','两组问答对照和一条观察。','一个可以展示引用原文的问答示例。','一份评测表，记录正确引用数和错答案例。']:
    ['保存可运行的示例或过程记录。','记录两组测试结果和差异。','展示一次排查过程，说明改进方法。','提交可复现的作品与改进思路。']
  return track.slice(2,6).map((title,i)=>({title,task:practiceTasks[track[0]][i],result:results[i]}))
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
  const [drafts,setDrafts]=useState<Record<string,string>>({})
  const [period,setPeriod]=useState<number>()
  const picker=useRef<HTMLDetailsElement>(null)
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
  const milestones=state.milestones?.[direction]??[]
  const active=done<4?0:1+milestones.length
  const selected=period??Math.min(3,active)
  const phase=track?(state.routes[direction]?.outlook??directionOutlook(direction))[selected-1]:undefined
  const recorded=phase?milestones[selected-1]:progress[view]
  const step=phase||current
  const draftKey=direction+'-'+selected+'-'+(phase?0:view)
  const proof=drafts[draftKey]||''
  const canSave=phase?selected===active:view===done
  const act=async(name:string,fn:()=>Promise<void>)=>{
    if(busy)return
    setBusy(name);setFailure('');setNote('')
    try{await fn()}catch(e){setFailure(errorMessage(e))}finally{setBusy('')}
  }
  const save=async(next:Growth)=>{
    const result=await apiFetch<Growth>('/growth',{method:'PUT',body:JSON.stringify(next)})
    setState(result)
  }
  const choose=(name:string)=>act('选择',async()=>{
    await save({...state,direction:name})
    setView(Math.min(Object.keys(state.progress[name]||{}).length,3));setQuiz(false);setPeriod(undefined)
    if(picker.current)picker.current.open=false
    requestAnimationFrame(()=>document.getElementById('roadmap')?.scrollIntoView({block:'start'}))
  })
  const finish=()=>act('完成',async()=>{
    if(!canSave||!proof.trim())return
    if(phase){
      await save({...state,milestones:{...state.milestones,[direction]:[...milestones,proof.trim()]}})
      setNote(selected===3?'年度回顾已保存。可以把成果加入简历，或选择目标岗位继续练习。':'阶段成果已保存，下一阶段的建议已展开。')
    }else{
      await save({...state,progress:{...state.progress,[direction]:{...progress,[view]:proof.trim()}}})
      setNote(view===3?'首月实践已完成，接下来可以按自己的节奏巩固基础。':'本周成果已保存。')
      if(view<3)setView(view+1)
    }
    setPeriod(undefined)
    setDrafts(prev=>({...prev,[draftKey]:''}))
  })
  const addProject=(detail:string)=>act('添加',async()=>{
    const name=(direction+' · '+step.title).slice(0,80)
    const latest=await getProfile()
    if(latest.projects.some(p=>p.name===name))throw Error('个人资料里已有同名项目。')
    if(latest.projects.length>=12)throw Error('最多保存 12 个项目，请先整理个人资料。')
    setProfile(await saveProfile({...latest,projects:[...latest.projects,{name,detail}]}))
    setNote('已添加到个人资料，生成简历时可使用。')
  })
  return <div className="page growth-page">
    <header className="page-header"><div><h1>职业成长</h1><p className="muted">首月按周练习，之后按阶段积累项目和求职经验。</p></div>
      {tab==="route"&&<button className="primary-button" onClick={()=>setQuiz(!quiz)}><Icon name="spark"/>{quiz?'收起测评':'帮我选方向'}</button>}
    </header>
    <nav className="switcher" aria-label="成长空间">{[['route','成长路线','growth'],['test','能力测评','resume'],['stories','校友足迹','teacher'],['class','我的班级','home']].map(([key,label,icon])=><button key={key} aria-pressed={tab===key} onClick={()=>route({view:key})}><Icon name={icon} size={16}/>{label}</button>)}</nav>
    {tab==='test'?<Assessment/>:tab==='stories'?<Stories/>:tab==='class'?<Classroom/>:<>
    {quiz&&<section className="panel quiz"><h2>兴趣与基础测评</h2><p className="muted">答案只用于本次方向建议，不进入教师推荐。</p>
      {questions.map(([q,...options],i)=><fieldset className="unstyled-fieldset" key={q}><legend>{i+1}. {q}</legend>
        {options.map(option=><button className="secondary-button" key={option} aria-pressed={answers[i]===option} onClick={()=>{const next=[...answers];next[i]=option;setAnswers(next);setSuggestions([])}} disabled={!!busy}>{option}</button>)}
      </fieldset>)}
      <button className="primary-button" disabled={!!busy||!questions.every((_,i)=>answers[i])} onClick={()=>act('推荐',async()=>setSuggestions(await apiFetch('/growth/suggest',{method:'POST',body:JSON.stringify({choices:questions.map(([q],i)=>q+answers[i])})})))}>{busy==='推荐'?'正在分析…':'查看 AI 推荐'}</button>
      {suggestions.map(s=><div className="skill-line" key={s.direction}><p>{s.reason}</p><button className="text-button" disabled={!!busy} onClick={()=>choose(s.direction)}>选择{s.direction}<Icon name="arrow"/></button></div>)}
    </section>}
    <Target/>
    <details ref={picker} className="track-picker" open={!track}><summary>{track?'切换探索方向 · '+direction:'选择探索方向'}</summary>
    <section className="track-grid" aria-label="选择方向">{tracks.map(([name,desc],i)=><button key={name} className="panel track" aria-pressed={name===direction} disabled={!!busy} onClick={()=>choose(name)}>
      <span className={'tile tone-'+i%5}><Icon name={['eye','spark','growth','interview','home','teacher','branches','code','mobile','test','chip','robot'][i]} size={22}/></span>
      <span><strong>{name}</strong><small>{desc}</small></span>{name===direction&&<Icon name="check"/>}
    </button>)}</section></details>
    <RequestError message={failure}/>
    {note&&<p role="status" className="notice">{note}</p>}
    {track&&<section id="roadmap" className="panel direction-plan">
      <div className="panel-header"><div><h2>{direction} · 年度路线</h2><p className="muted">可提前查看各阶段建议，切换方向会保留进度。</p></div>
      <span className="round-pill">{active===4?'年度实践已完成':active?'已完成首月 · '+milestones.length+' 项阶段成果':'首月已完成 '+done+' / 4 周'}</span></div>
      <Timeline active={active} selected={selected} disabled={!!busy} onSelect={i=>{setPeriod(i);setNote('');setFailure('')}}/>
      <div className="roadmap-task">
        {!phase && <>
          <div className="panel-header"><h3>首月实践</h3>
            {!done && !state.routes[direction] && <button className="text-button" disabled={!!busy} onClick={() => act('路线', async () => {
              const plan = await apiFetch<Plan>('/growth/plan', { method: 'POST', body: JSON.stringify({ direction, skills: track.slice(2, 6), preferences: answers.filter(Boolean) }) })
              await save({ ...state, routes: { ...state.routes, [direction]: plan } })
            })}><Icon name="spark" />{busy === '路线' ? '正在生成…' : 'AI 定制年度路线'}</button>}
          </div>
          <p className="muted">{state.routes[direction] ? '个性化任务' : '本月目标 · ' + track[6]}</p>
          <div className="weeks" aria-label="本月任务">{weeks.map((_, i) =>
            <button className="secondary-button" key={i} aria-pressed={view === i} disabled={!!busy} onClick={() => { setView(i); setNote('') }}>
              {progress[i] && <Icon name="check" size={14} />}第 {i + 1} 周
            </button>)}</div>
        </>}
        {phase ? <h3>{step.title}</h3> : <h4 className="roadmap-task-title">{step.title}</h4>}
        <p>{step.task}</p><p className="muted">{phase ? '建议成果' : '完成标准'} · {step.result}</p>
        <DetailedGuide direction={direction} phase={phase ? selected : 0} step={step} skills={track.slice(2, 6)} />
        {recorded ? <>
          <p className="notice">{recorded}</p>
          <button className="text-button" disabled={!!busy} onClick={() => addProject(recorded)}>将成果加入项目经历 <Icon name="plus" /></button>
        </> : canSave ? <div className="roadmap-proof">
          <label>{phase ? '阶段回顾' : '我的实践成果'} <small>还可填 {800 - proof.length} 字</small>
            <textarea rows={3} maxLength={800} disabled={!!busy} value={proof} placeholder="记录具体做了什么、学到了什么，或粘贴作品链接"
              onChange={e => setDrafts({ ...drafts, [draftKey]: e.target.value })} />
          </label>
          <button className="primary-button" disabled={!!busy || !proof.trim()} onClick={finish}>
            {busy === '完成' ? '正在保存…' : phase ? '保存阶段成果' : '保存成果并完成本周'}
          </button>
        </div> : <button className="text-button" onClick={() => { setPeriod(active); setView(Math.min(done, 3)) }}>返回当前任务 <Icon name="arrow" /></button>}
        {phase && <p><Link className="text-button" to={selected === 3 ? '/app/interview' : '/app/jobs'}>
          {selected === 3 ? '练习模拟面试' : '对照企业岗位'} <Icon name="arrow" />
        </Link></p>}
      </div>
      <RoadmapSkills
        title="能力差距"
        description="以可独立应用为阶段目标，对照个人资料中的自评。"
        skills={track.slice(2, 6).map(name => {
          const level = profile.skills.find(s => s.name.toLowerCase() === name.toLowerCase())?.level ?? 0
          return { name, level, max: 5, detail: (skillLevels[level - 1] || '未填写') + (level >= 3 ? ' · 已达阶段目标' : ' · 待练习') }
        })}
        actions={<Link className="text-button" to="/app/profile">更新技能自评 <Icon name="arrow" /></Link>}
      />
    </section>}
    </>}
  </div>
}
