const particleTargetSelector = [
  'button.primary-button',
  'a.primary-button',
  'button.send-button',
  'button.jobs-entry',
  '[data-pixel-particles]',
].join(', ')

const particlePresets = [
  { side: 'top', offset: .18, x: '-18px', y: '-38px', size: '6px', color: '#ffe47a', rotation: '-18deg', delay: '0ms' },
  { side: 'top', offset: .78, x: '20px', y: '-42px', size: '5px', color: '#83cd61', rotation: '22deg', delay: '16ms' },
  { side: 'right', offset: .25, x: '42px', y: '-12px', size: '5px', color: '#5ea9dd', rotation: '-32deg', delay: '24ms' },
  { side: 'right', offset: .76, x: '48px', y: '16px', size: '6px', color: '#ffcf57', rotation: '28deg', delay: '32ms' },
  { side: 'bottom', offset: .2, x: '-24px', y: '38px', size: '5px', color: '#83cd61', rotation: '18deg', delay: '48ms' },
  { side: 'bottom', offset: .78, x: '22px', y: '46px', size: '6px', color: '#5ea9dd', rotation: '-24deg', delay: '56ms' },
  { side: 'left', offset: .24, x: '-42px', y: '-14px', size: '5px', color: '#ffcf57', rotation: '-12deg', delay: '72ms' },
  { side: 'left', offset: .76, x: '-48px', y: '18px', size: '5px', color: '#ffe47a', rotation: '14deg', delay: '80ms' },
  { side: 'top', offset: .5, x: '2px', y: '-50px', size: '4px', color: '#83cd61', rotation: '-40deg', delay: '36ms' },
  { side: 'bottom', offset: .5, x: '-2px', y: '52px', size: '4px', color: '#ffcf57', rotation: '36deg', delay: '64ms' },
] as const

type ParticleTarget = HTMLElement & { disabled?: boolean }

function findTarget(target: EventTarget | null): ParticleTarget | null {
  if (!(target instanceof Element)) return null
  const element = target.closest<ParticleTarget>(particleTargetSelector)
  if (!element || !element.closest('.pixel-theme')) return null
  if (element.closest('[data-no-pixel-particles]')) return null
  if (element.disabled || element.getAttribute('aria-disabled') === 'true') return null
  return element
}

function removeOldestBurst() {
  const bursts = Array.from(document.body.querySelectorAll('.pixel-particle-burst'))
  if (bursts.length >= 3) bursts[0]?.remove()
}

function getEdgeOrigin(target: ParticleTarget, side: typeof particlePresets[number]['side'], offset: number) {
  const rect = target.getBoundingClientRect()
  const x = rect.left + rect.width * offset
  const y = rect.top + rect.height * offset
  if (side === 'top') return { x, y: rect.top + 1 }
  if (side === 'right') return { x: rect.right - 1, y }
  if (side === 'bottom') return { x, y: rect.bottom - 1 }
  return { x: rect.left + 1, y }
}

function emit(target: ParticleTarget) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  removeOldestBurst()
  const burst = document.createElement('span')
  burst.className = 'pixel-particle-burst'
  burst.setAttribute('aria-hidden', 'true')

  for (const preset of particlePresets) {
    const particle = document.createElement('i')
    const origin = getEdgeOrigin(target, preset.side, preset.offset)
    particle.style.setProperty('--particle-x', preset.x)
    particle.style.setProperty('--particle-y', preset.y)
    particle.style.setProperty('--particle-origin-x', `${origin.x}px`)
    particle.style.setProperty('--particle-origin-y', `${origin.y}px`)
    particle.style.setProperty('--particle-size', preset.size)
    particle.style.setProperty('--particle-color', preset.color)
    particle.style.setProperty('--particle-rotation', preset.rotation)
    particle.style.setProperty('--particle-delay', preset.delay)
    burst.appendChild(particle)
  }

  document.body.appendChild(burst)
  window.setTimeout(() => burst.remove(), 320)
}

export function installPixelParticles() {
  const pointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType !== 'touch') return
    const target = findTarget(event.target)
    if (target) emit(target)
  }

  const keyDown = (event: KeyboardEvent) => {
    if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return
    const target = findTarget(event.target)
    if (target) emit(target)
  }

  document.addEventListener('pointerdown', pointerDown, true)
  document.addEventListener('keydown', keyDown, true)
  return () => {
    document.removeEventListener('pointerdown', pointerDown, true)
    document.removeEventListener('keydown', keyDown, true)
  }
}
