import type { ReactNode } from 'react'

export function PageState({ title, description, action, loading }: {
  title: string
  description?: string
  action?: ReactNode
  loading?: boolean
}) {
  return <section className="panel page-state" role="status" aria-live="polite" aria-busy={loading || undefined}>
    {loading && <span className="busy-ring" aria-hidden="true" />}
    <h2>{title}</h2>
    {description && <p className="muted">{description}</p>}
    {action && <div className="page-state-action">{action}</div>}
  </section>
}

export function RequestError({ message, retry }: { message: string; retry?: () => void }) {
  if (!message) return null
  return <div className="request-error" role="alert">
    <span>{message}</span>
    {retry && <button type="button" className="text-button" onClick={retry}>重试</button>}
  </div>
}
