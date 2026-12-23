import { useState } from 'react'
import { Icon } from './Icon'

export type Step = {
  title: string
  task: string
  result: string
  guidance?: string[]
  resources?: string[]
  deliverables?: string[]
  acceptance?: string[]
  pitfalls?: string[]
}
export type Plan = { weeks: Step[]; outlook?: Step[] | null }
const periods = ['首月', '第 2–3 月', '第 4–6 月', '第 7–12 月']
const titles = ['每周实践', '巩固基础', '独立项目', '岗位实践']

type PhaseGuide = Pick<Step, 'guidance' | 'resources' | 'deliverables' | 'acceptance' | 'pitfalls'> & {
  objective: string
}

type Blueprint = {
  focus: string
  tools: string[]
  artifact: string
  metric: string
  role: string
}

const blueprints: Record<string, Blueprint> = {
  计算机视觉: { focus: '图像预处理、检测或分割', tools: ['Python', 'OpenCV', 'PyTorch', 'Jupyter'], artifact: '一个可复现的视觉小项目', metric: '准确率、召回率、误检样本和推理耗时', role: '视觉算法实习生' },
  大模型应用: { focus: '文档切分、向量检索、引用和模型评测', tools: ['Python', 'OpenAI 兼容 API', 'FAISS 或 Chroma', 'FastAPI'], artifact: '课程资料问答助手', metric: '引用命中率、回答准确率、延迟和单次成本', role: '大模型应用开发实习生' },
  数据分析: { focus: '数据清洗、SQL 分析、可视化和结论表达', tools: ['Excel', 'SQL', 'Python', 'Pandas'], artifact: '一份可复查的数据分析报告', metric: '数据完整性、指标口径、图表可读性和结论复现', role: '数据分析实习生' },
  'AI 产品': { focus: '用户研究、需求拆解、原型验证和迭代', tools: ['访谈记录', 'Figma 或原型工具', '埋点表', '可用性测试'], artifact: '一个经过用户验证的 AI 产品原型', metric: '任务完成率、卡点、反馈主题和迭代前后差异', role: 'AI 产品实习生' },
  后端开发: { focus: '接口设计、数据库、鉴权、测试和部署', tools: ['Python', 'FastAPI', 'SQLite 或 PostgreSQL', 'Docker'], artifact: '一个可部署的后端服务', metric: '接口正确率、测试覆盖、响应耗时和异常处理', role: '后端开发实习生' },
  自然语言处理: { focus: '文本清洗、标注、分类、评测和误差分析', tools: ['Python', 'Hugging Face', 'Jupyter', 'Pandas'], artifact: '一个有误差分析的文本任务项目', metric: '准确率、召回率、混淆类别和样本外表现', role: '自然语言处理实习生' },
  推荐系统: { focus: '召回、排序、冷启动和离线评测', tools: ['Python', 'SQL', 'Pandas', '可视化工具'], artifact: '一个有基线和对照实验的推荐系统', metric: '覆盖率、命中率、排序质量和新用户表现', role: '推荐算法实习生' },
  前端开发: { focus: '响应式布局、组件设计、状态管理和性能', tools: ['HTML', 'CSS', 'TypeScript', 'React'], artifact: '一个手机和桌面都能使用的网页作品', metric: '任务完成、键盘可用、首屏速度和错误状态', role: '前端开发实习生' },
  移动开发: { focus: '页面状态、本地存储、网络请求和发布测试', tools: ['Kotlin 或 Swift', 'Android Studio 或 Xcode', '模拟器', 'Git'], artifact: '一个支持离线场景的移动应用', metric: '冷启动、断网恢复、崩溃场景和设备适配', role: '移动开发实习生' },
  软件测试: { focus: '测试设计、接口自动化、缺陷定位和质量报告', tools: ['测试用例表', 'Python', 'Playwright 或 pytest', 'CI'], artifact: '一套可重复运行的回归测试', metric: '覆盖范围、通过率、缺陷复现和修复回归', role: '软件测试实习生' },
  嵌入式开发: { focus: '采样、外设、串口、异常处理和软硬件联调', tools: ['C', '单片机仿真器', '串口工具', '示波器或逻辑分析仪'], artifact: '一个能记录和导出数据的设备原型', metric: '采样准确、异常告警、稳定运行和功耗记录', role: '嵌入式开发实习生' },
  机器人感知: { focus: '坐标变换、传感器融合、障碍物识别和仿真', tools: ['Python', 'C++', 'OpenCV', 'ROS 或仿真器'], artifact: '一个可复现的感知与避障演示', metric: '识别准确、延迟、轨迹成功率和失败场景', role: '机器人感知实习生' },
}

