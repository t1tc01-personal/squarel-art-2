import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { decodePng, encodePng } from '../../src/core/png.ts'
import type {
  RigJob,
  RigJobAction,
  RigJobFrame,
  RigJobPart,
  RigJobResult,
  RigRunner,
} from '../../src/shared/rig.ts'

interface State {
  canvas: number
  scale: number
  /** Like Blender's packed images, the PNG bytes travel with the state (base64). */
  parts: (RigJobPart & { data: string })[]
  sockets: NonNullable<RigJob['sockets']>
  actions: Map<string, RigJobAction>
}

const hash = (a: RigJobAction) => createHash('sha1').update(JSON.stringify(a.keys)).digest('hex')

/**
 * CPU stand-in for Blender: renders the rest pose (rotations ignored) at `scale`, shifted by the root bob.
 * Its "blend" is a JSON file holding the parts, sockets and actions, so a renamed blend keeps working.
 */
export function createFakeRigRunner(
  o: { failWith?: string; actionsOverride?: (a: RigJobResult['actions']) => RigJobResult['actions'] } = {},
): RigRunner & { jobs: RigJob[]; blends: string[]; opened: { blend: string; animation?: string }[] } {
  const jobs: RigJob[] = []
  const blends: string[] = []
  const opened: { blend: string; animation?: string }[] = []
  return {
    jobs,
    blends,
    opened,
    /** Records the request; the "Blender window" is this test process, so its pid is alive. */
    async openGui(blend, { animation }) {
      opened.push({ blend, animation })
      return { pid: process.pid, image: basename(process.execPath).toLowerCase() }
    },
    async run(job, { blend }) {
      jobs.push(structuredClone(job))
      if (blend) blends.push(blend)
      if (o.failWith) throw new Error(o.failWith)
      const prev = blend && existsSync(blend) ? readState(blend) : undefined
      const state: State = {
        canvas: job.canvas,
        scale: job.scale,
        parts:
          job.parts?.map((p) => ({ ...p, data: readFileSync(p.png).toString('base64') })) ??
          prev?.parts ??
          [],
        sockets: job.sockets ?? prev?.sockets ?? [],
        actions: new Map(prev?.actions),
      }
      for (const a of job.setActions ?? []) state.actions.set(a.name, structuredClone(a))
      for (const n of job.removeActions ?? []) state.actions.delete(n)

      let renders: Record<string, RigJobFrame[]> | undefined
      if (job.render) {
        renders = {}
        const names = job.render.actions ?? [...state.actions.keys()]
        for (const name of names) {
          const a = state.actions.get(name)
          if (!a) throw new Error(`unknown action "${name}"`)
          renders[name] = renderAction(state, a, job.render.outDir)
        }
      }
      if (job.blendOut) {
        mkdirSync(dirname(job.blendOut), { recursive: true })
        writeFileSync(job.blendOut, JSON.stringify({ ...state, actions: [...state.actions.values()] }))
      }
      let actions = [...state.actions.values()].map((a) => ({
        name: a.name,
        fps: a.fps,
        length: a.length,
        loop: a.loop,
        keyHash: hash(a),
      }))
      if (o.actionsOverride) actions = o.actionsOverride(actions)
      return {
        schema: 1,
        blender: 'fake',
        engine: 'CPU',
        seconds: 0,
        joints: Object.fromEntries(state.parts.map((p) => [p.id, p.joint])),
        actions,
        renders,
      }
    },
  }
}

function readState(blend: string): State | undefined {
  const text = readFileSync(blend, 'utf8')
  if (!text) return undefined
  const raw = JSON.parse(text) as Omit<State, 'actions'> & { actions: RigJobAction[] }
  return { ...raw, actions: new Map(raw.actions.map((a) => [a.name, a])) }
}

function bobAt(a: RigJobAction, f: number): number {
  let bob = 0
  for (const k of [...a.keys].sort((x, y) => x.f - y.f)) if (k.f <= f && k.bob !== undefined) bob = k.bob
  return bob
}

function renderAction(s: State, a: RigJobAction, outDir: string): RigJobFrame[] {
  const W = s.canvas * s.scale
  const images = new Map(s.parts.map((p) => [p.id, decodePng(Buffer.from(p.data, 'base64'))]))
  const sorted = [...s.parts].sort((x, y) => x.order - y.order)
  mkdirSync(join(outDir, a.name), { recursive: true })
  const frames: RigJobFrame[] = []
  for (let f = 0; f < a.length; f++) {
    const dy = -bobAt(a, f)
    const color = new Uint8ClampedArray(W * W * 4)
    const id = new Uint8ClampedArray(W * W * 4)
    for (const p of sorted) {
      const img = images.get(p.id)!
      for (let y = 0; y < p.h; y++)
        for (let x = 0; x < p.w; x++) {
          const si = (y * img.width + x) * 4
          if (img.data[si + 3] < 128) continue
          const cx = p.x + x
          const cy = p.y + y + dy
          if (cx < 0 || cy < 0 || cx >= s.canvas || cy >= s.canvas) continue
          for (let sy = 0; sy < s.scale; sy++)
            for (let sx = 0; sx < s.scale; sx++) {
              const o = ((cy * s.scale + sy) * W + cx * s.scale + sx) * 4
              color.set([img.data[si], img.data[si + 1], img.data[si + 2], 255], o)
              id.set([...p.idColor, 255], o)
            }
        }
    }
    const n = String(f).padStart(3, '0')
    const c = `${a.name}/${n}-c.png`
    const i = `${a.name}/${n}-i.png`
    writeFileSync(join(outDir, c), encodePng({ data: color, width: W, height: W }))
    writeFileSync(join(outDir, i), encodePng({ data: id, width: W, height: W }))
    frames.push({
      color: c,
      id: i,
      sockets: Object.fromEntries(
        s.sockets.map((k) => [k.name, [k.at[0], k.at[1] + dy] as [number, number]]),
      ),
    })
  }
  return frames
}
