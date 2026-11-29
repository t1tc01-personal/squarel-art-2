# rig_motion_write Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the AI client author a brand-new rig motion from a user's prompt through one MCP tool, `rig_motion_write`. The tool checks the motion, saves it to the art's `rig/motions/`, and returns a pose sheet the AI can look at and fix.

**Architecture:**
- One pure core module, `src/core/rig/motion-draft.ts`:
  - per-frame pose interpolation;
  - 2D forward kinematics over a `PreparedRig`;
  - checks;
  - a pose-sheet raster that draws the character's own part pixels.
- One tool, added to the rig tool list in `src/tools/rig.ts`. Its description carries the authoring guide, so no skill file is needed.
- Joint limits live as data in the template JSON.

**Tech Stack:** TypeScript (Node ≥ 22, ESM, `.ts` imports), zod, vitest, biome. Rasters use the existing `src/core/preview.ts` (`Raster`, `drawText`, `contactSheet`) and `src/core/png.ts` (`encodePng`).

**Spec:** `docs/superpowers/specs/2026-11-30-rig-motion-launcher-design.md`, section "Bước 1". This plan covers PR 1 only.

## Global Constraints

**Branch**
- Work on `feat/rig-motion-from-prompt`, cut from `feat/blender-rig-m1` after the owner allows the pending work there to be committed.

**Angle convention** (from `integrations/blender/squarel_rig/actions.py` and `build.py`)
- Angles are degrees in the picture plane, clockwise positive, on a y-down canvas.
- Rest pose is the art as drawn: the character faces right, limbs hang down.
- Negative angles on upper arms and upper legs swing them forward.
- Every part is parented to the `root` bone.
- `bob` moves the root **up** by `bob` px, so canvas `y -= bob`.
- In Blender, rotations interpolate BEZIER and `bob` is CONSTANT (a step).

**Error rules** (the motion is not saved)
- an angle more than 10° outside its limit;
- a part turning more than 180° between two consecutive keys;
- `|bob|` more than 25% of the figure's height.

**Warning rules** (saved, listed in the result)
- a foot more than 1 px below the ground;
- both feet off the ground for more than 4 frames, unless the motion's `id`, `name` or `description` contains `jump` or `nhảy`;
- a grounded foot sliding more than 2 px, checked only when `rootMotion` is set;
- for a loop, the last key at `length − 1` differing from key 0 by more than 45° on any part.

**Joint limits** (start values, degrees, relative to the parent)

| Part | Min | Max |
|---|---|---|
| `leg_f_lower`, `leg_b_lower` (knee) | -5 | 150 |
| `arm_f_lower`, `arm_b_lower` (elbow) | -150 | 5 |
| `head` | -45 | 45 |
| `torso` | -90 | 90 |
| `leg_f_upper`, `leg_b_upper` | -120 | 90 |
| `arm_f_upper`, `arm_b_upper` | -230 | 130 |
| `weapon` | none | none |

**Saved file**
- Path: `rig/motions/<id>.json` of the art.
- Pretty JSON with a trailing newline.
- Adds `generated: { by: 'ai', prompt, at }`, where `at` is an ISO timestamp.
- A file without `generated` is never replaced unless `overwrite: true`.

**Repo rules:** commit only when the owner has allowed it, and end commit messages with the repo's co-author line.

## Review Focus

1. **A motion id equal to a library id** (e.g. `walk`) would silently shadow the library motion for this art. Expect `CONFLICT` "choose another id" (Task 3).
2. **An art with no `weapon` layer** gets a motion that keys `weapon`. Expect it saved; known-but-absent parts are fine (Task 3).
3. **A key with `f ≥ length`, or a first key not at frame 0 / not listing every part.** Expect `INVALID` naming the problem, and no file written (Task 3).
4. **Revising a motion already used by an animation.** Expect the result text to say how to re-apply it: `rig_animate set [{ name }]` (Task 3).
5. **The art has no rig yet.** Expect checks against the 64 px mannequin and a saved motion; the result says to run `rig_create` before `rig_animate` (Task 3).

---

### Task 1: Template limits and `generated` field

