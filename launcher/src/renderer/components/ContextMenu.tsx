/**
 * Right-click menu (Figma ContextMenu): the launch ▾ menu's look and keyboard model, opened at a
 * point. Arrow keys rove, Home/End jump, Escape or Tab closes, a click outside closes. Focus goes back
 * to the element that opened it.
 */
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon, type IconName } from './Icon'

export interface MenuItem {
  id: string
  label: string
  icon: IconName
  /** Right-aligned note, e.g. "rig.blend" or "Chưa cài". */
  hint?: string
  /** Greyed and not selectable (the reason goes in `hint` and `title`). */
  disabled?: boolean
  /** Greyed but still selectable (e.g. "Chưa cài" → opens that tool's page). */
  muted?: boolean
  title?: string
  /** A line above this item. */
  divider?: boolean
  onSelect(): void
}

export function ContextMenu({
  x,
  y,
  items,
  label,
  onClose,
}: {
  x: number
  y: number
  items: readonly MenuItem[]
  label: string
  /** `refocus`: the menu was closed from the keyboard or by choosing an item. */
  onClose(refocus: boolean): void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)),
    })
  }, [x, y])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose(true)
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    ref.current?.querySelector<HTMLButtonElement>('.launch-item:not(:disabled)')?.focus()
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      onClose(false)
      return
    }
    const list = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.launch-item:not(:disabled)')]
    if (!list.length) return
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    let next: number | undefined
    if (e.key === 'ArrowDown') next = at < 0 ? 0 : (at + 1) % list.length
    else if (e.key === 'ArrowUp') next = at < 0 ? list.length - 1 : (at - 1 + list.length) % list.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = list.length - 1
    if (next === undefined) return
    e.preventDefault()
    list[next]?.focus()
  }

  return (
    <div
      ref={ref}
      className="launch-menu ctx-menu"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      style={{ left: pos.left, top: pos.top }}
      onKeyDown={onMenuKey}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it) => (
        <div key={it.id} className="ctx-row">
          {it.divider && <hr className="ctx-divider" />}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={`launch-item${it.muted ? ' is-muted' : ''}`}
            disabled={it.disabled}
            aria-disabled={it.disabled || it.muted ? true : undefined}
            title={it.title}
            onClick={() => {
              onClose(true)
              it.onSelect()
            }}
          >
            <Icon name={it.icon} size={16} />
            <span className="launch-item-label">{it.label}</span>
            {it.hint && <span className="launch-item-hint">{it.hint}</span>}
          </button>
        </div>
      ))}
    </div>
  )
}