function blueprintFor(direction: string, skills: string[] = []): Blueprint {
  return blueprints[direction] ?? {
    focus: skills.slice(0, 3).join('、') || '岗位核心技能和项目实践',
    tools: skills.slice(0, 4),
    artifact: '一件可以演示和复现的岗位相关作品',
    metric: '功能正确、过程可复现、结果可解释',
    role: '目标岗位',
  }
}

function phaseGuide(direction: string, phase: number, skills: string[] = [], step?: Step): PhaseGuide {
  const blueprint = blueprintFor(direction, skills)
  const generated: Partial<PhaseGuide> = step ?? {}
  const common = {
    resources: generated.resources?.length ? generated.resources : blueprint.tools,
    deliverables: generated.deliverables?.length ? generated.deliverables : [blueprint.artifact, '一页过程记录，包含输入、步骤、结果和一次修改'],
    acceptance: generated.acceptance?.length ? generated.acceptance : [blueprint.metric, '同学或教师可以按说明复现主要结果'],
    pitfalls: generated.pitfalls?.length ? generated.pitfalls : ['只展示最终截图，没有保留输入、版本和失败记录', '只描述“学会了”，没有给出可检查的结果'],
  }
  if (phase <= 0) {
    const task = step?.task.trim()
    const result = step?.result.trim()
    return {
      objective: task || `本周围绕 ${blueprint.focus} 完成一个小实验，留下可以检查的过程记录。`,
      guidance: generated.guidance?.length ? generated.guidance : [
        `围绕「${step?.title || blueprint.focus}」准备可用的材料、样例数据或工具，先确认任务的输入是什么。`,
        task ? `完成本周指定任务：${task}` : '先独立走通一个小样例，确认操作能够完成。',
        result ? `按本周完成标准整理成果：${result}` : '保留实际操作的输入、输出和过程中遇到的一个问题。',
        '写出一条可以复现的操作记录，说明结果是否达标以及下次需要改进的地方。',
      ],
      ...common,
      deliverables: generated.deliverables?.length ? generated.deliverables :
        [result || '本周可检查的练习成果', '操作记录或结果截图'],
      acceptance: generated.acceptance?.length ? generated.acceptance :
        [result || '能独立完成本周任务', '对照本周完成标准，标出仍未完成的内容'],
    }
  }
  if (phase === 1) {
    return {
      objective: `把 ${blueprint.focus} 拆成可以独立练习的基础能力，完成一次有对照的练习。`,
      guidance: generated.guidance?.length ? generated.guidance : [
        `先阅读 ${blueprint.tools.slice(0, 2).join('、')} 的入门材料，安装环境并记录版本。`,
        `准备一份小数据或小样例，先做最简单的基线，再只改变一个因素进行对照。`,
        `把输入、关键参数、输出和错误情况保存下来，标出自己还不能解释的结果。`,
        `根据结果补一次练习，写出“问题—原因—修改—结果”的短复盘。`,
      ],
      ...common,
    }
  }
  if (phase === 2) {
    return {
      objective: `把基础知识组合成一个完整的 ${blueprint.artifact}，让别人可以试用并给出反馈。`,
      guidance: generated.guidance?.length ? generated.guidance : [
        `先写清目标用户、使用场景和不做的范围，把作品拆成输入、处理、输出三个部分。`,
        `先完成最小可用版本，再补错误提示、日志、测试数据和使用说明。`,
        `邀请至少两名同学按说明操作，记录他们卡住的步骤和提出的具体问题。`,
        `根据反馈完成一次迭代，保留迭代前后截图或指标，解释每个取舍。`,
      ],
      resources: generated.resources?.length ? generated.resources : [...blueprint.tools, 'Git 分支与版本记录', '同学试用反馈表'],
      deliverables: generated.deliverables?.length ? generated.deliverables : [blueprint.artifact + ' v1', '使用说明和示例数据', '两次试用记录与 v2 修改说明'],
      acceptance: generated.acceptance?.length ? generated.acceptance : ['新用户可以按照说明完成核心任务', '至少记录两条反馈并完成一次可见改进', '主要失败场景有提示或可恢复路径'],
      pitfalls: generated.pitfalls?.length ? generated.pitfalls : ['项目范围过大，迟迟没有可运行版本', '只收集“挺好用”的评价，没有记录具体任务和失败点'],
    }
  }
  return {
    objective: `用岗位标准检查 ${blueprint.artifact}，形成作品集、简历和面试都能使用的证据。`,
    guidance: generated.guidance?.length ? generated.guidance : [
      `从真实岗位描述中抽取三条能力要求，分别映射到作品中的功能、数据或实验。`,
      `建立固定问题集或测试集，重复运行并记录质量、延迟、成本或稳定性变化。`,
      `整理一次失败案例，说明你如何定位问题、为什么选择这个方案，以及还剩什么限制。`,
      `把项目压缩成三分钟介绍，准备岗位定制简历，并完成一次针对性模拟面试。`,
    ],
    resources: generated.resources?.length ? generated.resources : ['目标岗位的招聘描述', ...blueprint.tools, '项目复盘模板和模拟面试'],
    deliverables: generated.deliverables?.length ? generated.deliverables : ['可公开展示的项目仓库或演示', '一页项目说明和指标表', '岗位定制简历与一场面试复盘'],
    acceptance: generated.acceptance?.length ? generated.acceptance : ['能清楚说出个人负责部分和可核实结果', '至少有一组基线与改进后的对照数据', '能回答“为什么这样设计、失败时怎么办”'],
    pitfalls: generated.pitfalls?.length ? generated.pitfalls : ['把团队成果全部写成个人成果', '没有脱敏数据、依赖版本和复现说明', '只准备技术名词，没有准备取舍和失败案例'],
  }
}

