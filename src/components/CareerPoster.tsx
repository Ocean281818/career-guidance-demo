import { useEffect, useRef, useState } from 'react'
import { apiFetch } from '../lib/api'
import { Icon } from './Icon'
import '../styles/poster.css'

type PosterDimension = { key: string; label: string; score: number | null; scale?: string }
type Props = {
  direction: string
  dimensions: ReadonlyArray<PosterDimension>
  matchScore?: number | null
}
type PosterResult = { mode: 'image'; image: string } | { mode: 'layout'; reason: string }
type SavedPoster = Extract<PosterResult, { mode: 'image' }> | { mode: 'empty' }
type PosterStyle = keyof typeof styles

async function decodeIllustration(src: string) {
  if (!src.startsWith('data:image/png;base64,')) throw new Error('Unexpected image')
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

const styles = {
  ocean: { label: '海岸航线', light: '#e4f3ff', accent: '#125fc2', deep: '#16335a' },
  city: { label: '未来城市', light: '#ebe7fd', accent: '#5943a5', deep: '#2c2550' },
  minimal: { label: '浅色几何', light: '#e7f5f2', accent: '#086a6c', deep: '#1a4343' },
}

const posterWidth = 960
const posterHeight = 1200
const posterFont = '"PingFang SC", "Microsoft YaHei", sans-serif'

function fitText(ctx: CanvasRenderingContext2D, text: string, width: number) {
  if (ctx.measureText(text).width <= width) return text
  const chars = Array.from(text)
  while (chars.length && ctx.measureText(chars.join('') + '…').width > width) chars.pop()
  return chars.join('') + '…'
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const right = x + width
  const bottom = y + height
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(right, y, right, bottom, radius)
  ctx.arcTo(right, bottom, x, bottom, radius)
  ctx.arcTo(x, bottom, x, y, radius)
  ctx.arcTo(x, y, right, y, radius)
  ctx.closePath()
}

function drawPoster(canvas: HTMLCanvasElement, props: Props, style: PosterStyle, image?: HTMLImageElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const palette = styles[style]
  ctx.clearRect(0, 0, posterWidth, posterHeight)
  ctx.fillStyle = '#f7faff'
  ctx.fillRect(0, 0, posterWidth, posterHeight)
  ctx.fillStyle = palette.accent
  ctx.font = '600 24px ' + posterFont
  ctx.fillText('大海大海浪浪浪', 64, 72)
  ctx.font = '400 22px ' + posterFont
  ctx.textAlign = 'right'
  const date = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
  ctx.fillText(date, posterWidth - 64, 72)
  ctx.textAlign = 'left'

  ctx.fillStyle = palette.deep
  ctx.font = '700 62px ' + posterFont
  ctx.fillText('职业成长画像', 64, 157)
  ctx.font = '500 29px ' + posterFont
  ctx.fillText(fitText(ctx, props.direction || '探索职业方向', 540), 64, 215)
  if (props.matchScore != null) {
    ctx.fillStyle = palette.accent
    ctx.font = '600 23px ' + posterFont
    ctx.textAlign = 'right'
    ctx.fillText('岗位匹配 ' + props.matchScore + '%', 896, 215)
    ctx.textAlign = 'left'
  }

  ctx.save()
  roundedRect(ctx, 64, 260, 832, 388, 32)
  ctx.clip()
  if (image) {
    const scale = Math.max(832 / image.naturalWidth, 388 / image.naturalHeight)
    const width = image.naturalWidth * scale
    const height = image.naturalHeight * scale
    ctx.drawImage(image, 64 + (832 - width) / 2, 260 + (388 - height) / 2, width, height)
  } else {
    const gradient = ctx.createLinearGradient(64, 260, 896, 648)
    gradient.addColorStop(0, palette.light)
    gradient.addColorStop(1, '#ffffff')
    ctx.fillStyle = gradient
    ctx.fillRect(64, 260, 832, 388)
    ctx.strokeStyle = palette.accent
    ctx.lineWidth = 2
    ctx.globalAlpha = 0.24
    for (const offset of [0, 28, 56, 84, 112, 140]) {
      ctx.beginPath()
      ctx.moveTo(12, 515 + offset)
      ctx.bezierCurveTo(180, 360 + offset, 370, 655 + offset, 607, 467 + offset)
      ctx.bezierCurveTo(770, 338 + offset, 825, 330 + offset, 960, 348 + offset)
      ctx.stroke()
    }
  }
  ctx.restore()

  ctx.fillStyle = '#fff'
  roundedRect(ctx, 64, 686, 832, 414, 32)
  ctx.fill()
  ctx.fillStyle = palette.deep
  ctx.font = '650 26px ' + posterFont
  ctx.fillText('能力概况', 94, 744)

  const dimensions = props.dimensions.slice(0, 7)
  const chartValues = dimensions.map(d => d.score == null ? null : Math.max(0, Math.min(100, d.score)) / 100)
  const centerX = 238
  const centerY = 906
  const radius = 119
  function point(index: number, value: number) {
    const angle = -Math.PI / 2 + 2 * Math.PI * index / dimensions.length
    return [centerX + Math.cos(angle) * radius * value, centerY + Math.sin(angle) * radius * value] as const
  }
  function polygon(values: number[]) {
    ctx!.beginPath()
    values.forEach((value, index) => {
      const p = point(index, value)
      if (index === 0) ctx!.moveTo(...p)
      else ctx!.lineTo(...p)
    })
    ctx!.closePath()
  }
  if (dimensions.length >= 3) {
    ctx.strokeStyle = '#b9cbe0'
    ctx.lineWidth = 1.5
    for (const tier of [0.25, 0.5, 0.75, 1]) {
      polygon(dimensions.map(() => tier))
      ctx.stroke()
    }
    dimensions.forEach((_, i) => {
      ctx.beginPath()
      ctx.moveTo(centerX, centerY)
      ctx.lineTo(...point(i, 1))
      ctx.stroke()
    })
    if (chartValues.every(value => value != null)) {
      polygon(chartValues as number[])
      ctx.fillStyle = palette.light
      ctx.fill()
      ctx.strokeStyle = palette.accent
      ctx.lineWidth = 3
      ctx.stroke()
    }
    ctx.fillStyle = palette.accent
    chartValues.forEach((value, index) => {
      if (value == null) return
      ctx.beginPath()
      ctx.arc(...point(index, value), 6, 0, Math.PI * 2)
      ctx.fill()
    })
  }
  if (!chartValues.some(value => value != null)) {
    ctx.fillStyle = '#526780'
    ctx.font = '500 23px ' + posterFont
    ctx.textAlign = 'center'
    ctx.fillText('等待能力记录', centerX, 1048)
    ctx.textAlign = 'left'
  }

  ctx.font = '500 24px ' + posterFont
  dimensions.forEach((dimension, index) => {
    const y = 796 + index * 40
    ctx.fillStyle = palette.deep
    ctx.fillText(fitText(ctx, dimension.label, 290), 432, y)
    ctx.textAlign = 'right'
    ctx.fillStyle = dimension.score == null ? '#526780' : palette.accent
    ctx.fillText(dimension.score == null ? '待补充' : dimension.score + (dimension.scale ?? ' 分'), 864, y)
    ctx.textAlign = 'left'
  })
  ctx.fillStyle = '#526780'
  ctx.font = '400 20px ' + posterFont
  ctx.fillText('基于测评、自评及成长记录，供个人学习参考', 64, 1150)
}

export function CareerPoster({ direction, dimensions, matchScore }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const requestRef = useRef<AbortController | null>(null)
  const [style, setStyle] = useState<PosterStyle>('ocean')
  const [picture, setPicture] = useState<{ direction: string; style: PosterStyle; image: HTMLImageElement }>()
  const [generating, setGenerating] = useState(false)
  const [message, setMessage] = useState('')
  const preview = picture?.direction === direction && picture.style === style ? picture.image : undefined

  useEffect(() => {
    if (canvasRef.current) drawPoster(canvasRef.current, { direction, dimensions, matchScore }, style, preview)
  }, [direction, dimensions, matchScore, style, preview])

  useEffect(() => {
    const controller = new AbortController()
    apiFetch<SavedPoster>('/profile/poster?style=' + style, { signal: controller.signal })
      .then(async result => {
        if (result.mode !== 'image' || controller.signal.aborted) return
        const image = await decodeIllustration(result.image)
        if (!controller.signal.aborted) setPicture({ direction, style, image })
      })
      .catch(() => { /* The local layout stays available when a saved image cannot be loaded. */ })
    return () => controller.abort()
  }, [direction, style])

  useEffect(() => () => requestRef.current?.abort(), [])

  async function generate() {
    if (requestRef.current) return
    const controller = new AbortController()
    requestRef.current = controller
    setGenerating(true)
    setMessage('GPT 正在绘制插画，期间可下载基础海报。')
    try {
      const result = await apiFetch<PosterResult>('/profile/poster', {
        method: 'POST',
        body: JSON.stringify({ style }),
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (result.mode === 'layout') {
        setMessage(result.reason)
        return
      }
      const image = await decodeIllustration(result.image)
      if (controller.signal.aborted) return
      setPicture({ direction, style, image })
      setMessage('GPT 插画已就绪，可下载海报。')
    } catch {
      if (!controller.signal.aborted) setMessage('暂未生成插画，仍可下载基础海报。')
    } finally {
      if (requestRef.current === controller) requestRef.current = null
      if (!controller.signal.aborted) setGenerating(false)
    }
  }

  function download() {
    canvasRef.current?.toBlob((blob) => {
      if (!blob) {
        setMessage('海报保存失败，请重试。')
        return
      }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = '职业成长画像.png'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 5000)
    }, 'image/png')
  }

  return (
    <section className="career-poster" aria-label="职业成长海报">
      <div className="career-poster-content">
        <h3>职业成长海报</h3>
        <p className="muted">海报使用当前能力数据，GPT 只绘制插画。下载的 PNG 由你决定是否分享。</p>
        <label className="career-poster-field">
          <span>插画风格</span>
          <select value={style} disabled={generating} onChange={(event) => { setStyle(event.target.value as PosterStyle); setMessage('') }}>
            {Object.entries(styles).map(([value, option]) => <option key={value} value={value}>{option.label}</option>)}
          </select>
        </label>
        <div className="career-poster-actions">
          <button type="button" className="primary-button" disabled={generating || !!preview} onClick={() => void generate()}>
            <Icon name="spark" />{generating ? '正在生成…' : preview ? 'GPT 插画已生成' : '生成 GPT 插画'}
          </button>
          <button type="button" className="secondary-button" onClick={download}>
            <Icon name="download" />{preview ? '下载 PNG 海报' : '下载基础海报'}
          </button>
        </div>
        <p className="career-poster-status" role="status">
          {message || (preview ? '已载入你上次生成的 GPT 插画。' : '当前预览为基础海报，可以直接下载。')}
        </p>
      </div>
      <figure className="career-poster-preview">
        <canvas ref={canvasRef} width={posterWidth} height={posterHeight} role="img" aria-label="职业成长画像海报预览" />
      </figure>
    </section>
  )
}
