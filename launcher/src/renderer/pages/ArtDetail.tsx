/**
 * Art · chi tiết (Figma 99:10927): the art's animations playing from its preview strip, where each one
 * came from (AI prompt, edited in Blender, hand-made), the last render, and the open buttons/menus.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { type ArtDetail, type ArtPreview, api } from '../api'
import { errorText, useTasks } from '../app-context'
import { AnimThumb, reducedMotion } from '../components/AnimThumb'
import { Button } from '../components/Button'
import { ContextMenu, type MenuItem } from '../components/ContextMenu'
import { Icon } from '../components/Icon'
import { ago } from '../format'
import { useNav } from '../nav'
import { LockBanner, lockNote, RigBadge, useArtMenu, useInstalled } from './ArtCard'
import './art.css'

type Anim = ArtDetail['animations'][number]
const SPEEDS = [0.5, 1, 2] as const
const PLAYER = 256

function SourceChip({ a }: { a: Anim }) {
  if (a.source === 'edited')
    return (
      <span className="anim-chip is-edited">
        <Icon name="box" size={12} />
        Sửa trong Blender
      </span>
    )
  if (a.source === 'ai') {
    const p = a.prompt ?? ''
    return (
      <span className="anim-chip is-ai" title={p}>
        <Icon name="sparkle" size={12} />
        AI · {p.length > 24 ? `${p.slice(0, 24)}…` : p}
      </span>
    )
  }
  return (
    <span className="anim-chip">
      <Icon name="pencil" size={12} />
      Tự làm
    </span>
  )
}

export function ArtDetailPage({ artRef }: { artRef: string }) {
  const { go } = useNav()
  const { notify } = useTasks()
  const menuFor = useArtMenu()
  const installed = useInstalled()
  const [detail, setDetail] = useState<ArtDetail | null>(null)
  const [preview, setPreview] = useState<ArtPreview | null>(null)
  const [error, setError] = useState<string>()
  const [sel, setSel] = useState(0)
  const [playing, setPlaying] = useState(() => !reducedMotion())
  const [speed, setSpeed] = useState<number>(1)
  const [frame, setFrame] = useState(0)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[]; label: string } | null>(null)
  const opener = useRef<HTMLElement | null>(null)

  const load = useCallback(() => {
    api.artDetail(artRef).then(
      (d) => {
        setDetail(d)
        const from = d.spritesRef ?? (d.art.anim ? artRef : undefined)
        if (from) api.artPreview(from).then(setPreview, () => setPreview(null))
      },
      (e) => setError(errorText(e)),
    )
  }, [artRef])
  useEffect(load, [load])
  // A Blender save re-rendered this rig: show the new frames.
  useEffect(
    () =>
      api.onRigEvent((e) => {
        if (e.type !== 'rendered' || !e.ok) return
        if (e.ref === artRef || e.ref === detail?.partsRef) load()
      }),
    [artRef, detail?.partsRef, load],
  )

  const closeMenu = useCallback((refocus: boolean) => {
    setMenu(null)
    if (refocus) opener.current?.focus()
  }, [])

  if (error) return <p className="empty">{error}</p>
  if (!detail) return <p className="empty">Đang tải…</p>

  const { art } = detail
  const project = artRef.split('/')[0]
  const anims = detail.animations
  const current = anims[Math.min(sel, anims.length - 1)]
  const hasRig = !!detail.partsRef
  const blenderRef = detail.partsRef ?? artRef
  const asepriteRef = detail.spritesRef ?? artRef
  const open = (app: 'aseprite' | 'blender' | 'folder', ref: string, animation?: string) =>
    api.openWith({ ref, app, ...(animation ? { animation } : {}) }).catch((e) =>
      notify({
        label: app === 'blender' ? 'Mở bằng Blender' : 'Mở bằng Aseprite',
        kind: 'error',
        text: errorText(e),
      }),
    )
  const rowMenu = (a: Anim): MenuItem[] => [
    ...menuFor({
      ref: blenderRef,
      asepriteRef,
      hasRig,
      animation: a.name,
      asepriteHint: 'sprite',
      ...(art.locked ? { locked: art.locked } : {}),
    }),
    {
      id: 'copy',
      label: 'Sao chép tên',
      icon: 'list',
      hint: a.name,
      divider: true,
      onSelect: () => void api.writeClipboard({ text: a.name }),
    },
  ]
  const showMenu = (el: HTMLElement, x: number, y: number, a: Anim) => {
    opener.current = el
    setMenu({ x, y, items: rowMenu(a), label: `Menu của ${a.name}` })
  }
  const total = current ? current.to - current.from + 1 : (preview?.frames.length ?? 0)
  const scale = preview ? Math.max(1, Math.floor(PLAYER / Math.max(preview.frameW, preview.frameH))) : 1

  return (
    <div className="page page-art">
      <div className="page-head art-head">
        <div className="art-title-block">
          <button type="button" className="link-back" onClick={() => go({ project, tab: 'overview' })}>
            ← {art.projectName}
          </button>
          <div className="art-title-row">
            <h1 className="page-title">{art.name}</h1>
            {art.width && art.height && (
              <span className="chip">
                {art.width}×{art.height}
                {detail.template ? ` · ${detail.template}` : ''}
              </span>
            )}
            {hasRig && <RigBadge count={anims.length} />}
          </div>
          <span className="mono-small row-sub">{art.folder}</span>
        </div>
        <div className="art-actions">
          <Button
            icon="pencil"
            disabled={!!art.locked}
            onClick={() =>
              installed.aseprite
                ? void open('aseprite', asepriteRef)
                : go({ integration: 'aseprite', tab: 'overview' })
            }
          >
            Mở bằng Aseprite
          </Button>
          <Button
            type="primary"
            icon="box"
            disabled={!hasRig || !!art.locked}
            title={art.locked ? lockNote(art.locked) : hasRig ? undefined : 'Bảo Claude dựng rig trước'}
            onClick={() =>
              installed.blender
                ? void open('blender', blenderRef, current?.name)
                : go({ integration: 'blender', tab: 'overview' })
            }
          >
            Mở bằng Blender
          </Button>
          <Button icon="folder" type="ghost" onClick={() => void open('folder', artRef)}>
            Thư mục
          </Button>
        </div>
      </div>
      {art.locked && <LockBanner lock={art.locked} what="art" />}
      {detail.openInBlender && (
        <p className="art-open-note">
          <span className="banner-pill is-ok">Đang mở trong Blender · tự render khi lưu</span>
          <span className="row-sub">Claude chỉ đọc rig.blend cho tới khi bạn đóng Blender.</span>
        </p>
      )}
      <div className="art-grid">
        <div className="art-left">
          <section className="card anim-player" data-testid="anim-player" aria-label="Xem chuyển động">
            <div className="anim-player-label">
              <strong>{current?.name ?? art.name}</strong>
              {preview && (
                <span className="row-sub">
                  {preview.frameW}×{preview.frameH} · {scale}×
                </span>
              )}
            </div>
            <div className="anim-stage">
              {preview ? (
                <AnimThumb
                  preview={preview}
                  from={current?.from}
                  to={current?.to}
                  playing={playing}
                  speed={speed}
                  size={PLAYER}
                  frame={frame}
                  onFrame={setFrame}
                />
              ) : (
                <p className="row-sub">Chưa có chuyển động để xem.</p>
              )}
            </div>
            {preview && total > 0 && (
              <>
                <div className="anim-progress" aria-hidden="true">
                  {Array.from({ length: Math.min(total, 240) }, (_, i) => i).map((i) => (
                    <span key={i} className={i <= frame ? 'is-on' : ''} />
                  ))}
                </div>
                <div className="anim-controls">
                  <button
                    type="button"
                    className="anim-play"
                    aria-label={playing ? 'Dừng' : 'Chạy'}
                    onClick={() => setPlaying((p) => !p)}
                  >
                    <Icon name={playing ? 'collapse' : 'play'} size={16} />
                  </button>
                  <span className="mono-small">
                    Frame {frame + 1} / {total}
                  </span>
                  <fieldset className="anim-speeds" aria-label="Tốc độ">
                    {SPEEDS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={speed === s}
                        className={speed === s ? 'is-on' : ''}
                        onClick={() => setSpeed(s)}
                      >
                        {s}×
                      </button>
                    ))}
                  </fieldset>
                </div>
              </>
            )}
          </section>
          {detail.lastRender && (
            <section
              className="card art-render"
              data-testid="card-last-render"
              aria-label="Lần render gần nhất"
            >
              <h2 className="ws-section-title">Lần render gần nhất</h2>
              <dl className="art-render-rows">
                <dt>Lúc</dt>
                <dd>
                  {ago(detail.lastRender.at)} · {detail.lastRender.versionId}
                </dd>
                <dt>Frame</dt>
                <dd>
                  {detail.lastRender.frames} frame · {detail.lastRender.outlineGaps} lỗ viền
                </dd>
                <dt>Cảnh báo</dt>
                <dd>
                  {detail.lastRender.warnings.length ? detail.lastRender.warnings.join('; ') : 'Không có'}
                </dd>
              </dl>
            </section>
          )}
        </div>
        <section className="card art-anims" aria-label="Chuyển động">
          <div className="ws-section-head">
            <h2 className="ws-section-title">Chuyển động · {anims.length}</h2>
            <span className="row-sub">bấm để xem · chuột phải để mở</span>
          </div>
          {anims.length === 0 ? (
            <p className="row-sub">
              {hasRig ? 'Chưa có chuyển động: bảo Claude làm một cái.' : 'Art này chưa có rig.'}
            </p>
          ) : (
            <ul className="anim-rows">
              {anims.map((a, i) => (
                <li
                  key={a.name}
                  aria-label={a.name}
                  className={`anim-row${i === sel ? ' is-on' : ''}`}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    showMenu(e.currentTarget, e.clientX, e.clientY, a)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
                      e.preventDefault()
                      const r = (e.target as HTMLElement).getBoundingClientRect()
                      showMenu(e.target as HTMLElement, r.left, r.bottom + 4, a)
                    }
                  }}
                >
                  <button
                    type="button"
                    className="anim-row-open"
                    aria-label={`Xem ${a.name}`}
                    onClick={() => {
                      setSel(i)
                      setFrame(0)
                    }}
                  >
                    <span className="anim-row-thumb">
                      {preview && (
                        <AnimThumb preview={preview} from={a.from} to={a.to} playing={false} size={32} />
                      )}
                    </span>
                    <span className="anim-row-text">
                      <span className="row-title">{a.name}</span>
                      <span className="row-sub">
                        {a.frames} frame · {a.fps} fps · {a.loop ? 'lặp' : 'một lần'}
                      </span>
                    </span>
                    <SourceChip a={a} />
                  </button>
                  <button
                    type="button"
                    className="ws-art-more anim-row-more"
                    aria-label={`Mở menu của ${a.name}`}
                    aria-haspopup="menu"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect()
                      showMenu(e.currentTarget, r.left, r.bottom + 4, a)
                    }}
                  >
                    <Icon name="list" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} items={menu.items} label={menu.label} onClose={closeMenu} />
      )}
    </div>
  )
}
