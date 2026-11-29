import { describe, expect, it } from 'vitest'
import { addFrame, createDoc } from '../src/core/doc.ts'
import { findPreset } from '../src/core/export.ts'
import type { PixelDoc } from '../src/shared/types.ts'

const dec = new TextDecoder()

async function sheetJson(doc: PixelDoc, scale: number) {
  const files = await findPreset('game-spritesheet').run(doc, { scale }, 'hero', {
    appVersion: '0.0.0',
  } as never)
  return JSON.parse(dec.decode(files.find((f) => f.name.endsWith('.json'))!.bytes))
}

function twoFrames(): PixelDoc {
  const d = createDoc({ width: 8, height: 8, purpose: 'game' })
  addFrame(d)
  return d
}

describe('sprite sheet JSON with a rig', () => {
  it('is unchanged without meta.rig', async () => {
    const d = twoFrames()
    const json = await sheetJson(d, 2)
    expect(json.meta.pivot).toBeUndefined()
    expect(Object.keys(json.frames[0]).sort()).toEqual(
      ['duration', 'filename', 'frame', 'rotated', 'sourceSize', 'spriteSourceSize', 'trimmed'].sort(),
    )
    expect(Object.keys(json.meta).sort()).toEqual(
      ['app', 'format', 'frameTags', 'image', 'scale', 'size', 'version'].sort(),
    )
  })

  it('scales pivot, sockets and root motion', async () => {
    const d = twoFrames()
    const [f0, f1] = d.frames.map((f) => f.id)
    d.meta.rig = {
      parts: 'knight',
      pivot: [36, 51],
      sockets: { [f0]: { grip: [37, 40], tip: [30.5, 12] } },
      rootMotion: { [f0]: [3, 0], [f1]: [2.5, 0] },
    }
    const json = await sheetJson(d, 2)
    expect(json.meta.pivot).toEqual({ x: 72, y: 102 })
    expect(json.frames[0].sockets).toEqual({ grip: { x: 74, y: 80 }, tip: { x: 61, y: 24 } })
    expect(json.frames[0].rootMotion).toEqual({ dx: 6, dy: 0 })
    expect(json.frames[1]).not.toHaveProperty('sockets')
    expect(json.frames[1].rootMotion).toEqual({ dx: 5, dy: 0 })
  })

  it('writes scaled positions without float noise', async () => {
    const d = twoFrames()
    d.meta.rig = { parts: 'knight', pivot: [36, 51], sockets: { [d.frames[0].id]: { grip: [43.6, 35.6] } } }
    const json = await sheetJson(d, 3)
    expect(json.frames[0].sockets.grip).toEqual({ x: 130.8, y: 106.8 })
  })
})
