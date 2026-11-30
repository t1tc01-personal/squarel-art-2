/**
 * Format marks of projects and arts, as Squarel's src/store/format.ts defines them (the launcher never
 * imports Squarel code, so the rule is repeated here and pinned by the same test cases). The supported
 * format comes from `<squarelDir>/format.json`; a Squarel older than that file supports format 1 only.
 */
import { join } from 'node:path'
import type { Deps } from './deps'

export type SquarelFormat = { format: number; features: Record<string, string> }

export const BASE_FORMAT: SquarelFormat = Object.freeze({ format: 1, features: Object.freeze({}) })

const MAX = 64 * 1024
const VERSION = /^\d+\.\d+\.\d+$/

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

export async function readSquarelFormat(d: Deps, squarelDir: string | undefined): Promise<SquarelFormat> {
  if (!squarelDir) return BASE_FORMAT
  try {
    const text = String(await d.fs.readFile(join(squarelDir, 'format.json'), 'utf8'))
    if (text.length > MAX) return BASE_FORMAT
    const raw: unknown = JSON.parse(text.replace(/^﻿/, ''))
    if (!isRecord(raw) || !Number.isInteger(raw.format) || (raw.format as number) < 1) return BASE_FORMAT
    if (!isRecord(raw.features)) return BASE_FORMAT
    const features: Record<string, string> = {}
    for (const [k, v] of Object.entries(raw.features))
      if (typeof v === 'string' && VERSION.test(v)) features[k] = v
    return { format: raw.format as number, features }
  } catch {
    return BASE_FORMAT
  }
}

/** Why this art or project must not be edited with this Squarel: `{ minVersion? }`, or undefined. */
export function formatLock(mark: unknown, sup: SquarelFormat): { minVersion?: string } | undefined {
  if (!isRecord(mark)) return undefined
  const newer = typeof mark.format === 'number' && Number.isInteger(mark.format) && mark.format > sup.format
  const unknown =
    Array.isArray(mark.features) &&
    mark.features.some((f) => typeof f !== 'string' || !Object.hasOwn(sup.features, f))
  if (!newer && !unknown) return undefined
  return typeof mark.minVersion === 'string' && VERSION.test(mark.minVersion)
    ? { minVersion: mark.minVersion }
    : {}
}

/** "Cần Squarel ≥ x" / "Cần bản Squarel mới hơn": the chip and menu note for a locked art. */
export function lockNote(lock: { minVersion?: string }): string {
  return lock.minVersion ? `Cần Squarel ≥ ${lock.minVersion}` : 'Cần bản Squarel mới hơn'
}