export function DetailedGuide({ direction, phase, step, skills = [] }: { direction: string; phase: number; step?: Step; skills?: string[] }) {
  const guide = phaseGuide(direction, phase, skills, step)
  return <section className="detailed-guide" aria-label="阶段详细指导">
    {(phase > 0 || !step?.task.trim()) && <div className="guide-objective"><strong>阶段目标</strong><p>{guide.objective}</p></div>}
    <div className="guide-grid">
      <div className="guide-steps"><h4>具体执行步骤</h4><ol>{guide.guidance?.map((item, i) => <li key={i}>{item}</li>)}</ol></div>
      <div><h4>推荐资源与工具</h4><ul>{guide.resources?.map((item, i) => <li key={i}>{item}</li>)}</ul></div>
      <div><h4>阶段产出</h4><ul>{guide.deliverables?.map((item, i) => <li key={i}>{item}</li>)}</ul></div>
      <div><h4>验收方式</h4><ul>{guide.acceptance?.map((item, i) => <li key={i}>{item}</li>)}</ul></div>
    </div>
    {!!guide.pitfalls?.length && <details className="guide-pitfalls"><summary>常见问题和提醒</summary><ul>{guide.pitfalls.map((item, i) => <li key={i}>{item}</li>)}</ul></details>}
  </section>
}