**Files:**
- Modify: `src/shared/rig.ts`: `TemplateSchema`, `MotionSchema`
- Modify: `assets/rig/templates/humanoid-side/template.json`
- Test: `test/rig-shared.test.ts`

**Interfaces:**
- Produces:
  - `RigTemplate.limits?: Record<string, [number, number]>`
  - `Motion.generated?: { by: 'ai'; prompt: string; at: string }`

- [ ] **Step 1: Write the failing tests** in `test/rig-shared.test.ts`:

```ts
it('loads joint limits from the humanoid template', () => {
  const t = loadTemplate('humanoid-side')
  expect(t.limits?.leg_f_lower).toEqual([-5, 150])
  expect(t.limits?.arm_f_upper).toEqual([-230, 130])
  expect(t.limits?.weapon).toBeUndefined()
})
it('keeps the generated stamp on a motion', () => {
  const m = MotionSchema.parse({ ...minimalMotion, generated: { by: 'ai', prompt: 'vẫy tay', at: '2026-11-30T00:00:00.000Z' } })
  expect(m.generated?.prompt).toBe('vẫy tay')
})
it('rejects a limit whose min is above its max', () => {
  expect(TemplateSchema.safeParse({ ...humanoidJson, limits: { head: [10, -10] } }).success).toBe(false)
})
```

`minimalMotion` is a one-key motion over all 11 humanoid parts. `humanoidJson` is the parsed template file. Define both at the top of the file if they are not there yet.

- [ ] **Step 2: Run** `pnpm vitest run test/rig-shared.test.ts`. Expected: FAIL (`limits` undefined).
- [ ] **Step 3: Implement.**
  - `TemplateSchema.limits`: `z.record(PartId, z.tuple([z.number(), z.number()]).refine(([a, b]) => a <= b)).optional()`.
  - `MotionSchema.generated`: `z.object({ by: z.literal('ai'), prompt: z.string().min(1).max(500), at: z.string() }).optional()`.
  - Add the limits table from Global Constraints to `template.json`, under key `limits`, one entry per part.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rig): joint limits on templates, generated stamp on motions`.

### Task 2: Core: frames, kinematics, checks, pose sheet

**Files:**
- Create: `src/core/rig/motion-draft.ts`
- Test: `test/rig-motion-draft.test.ts`

**Interfaces:**
- Consumes:
  - `Motion`, `RigTemplate` (Task 1)
  - `PreparedRig`, `prepareRig` (`src/core/rig/parts.ts`)
  - `buildMannequin` (`src/core/rig/mannequin.ts`)
  - `Raster`, `drawText`, `contactSheet` (`src/core/preview.ts`)
- Produces:
  - `type Pose = { rot: Record<string, number>; bob: number }`
  - `motionFrames(m: Motion, parts: string[]): Pose[]`. Length is `m.length`.
  - `posePart(rig: PreparedRig, pose: Pose): Record<string, { joint: [number, number]; corners: [number, number][] }>`. Corners are the part box's 4 corners in canvas coords.
  - `checkMotion(m: Motion, rig: PreparedRig): { errors: string[]; warnings: string[]; flagged: number[] }`. `flagged` holds frame indices.
  - `renderPoseSheet(m: Motion, rig: PreparedRig, flagged: number[]): Raster`
  - `mannequinRig(template: RigTemplate): PreparedRig`. This is `prepareRig(buildMannequin(template, 64), template)`.

**Algorithms the signatures don't fix**

`motionFrames`
- Each part takes its angle from the keys that list it, linearly interpolated by frame. After the last such key the angle holds.
- When `m.loop`, frames after the last key interpolate toward key 0 at frame `length`.
- `bob` is a step function: it holds the last key that sets it, starting at 0.
- Parts in `parts` but in no key get 0.

`posePart` (2D forward kinematics)
- A part's transform is its parent's transform composed with a rotation by its own angle about its rest joint `rig.joints[id]`. A part with `parent: null` hangs off root.
- Root applies `y -= bob` last.
- Rotation on the y-down canvas: `x' = x·cosθ − y·sinθ`, `y' = x·sinθ + y·cosθ`, with θ in radians about the joint.

`checkMotion`
- The ground is the largest `y` among all parts' rest corners.
- The height is ground minus the smallest rest `y`.
- A foot is the lowest corner of `leg_f_lower` or `leg_b_lower`.
- Error and warning messages use exactly these templates. The tests match on them.

| Kind | Message |
|---|---|
| error | `` `frame ${f}: ${part} at ${deg}° is outside ${min}..${max}` `` (key frames only, raw key values) |
| error | `` `frames ${a}→${b}: ${part} turns ${d}° between keys (more than 180°)` `` (consecutive keys listing the part; for a loop also last key → key 0) |
| error | `` `frame ${f}: bob ${b} is more than 25% of the height (${max} px)` `` |
| warning | `` `frame ${f}: ${foot} sinks ${n} px below the ground` `` (`n` rounded, `> 1`) |
| warning | `` `frames ${a}–${b}: both feet are off the ground` `` (run longer than 4 frames; skipped for jump motions) |
| warning | `` `frame ${f}: ${foot} slides ${n} px while on the ground` `` (only with `rootMotion`; a foot within 1 px of the ground on frames `f` and `f+1` should move `−rootMotion.dx/length` in x) |
| warning | `` `loop: frame ${last} → 0 jumps ${d}° on ${part}` `` |

`flagged` lists every frame named in an error or a warning.

`renderPoseSheet`
- One cell per frame, `rig.canvas` square.
- Parts are drawn back to front by template `order` (ascending). Each canvas pixel is inverse-mapped to the part's rest pixels, nearest neighbour, using `rig.palette`. Index 0 is transparent.
- A 1 px grey ground line (`#808080`) sits at ground + 1.
- The frame number is drawn with `drawText` in the top-left corner.
- Flagged cells get a 1 px pure red (`#ff0000`) border.
- Cells are joined with `contactSheet`, scaled so each cell is at most 160 px.

