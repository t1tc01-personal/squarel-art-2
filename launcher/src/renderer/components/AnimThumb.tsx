/**
 * Plays frames of a preview strip (preview.png from Squarel) on a canvas, pixel-sharp. Used by art
 * cards (hover), the animation rows and the art page's player.
 */
import { useEffect, useRef } from 'react'
import type { ArtPreview } from '../api'

/** True when the OS asks for less motion: nothing plays by itself then. */
export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

/** Loads a preview strip once per data URL. */
const images = new Map<string, HTMLImageElement>()
export function stripImage(png: string): HTMLImageElement {
  let img = images.get(png)
  if (!img) {
    img = new Image()
    img.src = png
    images.set(png, img)
  }
  return img
}

export function AnimThumb({
  preview,
  from,
  to,
  playing,
  size,
  speed = 1,
  onFrame,
  frame,
}: {
  preview: ArtPreview
  /** First and last frame index of the clip (a tag); default all frames. */
  from?: number
  to?: number
  playing: boolean
  /** Longest side of the canvas in CSS px. */
  size: number
  speed?: number
  /** Reports the frame shown (0-based inside the clip). */
  onFrame?(i: number): void
  /** Shows this frame (inside the clip) when not playing. */
  frame?: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const a = Math.max(0, Math.min(from ?? 0, preview.frames.length - 1))
  const b = Math.max(a, Math.min(to ?? preview.frames.length - 1, preview.frames.length - 1))
  const scale = Math.max(1, Math.floor(size / Math.max(preview.frameW, preview.frameH)))

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const g = el.getContext('2d')
    if (!g) return
    const img = stripImage(preview.png)
    let i = Math.min(frame ?? 0, b - a)
    let timer: ReturnType<typeof setTimeout> | undefined
    let live = true
    /** A strip that failed to decode is `complete` with no size: drawing it would throw. */
    const usable = () => img.complete && img.naturalWidth > 0
    const draw = () => {
      const f = preview.frames[a + i]
      if (!f || !usable()) return
      g.imageSmoothingEnabled = false
      g.clearRect(0, 0, el.width, el.height)
      try {
        g.drawImage(img, f.x, 0, preview.frameW, preview.frameH, 0, 0, el.width, el.height)
      } catch {
        return // a broken strip shows nothing rather than taking the window down
      }
      onFrame?.(i)
    }
    const tick = () => {
      if (!live) return
      draw()
      if (!playing || b === a) return
      const ms = (preview.frames[a + i]?.durationMs ?? 100) / speed
      i = i >= b - a ? 0 : i + 1
      timer = setTimeout(tick, ms)
    }
    // Several players share one image: each waits with its own listener (onload would keep only the last).
    if (img.complete) tick()
    else img.addEventListener('load', tick, { once: true })
    return () => {
      live = false
      img.removeEventListener('load', tick)
      if (timer) clearTimeout(timer)
    }
  }, [preview, a, b, playing, speed, frame, onFrame])

  return (
    <canvas
      ref={canvas}
      className="anim-canvas"
      width={preview.frameW * scale}
      height={preview.frameH * scale}
    />
  )
}
