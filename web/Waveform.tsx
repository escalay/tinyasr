import { useEffect, useRef, type RefObject } from 'react'

type Props = { levels: RefObject<number[]>; listening: boolean }

const illustration = (x: number) => {
  const peak = (center: number, width: number) => Math.exp(-(((x - center) / width) ** 2))
  const shape =
    0.22 * peak(0.13, 0.05) +
    0.64 * peak(0.29, 0.06) +
    0.4 * peak(0.4, 0.038) +
    0.96 * peak(0.55, 0.073) +
    0.5 * peak(0.7, 0.046) +
    0.28 * peak(0.84, 0.06)
  return shape * (0.32 + 0.5 * Math.abs(Math.sin(x * 153)) + 0.17 * Math.cos(x * 367))
}

export const Waveform = ({ levels, listening }: Props) => {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current!
    const ctx = element.getContext('2d')
    if (!ctx) return
    const render = () => {
      const { width, height } = element.getBoundingClientRect()
      const ratio = window.devicePixelRatio || 1
      if (element.width !== Math.round(width * ratio) || element.height !== Math.round(height * ratio)) {
        element.width = Math.round(width * ratio)
        element.height = Math.round(height * ratio)
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      const spacing = width < 500 ? 5 : 6
      const count = Math.floor(width / spacing)
      ctx.lineWidth = width < 500 ? 2.5 : 3
      ctx.lineCap = 'round'
      const gradient = ctx.createLinearGradient(0, 0, width, 0)
      gradient.addColorStop(0, '#78eac56b')
      gradient.addColorStop(0.36, '#76e5c4')
      gradient.addColorStop(0.63, '#a3f4db')
      gradient.addColorStop(1, listening ? '#83edce' : '#78eac56b')
      ctx.strokeStyle = gradient
      ctx.beginPath()
      for (let i = 0; i < count; i++) {
        const fraction = (i + 0.5) / count
        const level = levels.current.at(i - count) ?? 0
        const amplitude = listening ? Math.min(1, Math.sqrt(level * 6)) : illustration(fraction)
        const half = Math.max(0.4, amplitude * (height / 2 - 2))
        ctx.moveTo(fraction * width, height / 2 - half)
        ctx.lineTo(fraction * width, height / 2 + half)
      }
      ctx.stroke()
    }
    const observer = new ResizeObserver(render)
    observer.observe(element)
    const interval = listening ? window.setInterval(render, 50) : undefined
    render()
    return () => {
      observer.disconnect()
      clearInterval(interval)
    }
  }, [levels, listening])
  return <canvas ref={canvas} aria-hidden="true" className="block h-20 w-full sm:h-24" />
}