// These examples also cover saved four-week plans created before annual planning.
const paths: Record<string, [string, string, string]> = {
  计算机视觉: [
    '比较不同光照下的分割错误',
    '做一个可上传照片的分割工具，标记常见失败样本',
    '用自建测试集对比准确性与推理速度，向同学演示优化取舍',
  ],
  大模型应用: [
    '比较不同的文档切分方式，检查回答能否追溯到原文',
    '把课程问答助手交给同学试用，加入引用、拒答与反馈功能',
    '用固定问题集衡量回答质量、延迟和成本，带着改进记录练习技术面试',
  ],
  数据分析: [
    '整理缺失值和重复记录，练习 SQL 分组与关联',
    '围绕校园消费做一份交互看板，回答一个具体问题',
    '向使用者讲解洞察与局限，根据反馈改进指标和图表',
  ],
  'AI 产品': [
    '访谈潜在用户，筛选一个高频问题',
    '制作可交互原型并组织可用性测试',
    '对照用户反馈迭代核心流程，把需求取舍写进产品案例',
  ],
  后端开发: [
    '练习数据建模、分页与异常处理',
    '上线一个有鉴权、日志和自动化测试的图书服务',
    '在测试环境分析性能瓶颈，整理架构决策和故障复盘',
  ],
  自然语言处理: [
    '标注一组文本，比较两种分类方法',
    '开发通知分类工具，跟踪容易混淆的类别',
    '用新学期的通知验证泛化效果，整理模型改进案例',
  ],
  推荐系统: [
    '用历史行为构建热门推荐基线',
    '搭建课程召回与排序流程，比较推荐覆盖率',
    '为新用户设计冷启动方案，展示离线评测和真实反馈',
  ],
  前端开发: [
    '练习响应式布局、组件拆分和状态管理',
    '上线能离线查看的课程表，适配手机与桌面',
    '收集同学反馈，优化加载速度和键盘操作，整理作品集',
  ],
  移动开发: [
    '学习应用生命周期、本地存储和网络请求',
    '制作支持离线编辑与同步的笔记应用',
    '在不同设备上测试稳定性，发布体验版并记录改进',
  ],
  软件测试: [
    '练习边界分析，梳理核心业务流程',
    '为一个真实项目搭建自动化回归测试',
    '跟踪缺陷修复，整理测试策略、覆盖范围和质量报告',
  ],
  嵌入式开发: [
    '理解采样、定时和串口通信',
    '制作可记录与导出数据的传感器原型',
    '测试异常输入、功耗与稳定性，整理软硬件联调记录',
  ],
  机器人感知: [
    '理解坐标变换和传感器噪声',
    '在仿真环境中实现多场景障碍物识别',
    '比较不同环境的避障成功率，录制可复现的演示',
  ],
}

export function directionOutlook(direction: string): Step[] {
  const tasks = paths[direction]
  return tasks.map((task, i) => ({
    title: titles[i + 1],
    task,
    result: [
      '一份对照记录，写清做法、结果和仍有疑问的地方。',
      '一件可以演示的作品，附使用说明和一次迭代记录。',
      '一份岗位定制简历和一场面试复盘，明确下一步要补的能力。',
    ][i],
  }))
}

export function Timeline({
  active,
  selected,
  onSelect,
  disabled = false,
}: {
  active: number
  selected: number
  onSelect: (i: number) => void
  disabled?: boolean
}) {
  return (
    <nav className="year-line" aria-label="年度成长路线">
      {periods.map((label, i) => (
        <button
          key={label}
          type="button"
          disabled={disabled}
          className={i < active ? 'reached' : ''}
          aria-pressed={selected === i}
          aria-current={active === i ? 'step' : undefined}
          onClick={() => onSelect(i)}
        >
          <span>{i < active ? <Icon name="check" size={14} /> : i + 1}</span>
          <strong>{label}</strong>
          <small>{titles[i]}</small>
        </button>
      ))}
    </nav>
  )
}

export function JobOutlook({ direction, skills, stage, plan }: { direction?: string; skills: string[]; stage: number; plan?: Plan }) {
  const current = stage <= 1 ? 0 : stage <= 3 ? 1 : stage <= 6 ? 2 : stage <= 12 ? 3 : 4
  const [view, select] = useState(Math.min(current, 3))
  const focus = skills.slice(0, 2).join('、') || '岗位核心技能'
  const tips = [
    '先用一个小练习了解自己的基础，按周记录过程和结果。',
    '围绕' + focus + '做对照练习，记录方法、效果和遇到的问题。',
    '从岗位职责中挑一个真实场景，独立交付一件可测试、可演示的作品。',
    '将项目结果写进简历，练习项目追问，再根据面试反馈补足短板。',
  ]
  const step = view > 0 ? plan?.outlook?.[view - 1] : undefined
  return (
    <div className="job-horizon">
      <Timeline active={current} selected={view} onSelect={select} />
      <p>
        {step ? (
          <>
            <strong>{step.title} · </strong>
            {step.task} {step.result}
          </>
        ) : (
          tips[view]
        )}
      </p>
      {view > 0 && <DetailedGuide direction={direction || ''} phase={view} step={step} skills={skills} />}
    </div>
  )
}
