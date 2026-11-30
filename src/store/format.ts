/**
 * Format marks of a project (`.squarel/project.json`) or an art (`squarel_art/<art>/project.json`):
 * `format` (missing = 1), `features` (missing = []) and `minVersion` (only for the message).
 * A Squarel that meets a format above its own, or a feature it does not know, keeps reading and
 * exporting but refuses to write. `format.json` at the Squarel root is the one source of truth; the
 * Launcher reads the same file. When to raise them: CONTRIBUTING.md, "Định dạng dự án".
 */
import { readFileSync } from 'node:fs'

export interface SupportedFormat {
  format: number
  /** Feature name → first Squarel version that supports it. */
  features: Record<string, string>
}

const file = JSON.parse(
  readFileSync(new URL('../../format.json', import.meta.url), 'utf8'),
) as SupportedFormat

export const FORMAT: number = file.format
export const FEATURES: Readonly<Record<string, string>> = Object.freeze({ ...file.features })

const VERSION = /^\d+\.\d+\.\d+$/

/** Thrown by a write to an art or project saved by a newer Squarel. */
export class NewerFormatError extends Error {
  readonly code = 'NEWER_FORMAT'
}

/** Why `what` must not be written by this Squarel, or undefined when it may. Never throws. */
export function formatBlock(
  mark: unknown,
  what: string,
  supported: SupportedFormat = { format: FORMAT, features: FEATURES },
): string | undefined {
  if (!mark || typeof mark !== 'object' || Array.isArray(mark)) return undefined
  const m = mark as { format?: unknown; features?: unknown; minVersion?: unknown }
  const newer = typeof m.format === 'number' && Number.isInteger(m.format) && m.format > supported.format
  const unknown =
    Array.isArray(m.features) &&
    m.features.some((f) => typeof f !== 'string' || !Object.hasOwn(supported.features, f))
  if (!newer && !unknown) return undefined
  const needs =
    typeof m.minVersion === 'string' && VERSION.test(m.minVersion) ? ` (needs ≥ ${m.minVersion})` : ''
  return `${what} was saved by a newer Squarel${needs}. Update Squarel to edit it; viewing and exporting still work.`
}
