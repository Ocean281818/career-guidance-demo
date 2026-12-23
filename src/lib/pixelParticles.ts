const particleButtonSelector = 'button.primary-button, button.send-button, .entry-voice button.primary-button, button.jobs-entry'

const particles = [
  ['-22px', '-14px', '#83cd61'],
  ['18px', '-18px', '#ffcf57'],
  ['-29px', '2px', '#5ea9dd'],
  ['27px', '8px', '#83cd61'],
  ['-13px', '23px', '#ffcf57'],
  ['14px', '25px', '#5ea9dd'],
  ['-4px', '-27px', '#ffe47a'],
  ['5px', '30px', '#83cd61'],
] as const

function isEnabledButton(target: EventTarget | null): target is HTMLButtonElement {
  return target instanceof Element && !!target.closest<HTMLButtonElement>(particleButtonSelector)
    && !(target.closest<HTMLButtonElement>(particleButtonSelector)?.disabled)
    && target.closest<HTMLButtonElement>(particleButtonSelector)?.getAttribute('aria-disabled') !== 'true'
}

function emit(button: HTMLButtonElement) {
  const previous = button.querySelector('.pixel-particle-burst')
  previous?.remove()

  const burst = document.createElement('span')
  burst.className = 'pixel-particle-burst'
  burst.setAttribute('aria-hidden', 'true')
  for (const [x, y, color] of particles) {
    const particle = document.createElement('i')
    particle.style.setProperty('--particle-x', x)
    particle.style.setProperty('--particle-y', y)
    particle.style.setProperty('--particle-color', color)
    burst.appendChild(particle)
  }
  button.appendChild(burst)
  window.setTimeout(() => burst.remove(), 680)
}

export function installPixelParticles() {
  const pointerDown = (event: PointerEvent) => {
    if (!isEnabledButton(event.target)) return
    const button = (event.target as Element).closest<HTMLButtonElement>(particleButtonSelector)
    if (button) emit(button)
  }
  const keyDown = (event: KeyboardEvent) => {
    if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return
    if (!isEnabledButton(event.target)) return
    const button = (event.target as Element).closest<HTMLButtonElement>(particleButtonSelector)
    if (button) emit(button)
  }
  document.addEventListener('pointerdown', pointerDown, true)
  document.addEventListener('keydown', keyDown, true)
  return () => {
    document.removeEventListener('pointerdown', pointerDown, true)
    document.removeEventListener('keydown', keyDown, true)
  }
}
