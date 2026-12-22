type Props = { name: string; size?: number }

const glyphs: Record<string, string> = {
  home: '⌂',
  jobs: '⌕',
  resume: '▤',
  interview: '◌',
  teacher: '⌘',
  admin: '⚙',
  logout: '↪',
  arrow: '→',
  spark: '✦',
  check: '✓',
  lock: '◉',
  user: '○',
  plus: '+',
  download: '↓',
  play: '▶',
  settings: '⚙',
}

export function Icon({ name, size = 18 }: Props) {
  return <span aria-hidden="true" className="icon" style={{ fontSize: size }}>{glyphs[name] ?? '·'}</span>
}
