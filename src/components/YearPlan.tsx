import { useState } from 'react'
import { Icon } from './Icon'

export type Step = { title: string; task: string; result: string }
export type Plan = { weeks: Step[]; outlook?: Step[] | null }
const periods = ['首月', '第 2–3 月', '第 4–6 月', '第 7–12 月']
const titles = ['每周实践', '巩固基础', '独立项目', '岗位实践']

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

export function JobOutlook({ skills, stage, plan }: { skills: string[]; stage: number; plan?: Plan }) {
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
    </div>
  )
}
