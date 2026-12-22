export type Job = {
  id: string
  title: string
  company: string
  location: string
  tags: string[]
  match: number
  days: string
  duration: string
  skills: string[]
  description: string
}

export const jobs: Job[] = [
  {
    id: 'job-vision',
    title: '计算机视觉算法实习生',
    company: '星海智能',
    location: '上海 / 混合办公',
    tags: ['Python', 'PyTorch', '目标检测'],
    match: 86,
    days: '每周 4 天',
    duration: '连续 3 个月',
    skills: ['Python', 'PyTorch', 'OpenCV', '目标检测', 'Linux'],
    description: '参与工业视觉模型训练、数据标注和推理服务优化，要求有深度学习项目经历。',
  },
  {
    id: 'job-llm',
    title: '大模型应用开发实习生',
    company: '云帆科技',
    location: '杭州 / 远程优先',
    tags: ['Python', 'RAG', 'Agent'],
    match: 78,
    days: '每周 3 天',
    duration: '连续 2 个月',
    skills: ['Python', 'RAG', 'Prompt Engineering', 'FastAPI'],
    description: '参与企业知识库、RAG 应用和 Agent 工作流开发，重视工程实现与产品意识。',
  },
  {
    id: 'job-data',
    title: '数据分析实习生',
    company: '澄明咨询',
    location: '北京',
    tags: ['SQL', 'Python', '可视化'],
    match: 72,
    days: '每周 3 天',
    duration: '连续 3 个月',
    skills: ['SQL', 'Python', 'Excel', '数据可视化'],
    description: '协助业务数据清洗、指标分析和可视化报告制作，能独立完成分析任务。',
  },
]

export const profile = {
  name: '林清',
  major: '人工智能 · 大三',
  target: '计算机视觉算法工程师',
  availability: '每周 4 天，可连续 3 个月',
  skills: [
    { name: 'Python', level: 4, label: '熟练' },
    { name: 'PyTorch', level: 3, label: '掌握' },
    { name: 'OpenCV', level: 4, label: '熟练' },
    { name: 'Linux', level: 3, label: '掌握' },
  ],
  projects: [
    { name: '校园车辆检测系统', detail: '使用 YOLO 完成车辆检测，负责数据处理、训练和推理接口。' },
    { name: '课程知识库助手', detail: '基于 RAG 搭建课程问答 Demo，完成文档切分和检索评估。' },
  ],
}

export const interviewQuestions = [
  '请用一分钟介绍你在校园车辆检测系统中的主要工作。',
  '你为什么选择 YOLO 作为目标检测模型？',
  '如果模型在低光环境下准确率下降，你会如何定位问题？',
]
