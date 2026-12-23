const particleTargetSelector = [
  'button.primary-button',
  'a.primary-button',
  'button.send-button',
  'button.jobs-entry',
  '[data-pixel-particles]',
].join(', ')

const particlePresets = [
  { x: '-38px', y: '-25px', size: '6px', color: '#ffe47a', rotation: '-18deg', delay: '0ms' },
  { x: '34px', y: '-28px', size: '5px', color: '#83cd61', rotation: '22deg', delay: '16ms' },
  { x: '-48px', y: '-4px', size: '5px', color: '#5ea9dd', rotation: '-32deg', delay: '24ms' },
  { x: '48px', y: '8px', size: '6px', color: '#ffcf57', rotation: '28deg', delay: '32ms' },
  { x: '-27px', y: '36px', size: '5px', color: '#83cd61', rotation: '18deg', delay: '48ms' },
  { x: '27px', y: '40px', size: '6px', color: '#5ea9dd', rotation: '-24deg', delay: '56ms' },
  { x: '-8px', y: '-46px', size: '5px', color: '#ffcf57', rotation: '-12deg', delay: '72ms' },
  { x: '9px', y: '48px', size: '5px', color: '#ffe47a', rotation: '14deg', delay: '80ms' },
  { x: '-17px', y: '-15px', size: '4px', color: '#83cd61', rotation: '-40deg', delay: '36ms' },
  { x: '20px', y: '18px', size: '4px', color: '#ffcf57', rotation: '36deg', delay: '64ms' },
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

function emit(target: ParticleTarget, clientX?: number, clientY?: number) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  removeOldestBurst()
  const burst = document.createElement('span')
  const rect = target.getBoundingClientRect()
  const hasPointerPosition = Number.isFinite(clientX) && Number.isFinite(clientY)
  const originX = hasPointerPosition ? clientX as number : rect.left + rect.width / 2
  const originY = hasPointerPosition ? clientY as number : rect.top + rect.height / 2
  burst.className = 'pixel-particle-burst'
  burst.setAttribute('aria-hidden', 'true')
  burst.style.setProperty('--particle-origin-x', `${originX}px`)
  burst.style.setProperty('--particle-origin-y', `${originY}px`)

  for (const preset of particlePresets) {
    const particle = document.createElement('i')
    particle.style.setProperty('--particle-x', preset.x)
    particle.style.setProperty('--particle-y', preset.y)
    particle.style.setProperty('--particle-size', preset.size)
    particle.style.setProperty('--particle-color', preset.color)
    particle.style.setProperty('--particle-rotation', preset.rotation)
    particle.style.setProperty('--particle-delay', preset.delay)
    burst.appendChild(particle)
  }

  document.body.appendChild(burst)
  window.setTimeout(() => burst.remove(), 820)
}

export function installPixelParticles() {
  const pointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType !== 'touch') return
    const target = findTarget(event.target)
    if (target) emit(target, event.clientX, event.clientY)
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
