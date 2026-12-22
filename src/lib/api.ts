export type ApiUser = {
  id?: number
  username: string
  role: 'student' | 'teacher' | 'alumni' | 'admin'
  display_name: string
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '')

export function getToken() {
  return window.localStorage.getItem('career-demo-token') || ''
}

export function clearSession() {
  window.localStorage.removeItem('career-demo-token')
  window.localStorage.removeItem('career-demo-user')
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  headers.set('Content-Type', 'application/json')
  const token = getToken()
  if (token) headers.set('Authorization', 'Bearer ' + token)

  const response = await fetch(API_BASE_URL + path, { ...options, headers })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 422 && data.errors?.length) {
      const label = data.errors[0].loc?.slice(-1)[0]
      const fields: Record<string,string> = {username:'账号请使用字母、数字或 @._+-', projects:'项目数量或长度超限', skills:'技能数量或长度超限', answer:'回答最多 1800 字', detail:'项目描述最多 1000 字', name:'名称请填写 1–80 字', source_url:'链接需以 http:// 或 https:// 开头'}
      throw new Error(fields[label] || '请检查填写的内容与长度')
    }
    throw new Error(data.detail || '请求失败（' + response.status + '）')
  }
  return data as T
}

export async function login(username: string, password: string) {
  const result = await apiFetch<{ token: string; user: ApiUser }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })
  window.localStorage.setItem('career-demo-token', result.token)
  window.localStorage.setItem('career-demo-user', JSON.stringify({
    name: result.user.display_name,
    role: result.user.role,
    username: result.user.username,
  }))
  return result.user
}

export async function register(username: string, password: string, displayName: string, inviteCode: string) {
  const result = await apiFetch<{ token: string; user: ApiUser }>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password, display_name: displayName, invite_code: inviteCode }),
  })
  window.localStorage.setItem('career-demo-token', result.token)
  window.localStorage.setItem('career-demo-user', JSON.stringify({
    name: result.user.display_name,
    role: result.user.role,
    username: result.user.username,
  }))
  return result.user
}

export type Invite = {
  id: number
  code_hint: string
  role: 'student' | 'teacher' | 'alumni'
  status: 'unused' | 'used' | 'disabled' | 'expired'
  expires_at?: string | null
  created_at: string
  used_at?: string | null
  used_by_name?: string | null
  used_by_username?: string | null
}

export function getInvites() {
  return apiFetch<Invite[]>('/admin/invites')
}

export function generateInvites(count: number, role: 'student' | 'teacher' | 'alumni', expiresAt?: string) {
  return apiFetch<{ codes: string[]; count: number; role: string }>('/admin/invites/generate', {
    method: 'POST',
    body: JSON.stringify({ count, role, expires_at: expiresAt || null }),
  })
}

export function disableInvite(id: number) {
  return apiFetch('/admin/invites/' + id + '/disable', { method: 'POST' })
}

export type AISettings = {
  base_url: string
  model: string
  reasoning_effort: string
  context_window_tokens: number
  max_output_tokens: number
  enabled: boolean
  configured: boolean
  mode: 'live' | 'demo' | 'unavailable'
}

export type AdminUser = ApiUser & { created_at: string; last_login_at?: string | null }
export type ActivityLog = { id: number; username?: string; action: string; created_at: string }

export function getAdminUsers() {
  return apiFetch<AdminUser[]>('/admin/users')
}

export function getAdminLogs() {
  return apiFetch<ActivityLog[]>('/admin/logs')
}

export function getAdminSettings() {
  return apiFetch<AISettings>('/admin/settings')
}

export function updateAdminSettings(input: { base_url?: string; model?: string; max_output_tokens?: number; enabled?: boolean }) {
  return apiFetch<AISettings>('/admin/settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export type JobApi = {
  id: number
  title: string
  company: string
  description: string
  location: string
  created_by?: number
  source_url?: string
  source_name?: string
  saved?:boolean;archived?:number;expired?:boolean;salary?:string;deadline?:string;revision?:number
  source_date?: string
  verification_status?: 'open' | 'unverified' | 'expired' | 'reference'
  verified_at?: string
  data_kind?: 'public' | 'demo_template' | 'user'
  analysis: {
    education?: string
    experience?: string
    advice?: string
    evidence?: string[]
    responsibilities?: string
    required_skills?: string[]
    preferred_skills?: string[]
    days_per_week?: number | null
    minimum_months?: number | null
    summary?: string
  }
}

export function getJobs() {
  return apiFetch<JobApi[]>('/jobs')
}

export function createJob(input: { title: string; company: string; description: string; location?: string }) {
  return apiFetch<JobApi>('/jobs', { method: 'POST', body: JSON.stringify(input) })
}

export function analyzeJob(id: number) {
  return apiFetch<JobApi['analysis']>('/jobs/' + id + '/analyze', { method: 'POST' })
}

export type Recommendation = {
  id: number
  student_id: number
  display_name: string
  major?: string
  grade?: string
  skills: Array<{ name?: string; level?: number; label?: string }>
  availability: Record<string, unknown>
  resume_id?: number | null
  job_id: number
  job_title: string
  resume_title: string
  score?: number | null
  time_reasons?: string[]
  missing_skills?: string[]
  matched_skills?: string[]
}

export function getTeacherRecommendations(jobId?: number) {
  return apiFetch<Recommendation[]>('/teacher/recommendations' + (jobId ? '?job_id=' + jobId : ''))
}

export async function downloadTeacherZip(jobId: number, resumeIds: number[],batch=1) {
  const response = await fetch(API_BASE_URL + '/teacher/resumes/zip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() },
    body: JSON.stringify({ job_id: jobId, resume_ids: resumeIds }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(typeof body.detail === 'string' ? body.detail : '暂时无法下载简历')
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(await response.blob())
  link.download = 'authorized-resumes-'+jobId+'-'+batch+'.zip'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
