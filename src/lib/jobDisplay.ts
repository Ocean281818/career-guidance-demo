import type { JobApi } from './api'

export function jobKind(job: JobApi) {
  if (job.data_kind === 'public') return 'public'
  if (job.data_kind === 'demo_template' || (job.company === '示例企业' && job.analysis?.summary === '演示岗位，仅用于体验。')) return 'sample'
  return 'user'
}

export const verificationLabel: Record<string, string> = {
  open: '已核验在招',
  unverified: '待核验',
  expired: '可能过期',
  reference: '职业参考',
}

export function verificationStatus(job: JobApi) {
  if (job.verification_status) return job.verification_status
  if (job.data_kind === 'demo_template') return 'reference'
  if (job.expired) return 'expired'
  return job.data_kind === 'public' ? 'unverified' : 'unverified'
}

export function jobTitle(job?: JobApi) {
  if (!job) return ''
  return jobKind(job) === 'sample' ? job.title.replace(/^岗位样例 · /, '') : job.title
}

export function companyName(job: JobApi) {
  return jobKind(job) === 'sample' ? job.company.replace(/^岗位样例企业 · /, '') : job.company
}

export const kindLabels = { public: '公开岗位', sample: '岗位样例', user: '自录岗位' }

export function jobOption(job: JobApi) {
  const title = jobKind(job) === 'sample' ? '样例 · ' + jobTitle(job) : job.title
  return [title, companyName(job)].filter(Boolean).join(' · ')
}

export const earlyCareer = (job: JobApi) =>
  jobKind(job)!=='sample' && /实习|校招|应届|intern\b|fresh grad/i.test(job.title)

export function orderJobs<T extends JobApi>(jobs: T[]) {
  return [...jobs].sort((a, b) =>
    Number(!!(a.expired||a.archived))-Number(!!(b.expired||b.archived)) ||
    Number(jobKind(a) === 'sample') - Number(jobKind(b) === 'sample') ||
    Number(earlyCareer(b)) - Number(earlyCareer(a)) ||
    (b.source_date || '').localeCompare(a.source_date || ''))
}
