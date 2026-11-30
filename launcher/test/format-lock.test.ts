import { describe, expect, it } from 'vitest'
import { createDeps } from '../src/main/deps'
import { formatLock, readSquarelFormat } from '../src/main/format-lock'

const SQ = 'D:\\sq'
const DEFAULT = { format: 1, features: {} }

describe('formatLock (same rule as Squarel src/store/format.ts)', () => {
  it('never locks what it cannot read as a mark', () => {
    for (const m of [
      {},
      { format: 1 },
      { format: '2' },
      { format: 1.5 },
      { features: 'x' },
      null,
      'str',
      7,
      [],
    ])
      expect(formatLock(m, DEFAULT)).toBeUndefined()
  })

  it('locks a newer format or an unknown feature; keeps only a well-formed minVersion', () => {
    expect(formatLock({ format: 2, minVersion: '0.9.0' }, DEFAULT)).toEqual({ minVersion: '0.9.0' })
    expect(formatLock({ format: 2 }, DEFAULT)).toEqual({})
    expect(formatLock({ format: 2, minVersion: '../x' }, DEFAULT)).toEqual({})
    expect(formatLock({ features: ['zz'] }, DEFAULT)).toEqual({})
    expect(formatLock({ features: ['a'] }, { format: 1, features: { a: '0.5.0' } })).toBeUndefined()
    expect(formatLock({ format: 2 }, { format: 2, features: {} })).toBeUndefined()
  })
})

describe('readSquarelFormat', () => {
  const read = (files: Record<string, string>, dir: string | undefined = SQ) =>
    readSquarelFormat(createDeps('fake', { files }), dir)

  it('reads <squarelDir>/format.json', async () => {
    expect(await read({ [`${SQ}\\format.json`]: '{"format":3,"features":{"a":"0.6.0"}}' })).toEqual({
      format: 3,
      features: { a: '0.6.0' },
    })
  })

  it('an older Squarel (no file), a broken or huge file, or no Squarel folder → format 1, no features', async () => {
    expect(await read({})).toEqual(DEFAULT)
    expect(await read({ [`${SQ}\\format.json`]: '{nope' })).toEqual(DEFAULT)
    expect(await read({ [`${SQ}\\format.json`]: `{"format":3,"x":"${'y'.repeat(70 * 1024)}"}` })).toEqual(
      DEFAULT,
    )
    expect(await read({ [`${SQ}\\format.json`]: '{"format":"3","features":[1]}' })).toEqual(DEFAULT)
    expect(await read({}, undefined)).toEqual(DEFAULT)
  })
})
