/**
 * One art in a project's grid (Figma "Dự án · chi tiết · rig", 98:10701): thumb that plays the first
 * animation on hover, a RigBadge, a ⋯ button, and the right-click menu (Mở bằng Aseprite / Blender /
 * Hiện trong thư mục). Shift+F10 or the ContextMenu key opens the same menu.
 */
import { useCallback, useRef, useState } from 'react'
import { type ArtPreview, type ArtView, api } from '../api'
import { errorText, useData, useTasks } from '../app-context'
import { AnimThumb, reducedMotion } from '../components/AnimThumb'
import { ContextMenu, type MenuItem } from '../components/ContextMenu'
import { Icon } from '../components/Icon'
import { StatusPill } from '../components/StatusPill'
import { useNav } from '../nav'
import { ArtThumb, artMeta } from './project-ui'

/** Which drawing tools the launcher found (and the user added). */
export function useInstalled(): { aseprite: boolean; blender: boolean } {
  const { components } = useData()
  const found = (id: string) => components.some((c) => c.id === id && c.installed)
  return { aseprite: found('aseprite'), blender: found('blender') }
}

type Lock = { minVersion?: string }

/** "Cần Squarel ≥ x": chip and menu note of an art or project saved by a newer Squarel. */
export function lockNote(lock: Lock): string {
  return lock.minVersion ? `Cần Squarel ≥ ${lock.minVersion}` : 'Cần bản Squarel mới hơn'
}

/** Figma 109:14809 / 109:14941: warn pill + sentence, announced as a status. */
export function LockBanner({ lock, what }: { lock: Lock; what: 'art' | 'project' }) {
  const v = lock.minVersion ? ` (≥ ${lock.minVersion})` : ''
  return (
    <p className="lock-banner" role="status">
      <StatusPill level="warn" label={lockNote(lock)} />
      <span>
        {what === 'art'
          ? `Art này được lưu bởi Squarel mới hơn${v}. Cập nhật Squarel để sửa; vẫn xem và xuất được.`
          : `Dự án này được lưu bởi Squarel mới hơn${v}. Cập nhật Squarel để đổi cài đặt; art vẫn xem và xuất được.`}
      </span>
    </p>
  )
}

/** The menu of an art, or of one of its animations (`animation`). */
export function useArtMenu() {
  const installed = useInstalled()
  const { go } = useNav()
  const { notify } = useTasks()
  const open = useCallback(
    (input: { ref: string; app: 'aseprite' | 'blender' | 'folder'; animation?: string }) =>
      api.openWith(input).catch((e) =>
        notify({
          label:
            input.app === 'folder'
              ? 'Mở thư mục'
              : `Mở bằng ${input.app === 'blender' ? 'Blender' : 'Aseprite'}`,
          kind: 'error',
          text: errorText(e),
        }),
      ),
    [notify],
  )
  return useCallback(
    (o: {
      ref: string
      /** Art opened in Aseprite (the sprites art for an animation). */
      asepriteRef?: string
      hasRig: boolean
      animation?: string
      asepriteHint: string
      /** Saved by a newer Squarel: no editor opens it. */
      locked?: Lock
    }): MenuItem[] => {
      const lockedItem = o.locked
        ? { disabled: true, hint: lockNote(o.locked), title: 'Cập nhật Squarel để sửa art này' }
        : undefined
      return [
        {
          id: 'aseprite',
          label: 'Mở bằng Aseprite',
          icon: 'pencil',
          ...(lockedItem ?? {
            hint: installed.aseprite ? o.asepriteHint : 'Chưa cài',
            muted: !installed.aseprite,
          }),
          onSelect: () =>
            installed.aseprite
              ? void open({ ref: o.asepriteRef ?? o.ref, app: 'aseprite' })
              : go({ integration: 'aseprite', tab: 'overview' }),
        },
        {
          id: 'blender',
          label: 'Mở bằng Blender',
          icon: 'box',
          ...(lockedItem ??
            (!o.hasRig
              ? { disabled: true, hint: 'Chưa có rig', title: 'Bảo Claude dựng rig trước' }
              : !installed.blender
                ? { muted: true, hint: 'Chưa cài' }
                : { hint: o.animation ? `chọn sẵn ${o.animation}` : 'rig.blend' })),
          onSelect: () =>
            installed.blender
              ? void open({ ref: o.ref, app: 'blender', ...(o.animation ? { animation: o.animation } : {}) })
              : go({ integration: 'blender', tab: 'overview' }),
        },
        ...(o.animation
          ? []
          : [
              {
                id: 'folder',
                label: 'Hiện trong thư mục',
                icon: 'folder' as const,
                divider: true,
                onSelect: () => void open({ ref: o.ref, app: 'folder' }),
              },
            ]),
      ]
    },
    [installed, go, open],
  )
}

