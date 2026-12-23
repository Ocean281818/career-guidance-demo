// Solid silhouettes drawn on a 16 × 16 grid stay crisp at small sizes.
const pixels: Record<string, string> = {
  branches:'M1 1h5v5H4v2h7V6H9V1h5v5h-1v4H4v1h2v4H1v-4h1V6H1z',
  code:'M4 4h2v2H4v1H3v2h1v1h2v2H4v-1H2V9H1V7h1V5h2zM10 4h2v1h2v2h1v2h-1v2h-2v1h-2v-2h2V9h1V7h-1V6h-2zM8 2h2v4H9v4H8v4H6v-4h1V6h1z',
  mobile:'M3 1h10v14H3zM5 3v8h6V3zM7 12v1h2v-1z',
  test:'M1 1h14v14H1zM3 3v10h10V3zM4 7h2v2h2V7h2V5h2v3h-2v2H8v1H6V9H4z',
  chip:'M3 3h10v10H3zM5 5v6h6V5zM6 6h4v4H6zM5 1h2v2H5zM9 1h2v2H9zM5 13h2v2H5zM9 13h2v2H9zM1 5h2v2H1zM1 9h2v2H1zM13 5h2v2h-2zM13 9h2v2h-2z',
  robot:'M7 1h2v3h5v3h2v4h-2v3H2v-3H0V7h2V4h5zM4 6v6h8V6zM5 7h2v3H5zM9 7h2v3H9z',
  mic:'M6 1h4v1h1v6h-1v1H6V8H5V2h1zM2 6h2v4h2v1h4v-1h2V6h2v5h-2v1h-2v1H9v2H7v-2H6v-1H4v-1H2z',
  logout:'M1 1h7v2H3v10h5v2H1zM10 4h2v2h2v1h1v2h-1v1h-2v2h-2v-2h1V9H6V7h5V6h-1z',
  external:'M8 1h7v7h-2V5h-2v2H9v2H7v2H5V9h2V7h2V5h2V3H8zM1 3h5v2H3v8h8v-3h2v5H1z',
  close:'M2 2h3v2h2v2h2V4h2V2h3v3h-2v2h-2v2h2v2h2v3h-3v-2H9v-2H7v2H5v2H2v-3h2V9h2V7H4V5H2z',
  download:'M7 1h2v6h2V5h2v3h-2v2H9v2H7v-2H5V8H3V5h2v2h2zM1 11h2v2h10v-2h2v4H1z',
  pin:'M5 1h6v1h2v2h1v5h-2v2h-2v2H9v2H7v-2H6v-2H4V9H2V4h1V2h2zM6 4v4h4V4z',
  clock:'M4 1h8v1h2v2h1v8h-1v2h-2v1H4v-1H2v-2H1V4h1V2h2zM4 3v1H3v8h1v1h8v-1h1V4h-1V3zM7 4h2v4h2v2H7z',
  calendar:'M1 3h3V1h2v2h4V1h2v2h3v12H1zM3 7v6h10V7zM5 9h2v2H5zM9 9h2v2H9z',
  history:'M1 2h2v2h1V3h2V2h6v1h2v2h1v7h-2v2h-2v1H6v-1H4v-2h3v1h4v-1h2V6h-1V4H7v1H5v1h2v2H1zM8 6h2v3h2v2H8z',
  hide:'M1 1h2v2h2v2h2v2h2v2h2v2h2v2h2v2h-3v-2h-2v-2H8V9H6V7H4V5H2V3H1zM7 3h4v1h2v2h2v4h-2V7h-2V5H7zM1 6h2v3h2v2h3v2H5v-1H3v-2H1z',
  home: 'M7 1h2v2h2v2h2v2h2v2h-2v6H9v-5H7v5H3V9H1V7h2V5h2V3h2z',
  jobs: 'M5 1h6v3h4v10H1V4h4zM7 3v1h2V3zM3 6v2h3V7h4v1h3V6zM3 9v3h10V9h-3v1H6V9z',
  growth: 'M2 3h4v2h2v3h1V5h2V3h4v5h-2v2H9v3h3v2H4v-2h3v-3H4V8H2zM4 5v2h2V5zM11 6v2h2V6z',
  user: 'M5 1h6v1h1v6h-2v1H6V8H4V2h1zM6 4v3h4V4zM4 10h8v1h2v4h-2v-3H4v3H2v-4h2z',
  resume: 'M2 1h9v2h2v2h1v10H2zM4 3v10h8V6H9V3zM5 7h6v1H5zM5 10h5v1H5z',
  interview: 'M2 1h12v1h1v9h-1v1H8v1H6v1H4v1H2v-4H1V2h1zM3 3v7h1v2h1v-1h2v-1h6V3zM4 5h8v1H4zM4 7h5v1H4z',
  phone: 'M2 1h4v2h1v3H5v2h2v2h2v1h1V9h3v1h2v4h-1v1h-4v-1H8v-1H6v-2H4V9H3V7H2V5H1V2h1z',
  market: 'M1 13h14v2H1zM2 8h3v4H2zM7 5h3v7H7zM12 1h3v11h-3z',
  teacher: 'M1 4h3V3h3V2h2v1h3v1h3v3h-1v5h-1V7h-2v1H9v1H7V8H5V7H1zM4 9h2v1h4V9h2v4h-2v1H6v-1H4z',
  admin: 'M7 1h2v1h3v1h3v6h-1v2h-2v2h-2v1H9v1H7v-1H6v-1H4v-2H2V9H1V3h3V2h3zM4 7v2h2v2h2V9h2V7h2V5h-2v2H8v2H6V7z',
  arrow: 'M8 2h2v2h2v2h2v1h1v2h-1v1h-2v2h-2v2H8v-2h1v-2h2V9H1V7h10V6H9V4H8z',
  next: 'M4 2h3v2h2v2h2v4H9v2H7v2H4v-2h2v-2h2V6H6V4H4z',
  down: 'M2 5h3v2h2v2h2V7h2V5h3v2h-2v2h-2v2H6V9H4V7H2z',
  check: 'M1 7h2v2h2v2h2V9h2V7h2V5h2V3h2v4h-2v2h-2v2H9v2H5v-1H3v-2H1z',
  search: 'M4 1h5v1h2v2h1v5h-1v1h1v1h2v2h1v2h-3v-2h-2v-2H9v1H4v-1H2V9H1V4h1V2h2zM4 3v1H3v5h1v1h5V9h1V4H9V3z',
  lock: 'M5 1h6v2h1v4h2v8H2V7h2V3h1zM6 3v4h4V3zM7 9v4h2V9z',
  spark: 'M7 2h2v3h2v2h3v2h-3v2H9v3H7v-3H5V9H2V7h3V5h2zM12 1h2v2h-2zM2 12h2v2H2z',
  eye: 'M5 3h6v1h2v2h2v4h-2v2h-2v1H5v-1H3v-2H1V6h2V4h2zM5 5v1H4v1H3v2h1v1h1v1h6v-1h1V9h1V7h-1V6h-1V5zM6 6h4v4H6z',
  plus: 'M7 2h2v5h5v2H9v5H7V9H2V7h5z',
  send: 'M7 1h2v2h2v2h2v2h2v2h-3V7h-2V5H9v10H7V5H6v2H4v2H1V7h2V5h2V3h2z',
}

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg className="icon" aria-hidden="true" width={size} height={size}
    viewBox="0 0 16 16" shapeRendering="crispEdges" fill="currentColor" fillRule="evenodd">
    <path d={pixels[name]} />
  </svg>
}

export function Brand() {
  return <span className="brand"><img src="/wave.svg" alt="" width="34" height="34" />大海大海浪浪浪</span>
}
