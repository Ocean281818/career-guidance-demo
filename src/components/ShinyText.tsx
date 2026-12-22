import type { CSSProperties, ReactNode } from 'react'

type Props = {
  children: ReactNode
  className?: string
}

/**
 * React adaptation of VueBits ShinyText. The local copy keeps the small
 * animation self-contained and respects prefers-reduced-motion.
 */
export function ShinyText({ children, className = '' }: Props) {
  const style: CSSProperties = {
    '--shiny-text': 'linear-gradient(120deg, #b9d7ff 20%, #ffffff 38%, #b9d7ff 56%)',
  } as CSSProperties
  return <span className={'shiny-text ' + className} style={style}>{children}</span>
}