- [ ] **Step 1: Write the failing tests** in `test/rig-motion-draft.test.ts`. Use `const rig = mannequinRig(loadTemplate('humanoid-side'))`, `lib = (id) => findMotion('humanoid-side', id)!.motion`, and a helper `withKeys(keys, extra?)` that builds a valid motion of length 8 whose first key lists all 11 parts at 0.

```ts
it('interpolates angles per frame and steps bob (idle loop wraps to key 0)', () => {
  const idle = lib('idle') // keys at 0 and 3, length 6, loop
  const fr = motionFrames(idle, rig.parts.map((p) => p.id))
  expect(fr).toHaveLength(6)
  const t0 = idle.keys[0].rot.torso, t3 = idle.keys[1].rot.torso
  expect(fr[1].rot.torso).toBeCloseTo(t0 + (t3 - t0) / 3)
  expect(fr[4].rot.torso).toBeCloseTo(t3 + (t0 - t3) / 3)
  expect(fr[4].bob).toBe(-1)
})
it('rest pose puts every joint where the rig has it', () => {
  const p = posePart(rig, { rot: {}, bob: 0 })
  for (const id of Object.keys(rig.joints)) expect(p[id].joint).toEqual(rig.joints[id])
})
it('turns clockwise: +90° on an upper leg sends the knee behind the hip; bob lifts everything', () => {
  const p = posePart(rig, { rot: { leg_f_upper: 90 }, bob: 0 })
  expect(p.leg_f_lower.joint[0]).toBeLessThan(rig.joints.leg_f_upper[0])
  expect(Math.abs(p.leg_f_lower.joint[1] - rig.joints.leg_f_upper[1])).toBeLessThan(1)
  const up = posePart(rig, { rot: {}, bob: 2 })
  expect(up.head.joint[1]).toBe(rig.joints.head[1] - 2)
})
it.each(['idle', 'walk', 'run', 'jump', 'attack-slash', 'hurt'])('library motion %s has no errors', (id) => {
  expect(checkMotion(lib(id), rig).errors).toEqual([])
})
it('errors on a knee bent backwards, naming frame and part', () => {
  const r = checkMotion(withKeys([{ f: 2, rot: { leg_f_lower: -40 } }]), rig)
  expect(r.errors).toContain('frame 2: leg_f_lower at -40° is outside -5..150')
})
it('errors on a windmill turn between keys', () => {
  const r = checkMotion(withKeys([{ f: 1, rot: { arm_f_upper: -200 } }, { f: 2, rot: { arm_f_upper: 10 } }]), rig)
  expect(r.errors.some((e) => e.startsWith('frames 1→2: arm_f_upper turns 210°'))).toBe(true)
})
it('errors on a bob over a quarter of the height', () => {
  expect(checkMotion(withKeys([{ f: 1, rot: {}, bob: 30 }]), rig).errors[0]).toMatch(/^frame 1: bob 30 is more than 25%/)
})
it('warns when a foot sinks, when both feet float, and when a planted foot slides', () => {
  expect(checkMotion(withKeys([{ f: 1, rot: {}, bob: -4 }]), rig).warnings.some((w) => /sinks \d+ px/.test(w))).toBe(true)
  const float = withKeys([{ f: 1, rot: {}, bob: 6 }, { f: 7, rot: {}, bob: 0 }])
  expect(checkMotion(float, rig).warnings.some((w) => w.includes('both feet are off the ground'))).toBe(true)
  expect(checkMotion({ ...float, id: 'jump-high' }, rig).warnings.some((w) => w.includes('off the ground'))).toBe(false)
  const slide = { ...withKeys([]), rootMotion: { dx: 32 } } // 4 px per frame, over the 2 px threshold
  expect(checkMotion(slide, rig).warnings.some((w) => w.includes('slides'))).toBe(true)
})
it('warns about a loop that pops back to key 0', () => {
  const m = { ...withKeys([{ f: 7, rot: { torso: 60 } }]), loop: true }
  expect(checkMotion(m, rig).warnings).toContain('loop: frame 7 → 0 jumps 60° on torso')
})
it('draws one cell per frame and marks flagged frames in red', () => {
  const walk = lib('walk')
  const red = (r: Raster) => { for (let i = 0; i < r.data.length; i += 4) if (r.data[i] === 255 && r.data[i + 1] === 0 && r.data[i + 2] === 0) return true; return false }
  expect(red(renderPoseSheet(walk, rig, []))).toBe(false)
  expect(red(renderPoseSheet(walk, rig, [3]))).toBe(true)
})
```

