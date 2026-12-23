import { apiFetch, getToken, type JobApi } from './api'

export type Skill = { name: string; level: number }
export type Project = { name: string; detail: string }
export const sections = { internships: '实习经历', awards: '竞赛、荣誉与证书', portfolio: '作品集与链接' }
export type Profile = {
  extra: Record<keyof typeof sections, string> & { school:string; interests:string; city:string; target:string; discoverable:boolean }
  major: string
  grade: string
  phone: string
  email: string
  skills: Skill[]
  projects: Project[]
  availability: { days_per_week?: number | null; months?: number | null }
}

export type InsightDimension = { key: string; label: string; score: number | null; evidence: string[]; scale: string }

export type ProfileAction = {
  id: string
  title: string
  detail: string
  evidence: string
  target: 'profile' | 'growth' | 'assessment' | 'jobs'
}

export type ProfileInsight = {
  display_name: string
  generated_at: string
  profile_updated_at: string | null
  direction: string
  target: {
    id: number
    title: string
    company: string
    score: number | null
    missing_skills: string[]
    breakdown: Array<{ skill: string; level: number; target: number; project: boolean; explicit: boolean }>
  } | null
  dimensions: InsightDimension[]
  skills: Skill[]
  assessments: Array<{ topic: string; paper?: 'foundation' | 'application'; score: number; total: number; updated: string }>
  projects?: { name: string; detail: string }[]
  growth: { weeks: number; milestones: number; direction: string }
  suggestions: string[]
  actions?: ProfileAction[]
  evidence_overview?: {
    self_rated: number
    self_rated_independent: number
    foundation_topics: number
    application_topics: number
    project_count: number
  }
}

export type Match = {
  has_profile?: boolean
  unreported?: string[]
  score_parts?: { key: 'required' | 'projects' | 'experience' | 'preferred'; maximum: number; points: number }[]
  skill_counts?: { met: number; below: number; unreported: number; project_mentions: number; experience_mentions: number }
  time_checks?: { key: 'days_per_week' | 'minimum_months'; required: number; available: number | null; status: 'unknown' | 'ineligible' | 'eligible' }[]
  preference_checks?: { key: 'city' | 'target' | 'interests'; status: 'not_set' | 'not_available' | 'keyword_match' | 'review' }[]
  qualification_checks?: { key: 'education' | 'experience'; requirement: string; has_material: boolean }[]
  score: number | null
  matched_skills: string[]
  missing_skills: string[]
  breakdown?: {skill:string; level:number; target:number; explicit:boolean; project:boolean;experience?:boolean}[]
  bonus?: string[]
  time_status: 'unspecified' | 'eligible' | 'ineligible' | 'unknown'
  time_reasons: string[]
  learning_suggestion: string
}

export type StudentJob = JobApi & { source_url?: string; analysis_error?: string }

export type Resume = {
  id: number
  job_id: number | null
  title: string
  content: Record<string, unknown>
  version?: number
  updated_at: string
}

export type TeacherContact = { id: number; display_name: string }
export type ResumeShare = { time_status?:string;teacher_id: number; display_name: string }

export type Message = {
  role: 'user' | 'assistant'
  content: string
  focus?: string
}

export type InterviewReport = {
  score?: number
  strengths?: string[]
  weaknesses?: string[]
  suggestions?: string[]
}

export type Interview = {
  mode?:string
  answers: number
  version: number
  id: number
  job_id: number | null
  resume_id: number | null
  status: string
  messages: Message[]
  report?: InterviewReport
  created_at: string
  updated_at: string
}

export const skillLevels = ['了解', '入门', '可独立应用', '熟练', '有深入实践']

const write = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })

export const getProfile = () => apiFetch<Profile>('/profile')
export const getProfileInsight = () => apiFetch<ProfileInsight>('/profile/insight')
export const saveProfile = (profile: Profile) => apiFetch<Profile>('/profile', write('PUT', profile))
export const listStudentJobs = () => apiFetch<StudentJob[]>('/jobs')
export const submitJob = (job: Pick<StudentJob, 'title' | 'company' | 'location' | 'description' | 'source_url'|'salary'|'deadline'>) => apiFetch<StudentJob>('/jobs', write('POST', job))
export const getMatch = (jobId: number) => apiFetch<Match>('/jobs/' + jobId + '/match')
export const listResumes = () => apiFetch<Resume[]>('/resumes')
export const generateResume = (job_id: number | null, title: string) => apiFetch<Resume>('/resumes/generate', write('POST', { job_id, title }))
export const saveResume = (id: number, title: string, content: Resume['content'], version?: number) => apiFetch<Resume>('/resumes/' + id, write('PUT', { title, content, version }))
export const listTeachers = (jobId: number) => apiFetch<TeacherContact[]>('/jobs/' + jobId + '/teachers')
export const listShares = (resumeId: number) => apiFetch<ResumeShare[]>('/resumes/' + resumeId + '/shares')
export const shareResume = (resumeId: number, teacher_id: number, version?: number) => apiFetch('/resumes/' + resumeId + '/share', write('POST', { teacher_id, version }))
export const revokeShare = (resumeId: number, teacherId: number) => apiFetch('/resumes/' + resumeId + '/share/' + teacherId, { method: 'DELETE' })

export const listInterviews = () => apiFetch<Interview[]>('/interviews')
export const startInterview = (job_id: number | null, resume_id: number|null,mode:string,signal?:AbortSignal) => apiFetch<Interview>('/interviews', {...write('POST', { job_id, resume_id, mode }),signal})
export const answerInterview = (id: number, answer: string, round: number, version:number, request_id:string) => apiFetch<Interview>('/interviews/' + id + '/turn', write('POST', { answer, round, version, request_id }))
export const finishInterview = (id: number) => apiFetch<{ report: InterviewReport }>('/interviews/' + id + '/finish', { method: 'POST' })

export async function downloadResume(resume: Resume) {
  const apiBase = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '')
  const response = await fetch(apiBase + '/resumes/' + resume.id + '/pdf', {
    headers: { Authorization: 'Bearer ' + getToken() },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(typeof body.detail === 'string' ? body.detail : '暂时无法下载简历')
  }
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = (resume.title.trim() || '求职简历') + '.pdf'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function errorMessage(error: unknown, fallback = '操作未完成，请重试') {
  if (error instanceof TypeError) return '网络连接失败，请检查网络后重试'
  return error instanceof Error ? error.message : fallback
}

export function dateLabel(value: string) {
  const date = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z')
  return Number.isNaN(date.valueOf()) ? value : new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' }).format(date)
}
