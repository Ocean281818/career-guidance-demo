import { useEffect, useRef } from 'react'

// Mount the original VueBits component only in this decorative element.
export function ShinyText({ children }: { children: string }) {
  const host = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let active = true
    let dispose: (() => void) | undefined
    const element = host.current
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (element && !prefersReducedMotion.matches) {
      Promise.all([import('vue'), import('../vendor/vuebits/ShinyText.vue')]).then(([vue, component]) => {
        if (!active) return
        const app = vue.createApp(component.default, {
          text: children,
          color: '#b9d7ff',
          shineColor: '#ffffff',
          trigger: 'view',
          speed: 2.8,
          glow: 0,
        })
        app.mount(element)
        dispose = () => app.unmount()
      }).catch(() => { /* Keep the readable text fallback. */ })
    }
    return () => { active = false; dispose?.() }
  }, [children])

  return <span ref={host}>{children}</span>
}
