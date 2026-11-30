/**
 * Blender-only parts of the integration page (Figma "App v2 / Blender", 96:9658): the rigged-mannequin
 * hero and the three cards (version, rigs, last render). Everything else comes from the manifest.
 */
import { useEffect, useState } from 'react'
import type { CheckResult, ComponentView, Level } from '../../shared/model'
import { api, type RigSummary } from '../api'
import { report } from '../app-context'
import { Icon, type IconName } from '../components/Icon'
import { StatusPill } from '../components/StatusPill'
import { ago } from '../format'

const W = 110
const H = 38
/** Dashed ground line under the mannequins. */
const GROUND = Array.from({ length: 22 }, (_, i) => 46 + i * 2)
/** One mannequin, 12×26 cells on the banner grid, feet on y = 32. */
const BODY = [
  { x: 4, y: 0, w: 4, h: 4 }, // head
  { x: 3, y: 5, w: 6, h: 8 }, // torso
  { x: 1, y: 5, w: 2, h: 7 }, // back arm
  { x: 9, y: 5, w: 2, h: 7 }, // front arm
  { x: 3, y: 13, w: 2, h: 13 }, // back leg
  { x: 7, y: 13, w: 2, h: 13 }, // front leg
]
/** Bones (yellow) and joints (blue) of the right-hand mannequin, in its own cells. */
const BONES = [
  { x: 5.75, y: 1, w: 0.5, h: 12 },
  { x: 2, y: 5.75, w: 8, h: 0.5 },
  { x: 1.75, y: 6, w: 0.5, h: 6 },
  { x: 9.75, y: 6, w: 0.5, h: 6 },
  { x: 3.75, y: 13, w: 0.5, h: 12 },
  { x: 7.75, y: 13, w: 0.5, h: 12 },
]
const JOINTS = [
  [5.5, 1],
  [5.5, 5.5],
  [1.5, 5.5],
  [9.5, 5.5],
  [1.5, 11],
  [9.5, 11],
  [3.5, 13],
  [7.5, 13],
  [3.5, 19],
  [7.5, 19],
  [3.5, 25],
  [7.5, 25],
]

function Mannequin({ x, rigged }: { x: number; rigged?: boolean }) {
  return (
    <g transform={`translate(${x} 6)`}>
      {BODY.map((b) => (
        <rect
          key={`${b.x}-${b.y}`}
          x={b.x}
          y={b.y}
          width={b.w}
          height={b.h}
          fill={rigged ? '#94B0C2' : '#566C86'}
        />
      ))}
      {rigged &&
        BONES.map((b) => (
          <rect key={`b${b.x}-${b.y}`} x={b.x} y={b.y} width={b.w} height={b.h} fill="#FFD23F" />
        ))}
      {rigged &&
        JOINTS.map(([jx, jy]) => (
          <rect key={`j${jx}-${jy}`} x={jx - 0.5} y={jy - 0.5} width={1} height={1} fill="#29ADFF" />
        ))}
    </g>
  )
}

/** Dark workshop grid with three mannequins; the last one shows its bones (the rig). */
export function BlenderHero() {
  const dots: { x: number; y: number }[] = []
  for (let y = 2; y < H; y += 3) for (let x = 2; x < W; x += 3) dots.push({ x, y })
  return (
    <svg
      className="banner-art"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <rect width={W} height={H} className="blender-hero-bg" />
      {dots.map((d) => (
        <rect key={`${d.x}-${d.y}`} x={d.x} y={d.y} width={0.3} height={0.3} className="blender-hero-dot" />
      ))}
      <Mannequin x={50} />
      <Mannequin x={64} />
      <Mannequin x={78} rigged />
      {GROUND.map((x) => (
        <rect key={x} x={x} y={32.5} width={1} height={0.4} className="blender-hero-ground" />
      ))}
    </svg>
  )
}

function Card({
  icon,
  caption,
  level,
  levelLabel,
  title,
  sub,
  testId,
}: {
  icon: IconName
  caption: string
  level?: Level
  levelLabel?: string
  title: string
  sub?: string
  testId: string
}) {
  return (
    <section className="card info-card" data-testid={testId} aria-label={caption}>
      <div className="info-card-head">
        <Icon name={icon} className="info-card-icon" />
        <span className="caption">{caption}</span>
        {level && levelLabel && <StatusPill level={level} label={levelLabel} />}
      </div>
      <div className="info-card-title">{title}</div>
      {sub && <div className="row-sub">{sub}</div>}
    </section>
  )
}

export function BlenderCards({ c, checks }: { c: ComponentView; checks: CheckResult[] }) {
  const [rigs, setRigs] = useState<RigSummary | null>(null)
  useEffect(() => {
    api.rigSummary().then(setRigs, (e) => {
      report('rigs:summary')(e)
      setRigs({ rigs: [] })
    })
  }, [])
  const version = checks.find((r) => r.id === 'version')
  const animations = rigs?.rigs.reduce((n, r) => n + r.animations, 0) ?? 0
  const last = rigs?.lastRender
  return (
    <div className="info-cards">
      <Card
        testId="card-blender-version"
        icon="box"
        caption="Phiên bản"
        {...(version
          ? {
              level: version.result === 'pass' ? 'ok' : 'error',
              levelLabel: version.result === 'pass' ? 'Đủ mới' : 'Quá cũ',
            }
          : {})}
        title={c.version ? `Blender ${c.version}` : c.installed ? 'Blender' : 'Chưa cài'}
        sub="Cần 4.2 trở lên"
      />
      <Card
        testId="card-blender-rigs"
        icon="link"
        caption="Rig"
        title={rigs ? `${rigs.rigs.length} rig · ${animations} chuyển động` : 'Đang đọc…'}
        sub={
          rigs?.rigs.length ? rigs.rigs.map((r) => r.name).join(', ') : 'Bảo Claude dựng rig cho một nhân vật'
        }
      />
      <Card
        testId="card-blender-render"
        icon="refresh"
        caption="Lần render gần nhất"
        {...(last
          ? {
              level: last.outlineGaps === 0 ? 'ok' : 'warn',
              levelLabel: last.outlineGaps === 0 ? 'Sạch' : 'Có lỗ viền',
            }
          : {})}
        title={last ? `${ago(last.at)} · ${last.outlineGaps} lỗ viền` : 'Chưa render'}
        sub={last ? `${last.name} · ${last.animations} chuyển động · ${last.frames} frame` : undefined}
      />
    </div>
  )
}