- [ ] **Step 2: Run** `pnpm vitest run test/rig-motion-draft.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the five exports in `src/core/rig/motion-draft.ts`, following the algorithms above.
  - If a library motion trips a limit, **widen that limit in `template.json`** to cover it with a 5° margin. Note the change in the commit message. Never loosen the error rules.
  - Read the idle key values from the file; don't assume them.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then run `pnpm vitest run test/rig-motion.test.ts test/rig-mannequin.test.ts` to check nothing else broke.
- [ ] **Step 5: Commit** `feat(rig): pose kinematics, motion checks and pose sheet`.

### Task 3: Tool `rig_motion_write`

**Files:**
- Modify: `src/tools/rig.ts`: add a `defineTool` to the rig tool array, next to `rig_motions`.
- Modify: the MCP server instructions string. Find it by searching `Prefer free deterministic tools`. Add one sentence: `For a motion the library lacks, write one with rig_motion_write.`
- Test: `test/rig-tools.test.ts`: new `describe('rig_motion_write')`.

**Interfaces:**
- Consumes:
  - `checkMotion`, `renderPoseSheet`, `mannequinRig` (Task 2)
  - `prepareHead`, `requireSpec` / `readRigSpec`, `withRigLock`, `projectMotionDirs`, `findMotion`, `listMotions`, `resolveMotion`, `encodePng`
- Produces the tool `rig_motion_write`, with input:

  ```
  { art?: artArg, example?: string, prompt?: string,
    motion?: { id: /^[a-z][a-z0-9-]{0,31}$/, name, description, loop, fps, length, keys, rootMotion? },
    overwrite?: boolean }
  ```

  It returns text, `images: [{ png, alt: 'pose sheet' }]`, and `data: { file, warnings }`.

**Behavior**

- `example` and `motion` are mutually exclusive. Exactly one is required, and `motion` needs `prompt`. Otherwise: `INVALID`.

**With `example`**
- Return the pretty JSON of `findMotion(template, example, projectMotionDirs)`. Drafts are allowed; append `(library draft: not reviewed yet)`.
- `template` is the art's rig template, or `humanoid-side` when the art has no rig.
- Unknown id: `NOT_FOUND` listing the known ids.
- Writes nothing.

**With `motion`**, inside `withRigLock`:
1. Build `{ schema: 1, template, ...motion, generated: { by: 'ai', prompt, at: new Date().toISOString() } }`.
   - Fail `MotionSchema.safeParse`: `INVALID` naming the path.
   - Fail `resolveMotion(m, { name: m.id, parts }, template)`: `INVALID` with its message. `parts` comes from the rig, or from the mannequin when there is no rig.
2. Reject a library id: `CONFLICT` `motion id "${id}" is a library motion: choose another id`.
3. Check the existing file: if it has no `generated` and `!overwrite`, return `CONFLICT` `rig/motions/${id}.json was made by hand: pass overwrite to replace it`.
4. Run `checkMotion`. With errors: `INVALID` `motion not saved:\n- ${errors.join('\n- ')}`, and no file is written.
5. Write the file. Return:
   - text: `` `Saved ${id} (${length} frames @ ${fps} fps) to rig/motions/${id}.json.` ``;
   - then `Warnings:` with one line per warning;
   - then the next-step line:
     - no rig: `Run rig_create first, then rig_animate add [{ motion: "${id}" }].`
     - an animation already uses this motion: `rig_animate set [{ name: "<name>" }] re-applies it.`
     - otherwise: `Show the pose sheet to the user; when they approve, rig_animate add [{ motion: "${id}" }].`
   - the PNG of `renderPoseSheet`.

**Tool description** (exact copy, kept short):

> Write a new motion for this art's rig from the user's request (one the library lacks), or with `example` read a library motion to learn the format. Angles are degrees in the picture plane, clockwise positive; the character faces right; rest pose = as drawn, limbs hanging down. Upper arm/leg negative = forward; knees ≥ 0, elbows ≤ 0. Limits: knee -5..150, elbow -150..5, head ±45, torso ±90, upper leg -120..90, upper arm -230..130. `bob` lifts the body in px. Key frame 0 must list every part; 12 fps; 4–12 keys: block the extreme poses first, then breakdowns, with anticipation and follow-through. A loop ends near its first pose. Read the pose sheet and warnings, fix and write again (at most 3 rounds), then show the user and ask before rig_animate.

**Steps**

- [ ] **Step 1: Write the failing tests** in `test/rig-tools.test.ts`. Reuse that file's `ctx`, fake runner, `addArt`, `knightDoc`, `call`, `expectCode` and `rigFile`. Build `wave` as a valid 8-frame motion with id `wave`; its first key lists all parts and frame 4 has `arm_f_upper: -160`.

```ts
describe('rig_motion_write', () => {
  it('saves a checked motion with its prompt and returns a pose sheet', async () => {
    const slug = await addArt('knight', knightDoc()); await call('rig_create', { art: slug })
    const r = await call('rig_motion_write', { art: slug, prompt: 'vẫy tay chào', motion: wave })
    const saved = JSON.parse(readFileSync(rigFile(slug, 'motions', 'wave.json'), 'utf8'))
    expect(saved.generated).toMatchObject({ by: 'ai', prompt: 'vẫy tay chào' })
    expect(r.images?.[0].alt).toBe('pose sheet')
    expect(r.text).toContain('rig_animate add [{ motion: "wave" }]')
    await call('rig_animate', { art: slug, add: [{ motion: 'wave' }] }) // usable right away
  })
  it('writes nothing when a check fails', async () => {
    const slug = await addArt('knight', knightDoc()); await call('rig_create', { art: slug })
    const bad = { ...wave, keys: [...wave.keys, { f: 5, rot: { leg_f_lower: -60 } }] }
    await expectCode(call('rig_motion_write', { art: slug, prompt: 'x', motion: bad }), 'INVALID')
    expect(existsSync(rigFile(slug, 'motions', 'wave.json'))).toBe(false)
  })
  it('never replaces a hand-made motion without overwrite, nor shadows a library id', async () => {
    const slug = await addArt('knight', knightDoc()); await call('rig_create', { art: slug })
    mkdirSync(rigFile(slug, 'motions'), { recursive: true })
    writeFileSync(rigFile(slug, 'motions', 'wave.json'), JSON.stringify({ schema: 1, template: 'humanoid-side', ...wave }))
    await expectCode(call('rig_motion_write', { art: slug, prompt: 'x', motion: wave }), 'CONFLICT')
    await call('rig_motion_write', { art: slug, prompt: 'x', motion: wave, overwrite: true })
    await expectCode(call('rig_motion_write', { art: slug, prompt: 'x', motion: { ...wave, id: 'walk' } }), 'CONFLICT')
  })
  it('replaces its own earlier draft and says how to re-apply an animation that uses it', async () => {
    const slug = await addArt('knight', knightDoc()); await call('rig_create', { art: slug })
    await call('rig_motion_write', { art: slug, prompt: 'x', motion: wave })
    await call('rig_animate', { art: slug, add: [{ motion: 'wave' }] })
    const r = await call('rig_motion_write', { art: slug, prompt: 'x', motion: wave })
    expect(r.text).toContain('rig_animate set [{ name: "wave" }]')
  })
  it('returns a library example, and checks against the mannequin when the art has no rig', async () => {
    const ex = await call('rig_motion_write', { example: 'walk' })
    expect(JSON.parse(ex.text.split('\n(library draft')[0]).id).toBe('walk')
    const slug = await addArt('plain', knightDoc())
    const r = await call('rig_motion_write', { art: slug, prompt: 'x', motion: wave })
    expect(r.text).toContain('Run rig_create first')
  })
  it('accepts weapon keys on an art without a weapon layer', async () => {
    const slug = await addArt('bare', without(knightDoc(), (n) => n === 'weapon')); await call('rig_create', { art: slug })
    await call('rig_motion_write', { art: slug, prompt: 'x', motion: wave })
  })
  it('refuses a key past the end, writing nothing', async () => {
    const slug = await addArt('knight', knightDoc())
    await expectCode(call('rig_motion_write', { art: slug, prompt: 'x', motion: { ...wave, keys: [...wave.keys, { f: 8, rot: {} }] } }), 'INVALID')
  })
})
```

- [ ] **Step 2: Run** `pnpm vitest run test/rig-tools.test.ts -t rig_motion_write`. Expected: FAIL (unknown tool).
- [ ] **Step 3: Implement** the tool as specified above.
  - The rig for checks is `prepareHead(ctx, slug, spec).prepared` when there is a rig, else `mannequinRig(loadTemplate('humanoid-side'))`.
  - The motion is written to `projectMotionDirs(ctx, slug)[0]`.
- [ ] **Step 4: Run** the same command, then `pnpm vitest run test/rig-tools.test.ts`. Expected: PASS, with no regressions in the rig_animate tests.
- [ ] **Step 5: Commit** `feat(rig): rig_motion_write authors new motions from a prompt`.

### Task 4: Docs and full check

**Files:**
- Modify: `docs/tools.md`, regenerated with the package script that writes it (the same one used when `photo_to_pixel` changed; see `package.json` scripts). The docs test fails if it is stale.
- Modify: `docs/blender.md`: add a short section "Chuyển động mới theo yêu cầu" covering the prompt flow, the checks, where the file lands, and that the user approves before `rig_animate`.
- Modify: `CHANGELOG.md`: one Unreleased line.

- [ ] **Step 1:** Regenerate `docs/tools.md`. Write the two doc edits.
- [ ] **Step 2: Run** `pnpm check`. Expected: lint, typecheck and every test pass. The real-Blender test may be skipped when Blender is absent.
- [ ] **Step 3: Manual smoke run** in a scratch project with the knight sample, via `pnpm rig:preview` or an MCP session.
  1. Ask for "vẫy tay chào" and "ngồi xuống".
  2. Each needs ≤ 3 `rig_motion_write` rounds before it has no errors.
  3. Then `rig_animate` renders in real Blender.
  4. Save the GIFs to `.superpowers/sdd/2026-11-30-rig-motion/previews/` for the owner.
- [ ] **Step 4: Commit** `docs(rig): rig_motion_write in tools and Blender docs`.
