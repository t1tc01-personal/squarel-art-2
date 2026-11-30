import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FEATURES, FORMAT, formatBlock, NewerFormatError } from '../src/store/format.ts'

const NEEDS = (what: string, v: string) =>
  `${what} was saved by a newer Squarel (needs ≥ ${v}). Update Squarel to edit it; viewing and exporting still work.`
const NO_VERSION = (what: string) =>
  `${what} was saved by a newer Squarel. Update Squarel to edit it; viewing and exporting still work.`

describe('formatBlock', () => {
  it('lets anything this version understands (or cannot read as a mark) through', () => {
    for (const m of [{}, { format: 1 }, { format: '2' }, { format: 1.5 }, { features: 'x' }, null, 'str', 7])
      expect(formatBlock(m, 'Art "knight"')).toBeUndefined()
  })

  it('blocks a newer format and names the version when the file gives one', () => {
    expect(formatBlock({ format: 2, minVersion: '0.9.0' }, 'Art "knight"')).toBe(
      NEEDS('Art "knight"', '0.9.0'),
    )
    expect(formatBlock({ format: 2 }, 'Art "knight"')).toBe(NO_VERSION('Art "knight"'))
    expect(formatBlock({ format: 2, minVersion: '../x' }, 'Art "knight"')).toBe(NO_VERSION('Art "knight"'))
  })

  it('blocks an unknown feature, passes a supported one', () => {
    expect(formatBlock({ features: ['zz'] }, 'Project "p"')).toBe(NO_VERSION('Project "p"'))
    expect(formatBlock({ features: ['a'] }, 'X', { format: 1, features: { a: '0.5.0' } })).toBeUndefined()
    expect(formatBlock({ features: ['a', 'b'] }, 'X', { format: 1, features: { a: '0.5.0' } })).toBe(
      NO_VERSION('X'),
    )
  })

  it('NewerFormatError carries the NEWER_FORMAT code', () => {
    const e = new NewerFormatError('m')
    expect(e).toBeInstanceOf(Error)
    expect(e.code).toBe('NEWER_FORMAT')
    expect(e.message).toBe('m')
  })
})

describe('format.json', () => {
  it('FORMAT is a positive integer and every feature names the first version that supports it', () => {
    expect(Number.isInteger(FORMAT) && FORMAT >= 1).toBe(true)
    const pkg = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')).version
    const num = (v: string) => v.split('.').map(Number)
    const notAbove = (a: string, b: string) => {
      const [x, y] = [num(a), num(b)]
      for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]
      return true
    }
    for (const [name, since] of Object.entries(FEATURES)) {
      expect(since, name).toMatch(/^\d+\.\d+\.\d+$/)
      expect(notAbove(since, pkg), `${name} since ${since} > ${pkg}`).toBe(true)
    }
  })
})