/** The art whose preview.png holds this art's frames: a parts art shows its sprites art. */
export function previewRefOf(project: string, a: ArtView): string | undefined {
  if (a.rig?.role === 'parts') return `${project}/${a.rig.partner}`
  return a.anim ? `${project}/${a.slug}` : undefined
}

export function RigBadge({ count }: { count: number }) {
  return (
    <span className="rig-badge">
      <Icon name="link" size={12} />
      Rig · {count} chuyển động
    </span>
  )
}

export function ArtCard({ project, art }: { project: string; art: ArtView }) {
  const ref = `${project}/${art.slug}`
  const { go } = useNav()
  const menuFor = useArtMenu()
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [preview, setPreview] = useState<ArtPreview | null>(null)
  const [hover, setHover] = useState(false)
  const card = useRef<HTMLLIElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  const previewRef = previewRefOf(project, art)

  const startHover = () => {
    setHover(true)
    if (!preview && previewRef && !reducedMotion())
      api.artPreview(previewRef).then(setPreview, () => setPreview(null))
  }
  const openAt = (x: number, y: number) => setMenu({ x, y })
  const openFrom = (el: Element | null) => {
    const r = el?.getBoundingClientRect()
    if (r) openAt(r.left, r.bottom + 4)
  }
  const close = useCallback((refocus: boolean) => {
    setMenu(null)
    if (refocus) (card.current?.querySelector<HTMLElement>('.ws-art-open') ?? card.current)?.focus()
  }, [])
  const tag = preview?.tags[0]

  return (
    <li
      ref={card}
      className="card ws-art"
      aria-label={art.name}
      data-testid="ws-art"
      onMouseEnter={startHover}
      onMouseLeave={() => setHover(false)}
      onContextMenu={(e) => {
        e.preventDefault()
        openAt(e.clientX, e.clientY)
      }}
      onKeyDown={(e) => {
        if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
          e.preventDefault()
          openFrom(e.target as Element)
        }
      }}
    >
      <button
        type="button"
        className="ws-art-open"
        aria-label={`Xem ${art.name}`}
        onClick={() => go({ art: ref })}
      >
        <span className="ws-art-thumb">
          {preview && hover ? (
            <span className="ws-thumb" style={{ width: 64, height: 64 }}>
              <AnimThumb preview={preview} from={tag?.from} to={tag?.to} playing size={64} />
            </span>
          ) : (
            <ArtThumb art={art} size={64} />
          )}
        </span>
        <span className="ws-art-name">{art.name}</span>
        {art.rig && <RigBadge count={art.rig.animations} />}
        <span className="row-sub">{artMeta(art)}</span>
        {art.locked && <StatusPill level="warn" label={lockNote(art.locked)} />}
      </button>
      <button
        ref={more}
        type="button"
        className="ws-art-more"
        aria-label={`Mở menu của ${art.name}`}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        onClick={() => openFrom(more.current)}
      >
        <Icon name="list" size={16} />
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={`Menu của ${art.name}`}
          onClose={close}
          items={menuFor({
            ref,
            hasRig: !!art.rig,
            asepriteHint: art.rig?.role === 'parts' ? 'bộ phận' : 'sprite',
            ...(art.locked ? { locked: art.locked } : {}),
          })}
        />
      )}
    </li>
  )
}
