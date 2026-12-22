const paths: Record<string, string> = {
  branches:'M9 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM21 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM6 9v6m12-6q0 3-6 3t-6 3',
  code:'m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  mobile:'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2Zm4 17h2',
  test:'M5 4h14q2 0 2 2v13q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Zm3 8 3 3 5-6',
  chip:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  robot:'M12 3v4M9 3h6M6 7h12q2 0 2 2v9q0 2-2 2H6q-2 0-2-2V9q0-2 2-2ZM9 12v2m6-2v2M2 12v3m20-3v3',
  mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11v1a7 7 0 0 0 14 0v-1m-7 8v3',
  growth: 'M12 22V12Q2 12 2 4q10 0 10 8m0 4q0-10 10-10 0 10-10 10',
  phone: 'M5 3h4l2 5-3 2q1 4 6 6l2-3 5 2v4q0 3-4 2Q5 18 3 7q-1-4 2-4Z',
  home: 'M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm11 0h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM3 15q0-1 1-1h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1zm11 0q0-1 1-1h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1z',
  jobs: 'M2 8q0-2 2-2h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2zM8 6V4q0-1 1-1h6q1 0 1 1v2M2 11q10 4 20 0M12 12v3',
  resume: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 12h8m-8 4h6',
  interview: 'M7 19l-4 2 1.2-5A9 9 0 0 1 3 11.5a9.3 8.5 0 1 1 4 7.5ZM8 10h8m-8 4h5',
  teacher: 'M2 8l10-5 10 5-10 5zM6 10v7q6 5 12 0v-7M22 9v7',
  admin:'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 12l3 3 5-6',
  logout: 'M10 4H5q-2 0-2 2v12q0 2 2 2h5m5-13 5 5-5 5m5-5H9',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  external: 'M8 16 20 4m-9 0h9v9m-1 3v3q0 2-2 2H5q-2 0-2-2V7q0-2 2-2h3',
  spark: 'M10 4q1.5 7.5 8 9-6.5 1.5-8 9-1.5-7.5-8-9 6.5-1.5 8-9ZM19 2v6m-3-3h6',
  check: 'M4 12l5 5L20 6',
  lock: 'M7 10V7a5 5 0 1 1 10 0v3M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM12 14v3',
  user: 'M17 8A5 5 0 1 1 7 8a5 5 0 0 1 10 0ZM3 21q1-6 9-6t9 6',
  plus: 'M5 12h14M12 5v14', close: 'M6 6l12 12M6 18 18 6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v3q0 2 2 2h12q2 0 2-2v-3',
  search: 'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2 6 5 5',
  pin: 'M20 10q0 5-8 12-8-7-8-12a8 8 0 0 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  clock: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 6v6l4 2',
  calendar: 'M3 7q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2ZM7 3v4m10-4v4M3 10h18M7 15h4',
  next:'M9 5l7 7-7 7', down:'M6 9l6 6 6-6', send:'M12 20V4m-7 7 7-7 7 7',
  history:'M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v5l3 2',
  eye:'M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  hide:'M3 3l18 18M9 5q7-2 13 7l-3 4M6 7l-4 5q6 10 14 6M10 10a3 3 0 0 0 4 4',
}

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg className="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>
}

export function Brand() {
  return <span className="brand"><img src="/wave.svg" alt="" width="34" height="34" />大海大海浪浪浪</span>
}
