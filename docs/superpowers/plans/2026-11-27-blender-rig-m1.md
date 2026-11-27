# Blender rig M1 (headless core): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Claude can turn a parts art (one layer per body part) into smooth pixel animation: Squarel builds a rig in Blender headlessly, applies reviewed motions from a library, renders, cleans the pixels and commits a sprite art whose sprite sheet carries pivot and sockets.

**Architecture:**
- Pure algorithms live in `src/core/rig/`: preparing parts, resolving motions, composing pixels, the mannequin and the sample knight.
- `src/rig/blender.ts` spawns Blender with a JSON job.
- The thin Python package `integrations/blender/squarel_rig/` builds and edits `rig.blend` and renders two passes (color and part id) at 8×.
- `src/tools/rig-pipeline.ts` turns those passes into a sprite version through the store.
- `src/tools/rig.ts` exposes five MCP tools.
- Tests run against a CPU fake runner. A real-Blender suite runs only when Blender is installed.

**Tech Stack:** Node ≥ 22.18 (runs .ts directly), TypeScript, zod 4, vitest, biome, fast-png, gifenc. Blender ≥ 4.2 Python API (tested on 5.3).

**Spec:** `docs/superpowers/specs/2026-11-26-blender-rig-design.md` (M1 row of §7). Spike reference code: `docs/superpowers/specs/2026-11-26-blender-spike/` (`knight_rig.py`, `post.mjs`).

## Global Constraints

**Blender and render settings (spike-proven, spec §5)**
- Supported Blender: ≥ 4.2. The engine id is `BLENDER_EEVEE` on 5.x and `BLENDER_EEVEE_NEXT` on 4.2–4.5; try both.
- Camera:
  - orthographic, at `(0, -100, 0)`, rotation `(90°, 0, 0)`, `ortho_scale = canvas`, `clip_end = 500`;
  - 1 Blender unit = 1 canvas pixel;
  - canvas pixel `(cx, cy)` ↔ world `(cx - canvas/2, 0, canvas/2 - cy)`.
- Render settings:
  - `eevee.taa_render_samples = 1`, `render.filter_size = 0`, `render.dither_intensity = 0`, `render.film_transparent = True`;
  - `view_settings.view_transform = 'Standard'`, `look = 'None'`;
  - output PNG, RGBA, 8-bit;
  - resolution `canvas × RIG_SCALE`, where `RIG_SCALE = 8`.
- Materials:
  - image texture with `interpolation = 'Closest'` and `extension = 'CLIP'`;
  - Emission mixed with Transparent BSDF, using the texture alpha as the mix factor;
  - `surface_render_method = 'DITHERED'` when the property exists;
  - the ID material uses the emission color `srgb_to_linear(idColor)`.
- Python stays thin: no pixel post-processing and no motion maths in Python.

**Conventions**
- Angles are in degrees, in the picture plane. **Clockwise on screen is positive.** The character faces right, so a hanging limb swings forward with negative values.
- Root bob is in whole pixels, with constant interpolation.
- Canvas side is a multiple of 8 and at most 256 (`MAX_SIDE`).
- Sprite art:
  - the render layer is named `render` and has `locked: true`;
  - sprite frame ids are `r-<animation>-<index>`;
  - render versions use source `'blender'`.
- Rig files:
  - spec at `<parts art>/rig/rig.json`, blend at `<parts art>/rig/rig.blend`;
  - history at `<parts art>/rig/history/rig-<yyyymmdd-hhmmss>.blend`, keeping the 20 newest;
  - job scratch at `<parts art>/rig/renders/<job id>/`, deleted after commit;
  - project motions at `<parts art>/rig/motions/*.json`.
- `squarel_art/.gitignore` gains `*/rig/history/` and `*/rig/renders/`.
- Assets: templates at `assets/rig/templates/<id>/template.json`, library motions at `assets/rig/motions/<template>/<id>.json`.
- Tools:
  - `rig_*` tools default to `preview: 0`;
  - tool text is English and under about 300 tokens;
  - errors use the existing `ToolError` codes.
- Library motions without `reviewed` are drafts: `rig_motions` hides them and `rig_animate` rejects them. Project motions are always allowed.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Layer names that differ from the template** ("Arm F Upper", "head ", Vietnamese names): normalized names match. Otherwise the error lists the expected layer names. *(Task 3)*
2. **Blender missing, crashing or timing out:** `rig.blend` is byte-identical afterwards, no sprite version is created, and the message says what to do. *(Task 9)*
3. **A character too big for 256 px, or parts drawn far apart:** the canvas is clamped to 256 with a warning; nothing crashes. *(Task 3)*
4. **Project folder with Vietnamese characters or spaces** (`D:\Dự án\game`): Blender jobs still work. *(Task 8)*
5. **Hand touch-ups on the sprite:**
   - non-`render` layers survive every re-render;
   - frames dropped by a shorter animation are reported with the version that still holds them, for `restore_version`.
   *(Task 10)*

---

## File structure

| File | Responsibility |
|---|---|
| `src/shared/rig.ts` | zod schemas and types: template, motion, rig spec, job contract, `RigRunner`, constants |
| `src/shared/types.ts` (modify) | `Source` gains `'blender'`; `DocMeta.rig?: RigMeta` |
| `src/core/doc.ts` (modify) | `validateDoc` checks `meta.rig` |
| `src/core/rig/parts.ts` | Layers → part images, outline detection and peeling, joints, canvas fit, far-side limbs, `prepareRig` |
| `src/core/rig/motion.ts` | Motion + params → job action |
| `src/core/rig/post.ts` | Color/ID passes → indices, stats, frame de-dup, same-color warnings |
| `src/core/rig/mannequin.ts` | Grey parts art from a template |
| `src/core/rig/samples.ts` | The spike knight as a `PixelDoc` and its expected joints |
| `src/rig/blender.ts` | Find Blender; spawn a job; parse the result |
| `src/tools/rig-assets.ts` | Load templates and motions; merge an exported motion |
| `src/tools/rig-pipeline.ts` | `rig.json` I/O, running jobs safely, committing sprites, report text |
| `src/tools/rig.ts` | `rig_templates`, `rig_motions`, `rig_create`, `rig_animate`, `rig_render` |
| `integrations/blender/squarel_rig/*.py` | `job.py` (entry), `compat.py`, `build.py`, `actions.py`, `render.py` |
| `assets/rig/templates/humanoid-side/template.json` | The first template |
| `assets/rig/motions/humanoid-side/*.json` | The six library motions (Task 14) |
| `scripts/rig-preview.ts`, `scripts/rig-export-motion.ts` | Motion review loop |
| `test/fakes/fake-rig-runner.ts` | CPU stand-in for Blender |
| `test/fixtures/rig/motions/{run,attack}.json` | Spike motions, used by tests |

---

### Task 1: Shared rig types, `'blender'` source and `meta.rig`

**Files:**
- Create: `src/shared/rig.ts`
- Modify: `src/shared/types.ts:4` (`Source`), `src/shared/types.ts:27` (`DocMeta`)
- Modify: `src/core/doc.ts:106` (`validateDoc`)
- Test: `test/rig-shared.test.ts`

**Interfaces:**
- Produces, in `src/shared/rig.ts`:
  - Constants: `RIG_SCALE = 8`, `RENDER_LAYER = 'render'`, `RIG_HISTORY_KEEP = 20`, `PART_ID = /^[a-z][a-z0-9_]{0,31}$/`.
  - `JointRule = z.enum(['top', 'bottom', 'hip', 'parentHand'])`.
  - `TemplateSchema` and `type RigTemplate`:
    - `{ schema: 1, id, name, parts: TemplatePart[], sockets: Record<string, string>, mannequin: Mannequin }`;
    - `TemplatePart = { id, parent: string | null, joint: JointRule, order: int 1..99, optional: boolean = false, farSideOf?: string }`;
    - socket values match `/^[a-z0-9_]+:(top|bottom|hand)$/`;
    - `Mannequin = { heights: number[], palette: { outline: hex, skin: [hex, hex], cloth: [hex, hex], metal: [hex, hex] }, parts: Record<partId, { zone: 'skin' | 'cloth' | 'metal', w: number, h: number }> }`.
  - `MotionSchema` and `type Motion`:
    - `{ schema: 1, id, template, name, description, loop: boolean, fps: int 1..60, length: int 1..120, params: { speed: [n, n] = [0.5, 2], amplitude: [n, n] = [0.5, 1.5] }, keys: MotionKey[] (min 1), rootMotion?: { dx: number }, reviewed?: string }`;
    - `MotionKey = { f: int ≥ 0, rot: Record<string, number> = {}, bob?: int, note?: string }`;
    - refinement: every `f < length`.
  - `RigSpecSchema` and `type RigSpec`:
    - `{ schema: 1, template, parts, sprites, canvas, offset: [int, int], pivot: [int, int], joints: Record<string, [int, int]>, outline: Record<string, string | null>, animations: RigAnimation[], partsVersion: string }`;
    - `RigAnimation = { name, motion: string | null, speed = 1, amplitude = 1, edited = false, keyHash?: string }`;
    - refinement: `canvas % 8 === 0 && canvas <= 256`.
  - `interface RigMeta { parts: string; pivot: [number, number]; sockets?: Record<string, Record<string, [number, number]>>; rootMotion?: Record<string, [number, number]> }`. The inner record keys are frame ids.
  - Job contract (mirrored by Python):
    ```ts
    interface RigJobPart { id: string; parent: string | null; order: number; png: string; x: number; y: number; w: number; h: number; joint: [number, number]; idColor: [number, number, number] } // x, y, joint in canvas px
    interface RigJobAction { name: string; fps: number; length: number; loop: boolean; keys: { f: number; rot: Record<string, number>; bob?: number }[] }
    interface RigJob { schema: 1; canvas: number; scale: number; root: [number, number]; blendOut?: string; parts?: RigJobPart[]; sockets?: { name: string; part: string; at: [number, number] }[]; setActions?: RigJobAction[]; removeActions?: string[]; render?: { outDir: string; actions?: string[] }; exportMotion?: { action: string; out: string } }
    interface RigJobFrame { color: string; id: string; sockets: Record<string, [number, number]> } // paths relative to render.outDir
    interface RigJobResult { schema: 1; blender: string; engine: string; seconds: number; joints: Record<string, [number, number]>; actions: { name: string; fps: number; length: number; loop: boolean; keyHash: string }[]; renders?: Record<string, RigJobFrame[]>; error?: string }
    interface RigRunner { run(job: RigJob, o: { blend?: string; signal?: AbortSignal }): Promise<RigJobResult> }
    ```
- Produces, in types: `Source` includes `'blender'`; `DocMeta.rig?: RigMeta`.

- [ ] **Step 1: Write the failing tests** in `test/rig-shared.test.ts`:
  ```ts
  const base = { schema: 1, id: 'run', template: 'humanoid-side', name: 'Run', description: 'Run in place', loop: true, fps: 12, length: 8, keys: [{ f: 0, rot: { torso: 10 } }] }
  it('motion fills param defaults', () => expect(MotionSchema.parse(base).params).toEqual({ speed: [0.5, 2], amplitude: [0.5, 1.5] }))
  it('motion rejects a key at or past length', () => expect(() => MotionSchema.parse({ ...base, keys: [{ f: 8, rot: {} }] })).toThrow())
  it('rig spec rejects canvas 70 and 264', () => { /* both throw */ })
  it('validateDoc accepts meta.rig with pivot [36, 51]', () => { const d = createDoc({ width: 8, height: 8, purpose: 'game' }); d.meta.rig = { parts: 'knight', pivot: [36, 51] }; expect(() => validateDoc(d)).not.toThrow() })
  it('validateDoc rejects meta.rig.pivot of length 1', () => { /* … */ expect(() => validateDoc(d)).toThrow(/meta\.rig/) })
  ```
- [ ] **Step 2: Run** `pnpm vitest run test/rig-shared.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `src/shared/rig.ts` as above. Add `'blender'` to `Source` and `rig?: RigMeta` to `DocMeta`. In `validateDoc`, when `meta.rig` is present, require a string `parts`, a `pivot` of two finite numbers, and `sockets`/`rootMotion` values that are `[number, number]`. The error text starts with `invalid doc: meta.rig`.
- [ ] **Step 4: Run** `pnpm vitest run test/rig-shared.test.ts && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rig): shared rig schemas, blender source, meta.rig`.

---

### Task 2: Template asset, sample knight, asset loader

**Files:**
- Create: `assets/rig/templates/humanoid-side/template.json`
- Create: `src/core/rig/samples.ts`
- Create: `src/tools/rig-assets.ts`
- Test: `test/rig-assets.test.ts`

**Interfaces:**
- Consumes: `TemplateSchema`, `MotionSchema` (Task 1).
- Produces:
  - `knightDoc(): PixelDoc` and `KNIGHT_JOINTS: Record<string, [number, number]>` (doc coords) in `src/core/rig/samples.ts`;
  - `RIG_ASSETS = join(REPO_ROOT, 'assets', 'rig')`;
  - `listTemplates(): RigTemplate[]`;
  - `loadTemplate(id: string): RigTemplate` (throws `ToolError('NOT_FOUND')`);
  - `listMotions(template: string, extraDirs?: string[]): { motion: Motion; source: 'library' | 'project'; file: string }[]`;
  - `findMotion(template: string, id: string, extraDirs?: string[])`: the same item, or `undefined`;
  - `mergeExportedMotion(existing: Motion | undefined, exported: { fps: number; length: number; keys: Motion['keys'] }, id: string, template: string): Motion`.

- [ ] **Step 1: Write `template.json`.** Exact `parts` content:

  | id | parent | joint | order | flags |
  |---|---|---|---|---|
  | torso | null | hip | 7 | |
  | head | torso | bottom | 8 | |
  | arm_f_upper | torso | top | 11 | |
  | arm_f_lower | arm_f_upper | top | 10 | |
  | weapon | arm_f_lower | parentHand | 9 | optional |
  | arm_b_upper | torso | top | 2 | farSideOf `arm_f_upper` |
  | arm_b_lower | arm_b_upper | top | 1 | farSideOf `arm_f_lower` |
  | leg_f_upper | null | top | 6 | |
  | leg_f_lower | leg_f_upper | top | 5 | |
  | leg_b_upper | null | top | 4 | farSideOf `leg_f_upper` |
  | leg_b_lower | leg_b_upper | top | 3 | farSideOf `leg_f_lower` |

  - `sockets`: `{ "grip": "arm_f_lower:hand", "tip": "weapon:top" }`.
  - `mannequin.heights`: `[32, 48, 64]`.
  - Mannequin palette: outline `#1a1c2c`; skin `#f2c3a1`/`#c98a6b`; cloth `#5a6988`/`#3b4a66`; metal `#94b0c2`/`#566c86`.
  - Mannequin part sizes (fractions of height): head skin 0.30×0.30; torso cloth 0.26×0.34; upper arms cloth 0.12×0.22; lower arms skin 0.12×0.24; upper legs cloth 0.15×0.24; lower legs cloth 0.15×0.30. No weapon.
- [ ] **Step 2: Write the failing tests:**
  - `listTemplates()` contains `humanoid-side`;
  - every `parent` and `farSideOf` names an existing part, and part ids are unique;
  - `loadTemplate('nope')` rejects with code `NOT_FOUND`;
  - a temp dir holding `bad.json` makes `listMotions('humanoid-side', [dir])` throw with `bad.json` in the message;
  - `knightDoc()` has 11 layers named after the template parts and size 48×48;
  - `mergeExportedMotion(existing, exported, 'run', 'humanoid-side')` keeps `name`, `description`, `loop`, `params`, `rootMotion`, takes `fps`, `length`, `keys` from `exported`, and drops `reviewed`;
  - with `existing` undefined it uses `name = id` and `description = ''`, and `loop` stays `false`.
- [ ] **Step 3: Run** `pnpm vitest run test/rig-assets.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement `knightDoc()`** by porting `ART` and `PARTS` from `docs/superpowers/specs/2026-11-26-blender-spike/knight_rig.py`:
  - Assemble at rest (all angles 0) into a 48×48 doc, with the hip at doc `(24, 26)`.
  - Spike world `(wx, wz)` maps to doc `(24 + wx, 26 - wz)`. A part's image top-left is joint + `(-px, +py)` in world.
  - Layer names map from the spike: `fua → arm_f_upper`, `ffa → arm_f_lower`, `sword → weapon`, `bua → arm_b_upper`, `bfa → arm_b_lower`, `fth → leg_f_upper`, `fsh → leg_f_lower`, `bth → leg_b_upper`, `bsh → leg_b_lower`.
  - Far-side parts use the spike's `DARKER` map. Layers go bottom→top by `order`.
- [ ] **Step 5: Set `KNIGHT_JOINTS`** to exactly:
  ```
  torso [24,26]  head [25,18]  arm_f_upper [25,20]  arm_f_lower [25,25]  weapon [25,30]
  arm_b_upper [22,20]  arm_b_lower [22,25]  leg_f_upper [25,26]  leg_f_lower [25,32]
  leg_b_upper [23,26]  leg_b_lower [23,32]
  ```
- [ ] **Step 6: Implement `rig-assets.ts`.** Read files on every call (no cache). Library motions come from `RIG_ASSETS/motions/<template>/*.json`, and `extraDirs` contribute `source: 'project'`.
- [ ] **Step 7: Run** the test file and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 8: Commit** `feat(rig): humanoid-side template, sample knight, asset loader`.

---

### Task 3: Preparing parts (`src/core/rig/parts.ts`)

**Files:**
- Create: `src/core/rig/parts.ts`
- Test: `test/rig-parts.test.ts`

**Interfaces:**
- Consumes: `RigTemplate`, `PixelDoc`, OKLab helpers in `src/core/color.ts` (`hexToLab`, `oklabToRgb`, `labDist2`, `toHex`), `knightDoc`/`KNIGHT_JOINTS` (Task 2).
- Produces:
  ```ts
  interface PartImage { id: string; x: number; y: number; w: number; h: number; px: Uint8Array } // doc coords, opaque bbox, palette indices
  interface PreparedPart extends PartImage { parent: string | null; order: number; outline: number | null; idColor: [number, number, number]; peeled: Uint8Array }
  interface PreparedRig { template: RigTemplate; parts: PreparedPart[]; joints: Record<string, [number, number]>; root: [number, number]; canvas: number; offset: [number, number]; pivot: [number, number]; sockets: { name: string; part: string; at: [number, number] }[]; palette: string[]; warnings: string[] } // joints, root, sockets, pivot in canvas coords
  function normalizePartName(name: string): string // trim, lowercase, [\s-]+ → '_'
  function extractParts(doc: PixelDoc, template: RigTemplate): { parts: PartImage[]; warnings: string[] }
  function detectOutline(part: PartImage): number | null
  function peelOutline(part: PartImage, outline: number): Uint8Array
  function computeJoints(parts: PartImage[], template: RigTemplate): Record<string, [number, number]> // doc coords
  function fitCanvas(parts: PartImage[], joints: Record<string, [number, number]>, template: RigTemplate): { canvas: number; offset: [number, number]; pivot: [number, number]; warnings: string[] }
  function deriveFarSide(doc: PixelDoc, template: RigTemplate, maxColors: number): { layers: string[]; added: string[]; warnings: string[] } // mutates doc
  function prepareRig(doc: PixelDoc, template: RigTemplate, keep?: { offset: [number, number]; canvas: number; joints: Record<string, [number, number]> }): PreparedRig
  ```

Rules the implementation must follow:
- **Opacity:** a palette entry whose alpha is below `0x80` counts as transparent. If any used color has alpha strictly between 0 and `0xff`, add one warning: `semi-transparent colors are treated as solid or empty`.
- **`extractParts`:**
  - matches layers by `normalizePartName`;
  - a missing required part, or a required part whose layer is empty, throws `Error('parts art needs layers: <comma list of missing>; got: <layer names>')`;
  - optional and far-side parts may be missing.
- **Joints** (`doc` coords, pixel corners). "Span center" of a row is `floor((minX + maxX + 1) / 2)` over that row's opaque pixels.

  | Rule | x | y |
  |---|---|---|
  | `top` | span center of the top row | `y + 1` |
  | `bottom` | span center of the bottom row | `y + h` |
  | `hip` | span center of the bottom row | `y + round(0.75 × h)` |
  | `parentHand` | span center of the parent's bottom row | `parent.y + parent.h - 2` |

  Socket `part:hand` uses the `parentHand` point of that part. `part:top` is (top-row span center, `y`).
- **`detectOutline`:** take the most common color among edge pixels (opaque pixels 4-adjacent to transparent or the image border). If it covers ≥ 60% of the edge pixels it is the outline; otherwise the part has no outline (`null`).
- **`peelOutline`:** clear only edge pixels of the outline color. Inner outline pixels stay.
- **`fitCanvas`:**
  - `chain(torso) = 0`;
  - for a part with a parent: `chain(p) = chain(parent) + |joint(p) − joint(parent)|`;
  - for a part with parent `null`: `chain(p) = |joint(p) − joint(torso)|`;
  - `reach(p) = chain(p) + max |joint(p) − (px + 0.5, py + 0.5)|` over the part's opaque pixels;
  - `canvas = min(256, ceil8(2 × max reach + 4))`;
  - `offset = canvas/2 − joint(torso)`;
  - `pivot = [canvas/2, offset.y + max(y + h of every leg_* part)]`;
  - when the clamp applies, warn `character is larger than 256 px; frames may be clipped`.
- **`deriveFarSide`:**
  - for each missing `farSideOf` part, copy its source layer (name = far id) and map every color to a darker one;
  - candidates are opaque palette colors with OKLab `L ≤ L(c) − 0.06`; pick the one with the smallest ΔE to `c` with L lowered by 0.1;
  - if there is none and `palette.length < maxColors`, append that lowered color and list it in `added`;
  - otherwise keep the color and warn.
- **`prepareRig`:**
  - with `keep` given, reuse `offset`, `canvas` and the joints for parts that exist there, and compute only new parts;
  - assign ID colors so that every pair differs by ≥ 60 in RGB distance (e.g. evenly spaced hues at full saturation);
  - add `sameColorOverlaps` warnings (Task 5 owns that function; call it here once Task 5 lands, or leave a TODO-free stub returning `[]` until then).

- [ ] **Step 1: Write the failing tests:**
  ```ts
  it('knight joints match the spike', () => expect(computeJoints(extractParts(knightDoc(), T).parts, T)).toEqual(KNIGHT_JOINTS))
  it('knight canvas is 72 with hip centred', () => expect(fitCanvas(parts, joints, T)).toMatchObject({ canvas: 72, offset: [12, 10], pivot: [36, 51] }))
  it('matches "Arm F Upper" to arm_f_upper', …)
  it('lists expected names when torso is missing', () => expect(() => extractParts(docWithout('torso'), T)).toThrow(/torso/))
  it('rejects an empty required layer', …)
  it('treats semi-transparent palette entries as solid or empty and warns once', …)
  it('torso outline is #1a1c2c; a part whose edge is 50% outline has none', …)
  it('peel keeps the helmet visor slit', …) // knight head row 6 still has its inner #1a1c2c pixels
  it('clamps a 300 px tall character to 256 and warns', …)
  it('derives far-side limbs: #94b0c2 → #566c86, #f4f4f4 → #94b0c2', …) // knightDoc minus *_b_* layers
  it('adds a darker color when none exists and the palette has room; warns when full', …)
  it('prepareRig keeps given joints for existing parts and computes new ones', …)
  ```
- [ ] **Step 2: Run** `pnpm vitest run test/rig-parts.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the functions above in `src/core/rig/parts.ts`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rig): prepare parts art (joints, outline, canvas, far side)`.

---

### Task 4: Resolving motions (`src/core/rig/motion.ts`) and fixture motions

**Files:**
- Create: `src/core/rig/motion.ts`
- Create: `test/fixtures/rig/motions/run.json`, `test/fixtures/rig/motions/attack.json`
- Test: `test/rig-motion.test.ts`

**Interfaces:**
- Consumes: `Motion`, `RigTemplate`, `RigJobAction` (Task 1).
- Produces:
  - `resolveMotion(m: Motion, o: { name: string; speed?: number; amplitude?: number; parts: string[] }, template: RigTemplate): RigJobAction`;
  - `rootMotionPerFrame(m: Motion, length: number): number`, which returns `(m.rootMotion?.dx ?? 0) / length`.

Rules:
- `rot` is sparse: Blender keys only the parts a key lists.
- The first key must list every part in `o.parts` (the parts present in the rig), or it throws `/first key/`. Its missing `bob` becomes 0.
- Speed: `f' = round(f / speed)`, `length' = max(1, round(length / speed))`. Keys that land on the same `f'` keep the later one.
- Amplitude multiplies every angle. `bob' = round(bob × amplitude)`.
- Loop motions get a closing key at `f' = length'` that deep-copies the resolved first key.
- Errors:
  - speed or amplitude outside `params` throws `/speed|amplitude/`;
  - a `rot` key naming a part outside `template.parts` throws `/unknown part/`;
  - weapon keys are dropped silently when `weapon` is not in `o.parts`.
- **Fixtures:** the spike's `RUN`/`RUN_BOB` and `ATTACK` (overhead chop) with carry-forward applied, so every key lists every part. Spike joint names map as in Task 2.
  - `run`: `length 8, fps 12, loop true`. Keys at 0, 2, 4, 6 hold the rotations; bob-only keys sit at 1, 3, 5, 7.
  - `attack`: `length 10, fps 12, loop false`.

- [ ] **Step 1: Write the failing tests:**
  - run at speed 1 → `length 8`, key frames `[0,1,2,3,4,5,6,7,8]`, and key 8 deep-equals key 0;
  - speed 2 → `length 4`;
  - speed 0.5 → `length 16`, with the rotation keys at `[0,4,8,12]` and the closing key at 16;
  - amplitude 1.5 → `torso` at key 0 is 15, and a `bob: -1` becomes `Math.round(-1.5)`, which is `-1` in JS. Assert `-1`, with a comment saying why;
  - speed 3 → throws `/speed/`;
  - `rot: { tail: 5 }` → throws `/unknown part/`;
  - a first key missing `head` → throws `/first key/`;
  - attack (no loop) has its last key at 9 and no closing key;
  - `rootMotionPerFrame({ …run, rootMotion: { dx: 24 } }, 8) === 3`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** `motion.ts` and write the two fixture files.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rig): resolve motions with speed, amplitude and loop closing`.

---

### Task 5: Pixel post-processing (`src/core/rig/post.ts`)

**Files:**
- Create: `src/core/rig/post.ts`
- Modify: `src/core/rig/parts.ts` (call `sameColorOverlaps` inside `prepareRig`)
- Test: `test/rig-post.test.ts`

**Interfaces:**
- Consumes: `Raster` (`src/core/preview.ts:4`), `PreparedPart` (Task 3).
- Produces:
  ```ts
  interface RigPartInfo { order: number; idColor: [number, number, number]; outline: number | null } // part number = array index + 1
  interface ComposedFrame { indices: Uint8Array; owner: Uint8Array } // canvas², owner 0 = empty
  function composeRigFrame(color: Raster, id: Raster, o: { canvas: number; scale: number; palette: string[]; parts: RigPartInfo[] }): ComposedFrame
  function frameStats(f: ComposedFrame, o: { canvas: number; parts: RigPartInfo[] }): { outlineGaps: number; clipped: boolean; orphanPixels: number }
  function blinkPixels(frames: Uint8Array[], cyclic: boolean): number
  function dedupeFrames<T extends { indices: Uint8Array; durationMs: number }>(frames: T[]): T[]
  function sameColorOverlaps(parts: PreparedPart[], palette: string[]): string[]
  ```

Algorithm: port `frameB`, `blinks`, `orphans` and `leaks` from the spike's `post.mjs`, with these generalizations:
- **ID per sample:** alpha < 128 → empty. Otherwise take the nearest `idColor` by RGB distance.
- **Cell winner:** most votes; a tie goes to the higher `order`. Empty counts as order 0.
- **Cell color:** the most common palette index among the winner's samples. Use an exact RGB match first, then the nearest in OKLab.
- **Outline:** for each cell, find the 4-neighbor with the highest depth above its own. If that neighbor's part has an `outline`, write that outline index and set `owner` to the neighbor. Parts with `outline: null` draw nothing.
- **`outlineGaps`:** opaque pixels 4-adjacent to empty space or the canvas border whose owner has an outline but whose index is not that outline.
- **`clipped`:** any opaque pixel in the first or last row or column.
- **`dedupeFrames`:** merges consecutive frames with equal `indices`, sums `durationMs`, and keeps the first frame's other fields. It never merges the last frame into the first.
- **`sameColorOverlaps`:** for parts whose bboxes overlap and whose most common non-outline color is the same, return `"<back> and <front> share <#hex>: hard to tell apart where they overlap"`.

- [ ] **Step 1: Write the failing tests** with a helper `pass(canvas, scale, fill: (cx, cy, sx, sy) => [r, g, b, a])` that builds both rasters:
  - a cell with 40 part-1 samples and 24 empty → part 1;
  - a 32/32 tie between orders 2 and 5 → order 5 wins;
  - the cell color comes from the winner's samples only;
  - an empty pixel next to a part with outline 1 → index 1, owner = that part;
  - an empty pixel next to an outline-less part stays 0;
  - a back-part pixel next to a nearer part takes the nearer part's outline;
  - `frameStats` gives 0 gaps on a composed frame and `clipped` when the border is touched;
  - `blinkPixels([A, B, A], true)` counts the changed pixels three times (cyclic) and once when not cyclic;
  - `dedupeFrames([A80, A80, B80])` → `[A160, B80]`;
  - `sameColorOverlaps` reports `head` and `arm_f_upper` for two overlapping parts filled with `#94b0c2`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** `post.ts` and wire `sameColorOverlaps` into `prepareRig.warnings`.
- [ ] **Step 4: Run** `pnpm vitest run test/rig-post.test.ts test/rig-parts.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rig): compose color/ID passes into clean pixel frames`.

---

### Task 6: Mannequin (`src/core/rig/mannequin.ts`)

**Files:**
- Create: `src/core/rig/mannequin.ts`
- Test: `test/rig-mannequin.test.ts`

**Interfaces:**
- Consumes: `RigTemplate.mannequin`, `createDoc`, `addLayer`, `getCel` (`src/core/doc.ts`), `prepareRig` (Task 3).
- Produces: `buildMannequin(template: RigTemplate, height: number, title?: string): PixelDoc`.

Each part is a rounded rectangle: corners cut by 1 px, a 1 px outline, the zone's light color, and the dark color on the rightmost interior column. Size is `round(fraction × height)`, with a minimum of 3 px. The doc is square with side `ceil8(height × 1.25)`, purpose `'game'`. The builder chooses the layout; the tests below fix the result.

- [ ] **Step 1: Write the failing tests.** For each height in `[32, 48, 64]`:
  - the layers are exactly the non-optional template parts, ordered by `order`;
  - every layer is non-empty;
  - the opaque vertical span of all layers together is `height ± 1`;
  - `prepareRig(doc, T).warnings` contains nothing about missing parts or the canvas;
  - every part's joint lies within 1 px of an opaque pixel of its parent layer (`torso` for parent `null`);
  - the palette holds the eight mannequin colors.

  Also: `buildMannequin(T, 40)` throws `/height/`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** `buildMannequin`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rig): grey mannequin parts art from a template`.

---

### Task 7: Blender runner, config and the fake runner

**Files:**
- Create: `src/rig/blender.ts`
- Create: `test/fakes/fake-rig-runner.ts`
- Modify: `src/config.ts:17,49` (`blenderPath`), `.env.example` (after the Aseprite block)
- Modify: `src/tools/types.ts:49-72` (`rig?: RigRunner`), `src/tools/context.ts:27` (wiring)
- Test: `test/rig-blender-runner.test.ts`

**Interfaces:**
- Consumes: `RigJob`, `RigJobResult`, `RigRunner` (Task 1).
- Produces:
  ```ts
  type ExecFn = (file: string, args: string[], o: { timeout: number; windowsHide: true; signal?: AbortSignal }) => Promise<{ stdout: string; stderr: string }>
  function findBlender(cfg: { blenderPath?: string }, o?: { programFiles?: string[] }): string | undefined
  function createBlenderRunner(exe: string, o?: { exec?: ExecFn; timeoutMs?: number; scriptDir?: string }): RigRunner
  // test/fakes/fake-rig-runner.ts
  function createFakeRigRunner(o?: { failWith?: string; actionsOverride?: (a: RigJobResult['actions']) => RigJobResult['actions'] }): RigRunner & { jobs: RigJob[]; blends: string[] }
  ```
- `ToolContext.rig?: RigRunner`. `CreateContextOptions.rig?: RigRunner | null`, where `null` means none.

Rules:
- **`findBlender`:**
  - `cfg.blenderPath` wins when the file exists;
  - otherwise scan each root (default: `process.env.ProgramFiles`, `process.env['ProgramFiles(x86)']`) for `Blender Foundation/Blender <ver>/blender.exe`;
  - pick the highest numeric version (so `4.10 > 4.9`), and ignore anything below 4.2.
- **Runner:**
  - writes `job.json` into a fresh `mkdtemp` dir, using `os.tmpdir()`;
  - runs `exe` with `['-b', '--factory-startup', ...(blend ? [blend] : []), '--python', join(scriptDir, 'job.py'), '--', jobPath, resultPath]`;
  - `scriptDir` defaults to `join(REPO_ROOT, 'integrations', 'blender', 'squarel_rig')`; the timeout defaults to `120_000`;
  - when exec rejects or `result.json` is missing, it throws `Error('blender failed: ' + <last 20 lines of stderr+stdout>)`;
  - when `result.error` is set, it throws `Error(result.error)`;
  - it removes the temp dir in all cases.
- **`.env.example`:**
  ```
  # Blender (rig, optional: found automatically under Program Files)
  BLENDER_PATH=
  ```
- **Context:** when `o.rig === undefined`, wire `createBlenderRunner(findBlender(config))` if Blender is found.
- **Fake runner:**
  - rasterizes the rest pose on the CPU at `scale`: each part PNG is placed at `(x, y)` in canvas pixels, drawn in `order`, and `idColor` is written to the ID pass;
  - ignores rotations;
  - shifts everything down by `-bob` (the latest bob key at or before the frame);
  - writes `<outDir>/<action>/<i:03>-c.png` and `-i.png`;
  - socket output is `at` shifted by bob;
  - `keyHash` = sha1 of `JSON.stringify(keys)`;
  - remembers actions across calls, keyed by blend path. `job.parts` alone does not reset them;
  - writes an empty file at `blendOut` when given;
  - `failWith` throws that message instead.

- [ ] **Step 1: Write the failing tests:**
  - `findBlender` picks `Blender 5.3` over `4.2` and `3.6` in a temp tree;
  - `BLENDER_PATH` wins;
  - an empty tree → `undefined`;
  - with a fake `exec`, the runner's arg order is exactly as above, and `job.json` content equals the job;
  - a fake exec that writes `result.json` → the result is parsed;
  - a rejecting exec → the error contains the stderr tail;
  - `result.error` → rejects with that message;
  - the fake runner run on `knightDoc` parts with one action of length 2 produces 2 color files and 2 ID files.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** the runner, config, context wiring and fake runner.
- [ ] **Step 4: Run** `pnpm vitest run test/rig-blender-runner.test.ts && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rig): Blender runner, BLENDER_PATH, fake runner for tests`.

---

### Task 8: Python package `squarel_rig` and the real-Blender job tests

**Files:**
- Create: `integrations/blender/squarel_rig/job.py`, `compat.py`, `build.py`, `actions.py`, `render.py`
- Test: `test/rig-blender.test.ts` (`describe.skipIf(!findBlender(loadConfig()))` with `loadConfig` from `src/config.ts:30`, `testTimeout` 180 s)
- Modify: `package.json` scripts: `"blender:test": "vitest run test/rig-blender.test.ts"`

**Interfaces:**
- Consumes: the job contract (Task 1); `prepareRig`, `knightDoc` (Tasks 2–3); `resolveMotion` + fixtures (Task 4); `composeRigFrame` (Task 5); the runner and fake runner (Task 7).
- Produces, in Python:
  - `job.main(argv)`;
  - `compat.set_engine_eevee(scene)`, `compat.emission_material(name, image, id_rgb=None)`, `compat.assign_action(obj, action)`;
  - `build.setup_scene(canvas, scale)`, `build.sync_parts(parts, root, canvas)`;
  - `actions.set_action(arm, spec) -> str` (keyHash), `actions.remove_action(name)`, `actions.key_hash(action) -> str`, `actions.read_back(arm, canvas) -> (joints, actions)`, `actions.export_motion(arm, name) -> dict`;
  - `render.render_actions(arm, sockets, out_dir, canvas, scale, names) -> dict`.

Decisions:
- **`job.py`:**
  - puts its own folder on `sys.path`;
  - order of work: `setup_scene` → `sync_parts` (if `parts`) → `set_action` for each of `setActions` → `remove_action` for each of `removeActions` → save (if `blendOut`: `save_as_mainfile(filepath=blendOut, copy=True)`) → render (if `render`) → `exportMotion` (writes JSON to `out`) → `read_back`;
  - writes `result.json`. On any exception it writes `{schema: 1, error: traceback}` and exits 1.
- **Armature `rig`:**
  - a bone `root` at `job.root` (the torso joint), pointing up;
  - one bone per part id, head at its joint, tail 2 units down (up for `torso` and `head`);
  - parents follow the template; parent `null` → `root`;
  - after creation call `edit_bone.align_roll(Vector((0, 1, 0)))`, so that a positive `pose_bone.rotation_euler.z` turns the part clockwise on screen;
  - pose bones use `rotation_mode = 'XYZ'` with X and Y rotation locked;
  - `sync_parts` keeps existing bones (Blender wins on joints) and creates only missing ones;
  - removed parts lose their plane but keep their bone.
- **Planes:**
  - object `p_<id>` with mesh vertices `(0,0,0), (w,0,0), (w,0,-h), (0,0,-h)` and UVs `(0,1), (1,1), (1,0), (0,0)`;
  - placed at world `(x − canvas/2, −order × 0.5, canvas/2 − y)` while `arm.data.pose_position = 'REST'`;
  - bone-parented (`parent_type = 'BONE'`), then `matrix_world` is set again to that rest placement;
  - the image is replaced and packed on every sync;
  - materials `mc_<id>` (color) and `mi_<id>` (ID).
- **Actions:**
  - one `bpy.types.Action` per animation, with custom props `squarel_fps`, `squarel_loop`, `squarel_length`;
  - rotation keys on `pose.bones["<id>"].rotation_euler` index 2 (radians), with Bezier interpolation;
  - bob keys on `pose.bones["root"].location` index 1 (the root's local Y is world up), with constant interpolation. Set `context.preferences.edit.keyframe_new_interpolation_type` around the inserts instead of touching F-curves;
  - `key_hash` = sha1 over sorted `(data_path, index, round(frame, 3), round(value, 5))` of every key;
  - `read_back` returns:
    - joints as bone `head_local` → canvas coords, rounded;
    - every action whose name does not start with `_`. Actions without squarel props default to `fps = scene.render.fps` (12), `loop = False`, `length = int(frame_range[1]) + 1`.
- **Render:**
  - per action: assign it, set `scene.render.fps`;
  - for `f` in `0 … length−1`: `frame_set(f)`, compute the sockets, render the color pass to `<name>/<f:03>-c.png`;
  - then swap every plane to its `mi_` material, loop again for `-i.png`, and swap back;
  - socket position = `arm.matrix_world @ pb.matrix @ pb.bone.matrix_local.inverted() @ rest_world(at)`, written as canvas coords rounded to 0.1.
- **`export_motion`:** returns `{fps, length, loop, keys}`:
  - keys sit at the union of keyframe frames, sorted;
  - `rot` lists only the bones keyed at that frame, in degrees rounded to 0.01;
  - `bob` comes from root location keys;
  - for loops, a closing key at `length` is dropped.

- [ ] **Step 1: Write the failing tests** (skipped without Blender):
  - **rest pose:** the knight with action `still` (length 1, key 0 all zeros), composed from real Blender, equals the fake runner's output for the same job pixel for pixel. This checks coordinates, depth and textures;
  - **sign:** a key with `arm_f_upper: 90` puts the `grip` socket left of the `arm_f_upper` joint (`x < joint.x − 3`);
  - **bob:** `bob: -1` moves the opaque bbox down by exactly 1 compared with rest;
  - **read-back:** joints equal `prepareRig(knight).joints`, and the action list holds the fixture names with 40-char `keyHash`;
  - **determinism:** the same job twice gives byte-identical `-c.png` files;
  - **unicode:** the same job with `outDir` and `blendOut` under a temp folder named `Dự án thử` succeeds;
  - **export round trip:** `setActions` with fixture `run`, then `exportMotion`, gives the same `f` set (minus the closing key) and angles within 0.01.
- [ ] **Step 2: Run** `pnpm blender:test`. Expected: FAIL (scripts missing). Without Blender the suite is SKIPPED: say so in the task report.
- [ ] **Step 3: Implement** the Python modules as decided above.
- [ ] **Step 4: Run** `pnpm blender:test`. Expected: PASS on a machine with Blender (record the Blender version and seconds per test).
- [ ] **Step 5: Commit** `feat(rig): Blender job package (build, actions, render, export)`.

---

### Task 9: Pipeline, `rig_create`, `rig_render`, `.gitignore`

**Files:**
- Create: `src/tools/rig-pipeline.ts`, `src/tools/rig.ts`
- Modify: `src/tools/registry.ts:13-23` (spread `rigTools`)
- Modify: `src/store/workspace.ts:24-32` (`ART_GITIGNORE`), `src/store/store.ts:161-168` (append missing lines to an existing `.gitignore`)
- Test: `test/rig-tools.test.ts`, `test/store.test.ts:130-140`

**Interfaces:**
- Consumes: everything above; `artSlug`, `artStore`, `preview` (`src/tools/common.ts`); `Store.createProject/readHead/withHead/projectPath/writeProjectFile`; `ensureColor`, `addLayer`, `normalizeCels`, `getCel`, `celKey`.
- Produces:
  ```ts
  function readRigSpec(ctx: ToolContext, slug: string): Promise<RigSpec | undefined>
  function writeRigSpec(ctx: ToolContext, slug: string, spec: RigSpec): Promise<void>
  function rigRunner(ctx: ToolContext): RigRunner // ToolError('UNAVAILABLE', 'Blender not found: install Blender 4.2 or newer, or set BLENDER_PATH')
  function runRigJob(ctx: ToolContext, slug: string, job: Omit<RigJob, 'schema' | 'blendOut'>, o: { save: boolean; fresh?: boolean }): Promise<RigJobResult>
  interface RenderReport { versionId: string; animations: { name: string; frames: number; ms: number }[]; outlineGaps: number; clippedFrames: number; blinkPixels: number; orphanPixels: number; droppedTouchUps?: { frames: string[]; version: string }; warnings: string[] }
  function renderAndCommit(ctx: ToolContext, spec: RigSpec, prepared: PreparedRig, result: RigJobResult, outDir: string): Promise<RenderReport | undefined> // undefined when there is nothing to render
  function formatReport(spriteSlug: string, r: RenderReport): string
  export const rigTools: ToolDef[] // rig_create, rig_render here; Task 10 adds the rest
  ```

Rules:
- **`runRigJob`:**
  - writes the part PNGs (peeled indices → RGBA via palette) into `rig/renders/<job id>/parts/`;
  - passes `rig/rig.blend` as `blend` unless `fresh`;
  - sets `blendOut` to `rig/.rig.blend.tmp`;
  - on success with `save`: copies the old `rig.blend` to `history/` (prunes to 20), then renames the tmp file over `rig.blend`;
  - on failure: deletes the tmp file and the job dir, leaves `rig.blend` untouched, and throws `ToolError('PROVIDER', <message>)`.
- **`renderAndCommit`** (for each action in `result.renders`):
  - composes frames with `composeRigFrame`;
  - `durationMs = Math.round(1000 / fps)`;
  - root motion `[rootMotionPerFrame × speed, 0]` when the animation's motion has one;
  - then `dedupeFrames`.
  - **Sprite art:**
    - created with `createProject({ slug: spec.sprites, name: spec.sprites, doc: createDoc({ width: canvas, height: canvas, purpose: 'game' }), source: 'blender' })` when missing;
    - then `withHead(spec.sprites, 'blender', 'render: <names>', fn)`;
    - **palette:** `ensureColor` for every parts palette color used;
    - **frames:** ids `r-<name>-<i>`; existing frames with the same id are kept, frames not in the new set are removed, and when any non-`render` layer has non-empty cels on a removed frame, report it with the pre-commit head version;
    - **layers:** the `render` layer is created at the bottom (`locked: true`) when missing, and its cels are replaced; `normalizeCels` runs afterwards;
    - **meta:** `meta.tags` gets one tag per animation (`from`/`to` indexes); `meta.rig = { parts, pivot, sockets: by frame id, rootMotion }`.
  - Finally deletes `outDir`.
- **`formatReport`** output, for example:
  ```
  Rendered knight-sprites v000004: run 8 frames (640 ms), attack 9 frames (890 ms). Outline gaps 0, clipped frames 0, blink 888, orphan 98.
  ```
  Each warning goes on its own `Warning:` line. A drop adds: `Touch-ups on removed frames r-attack-9 are in version v000003 (restore_version).`
- **`rig_create`:**
  - input `{ art?: string, mannequin?: { height: 32 | 48 | 64, name?: string }, template?: string = 'humanoid-side', rebuild?: boolean }`;
  - with `mannequin`, create a new parts art (default name `character`); otherwise use `artSlug(ctx, art)`;
  - if a spec already exists and `rebuild` is not set → `CONFLICT` ("rig exists: use rig_render, or rebuild: true");
  - derive far-side layers when missing (a commit on the parts art, source `ctx.source`, label `rig: add far-side limbs`);
  - `prepareRig` errors → `INVALID`;
  - the sprites slug is `<parts>-sprites`; an existing art without `meta.rig.parts === parts` → `CONFLICT`;
  - runs `runRigJob(…, { save: true, fresh: true })` with parts and sockets;
  - writes the spec with `partsVersion` = parts head;
  - text: `Rig ready for <parts> (<template>, <n> parts, canvas <c>×<c>). Sprites: <sprites>. Add motions with rig_animate; list them with rig_motions.` plus warnings.
- **`rig_render`:**
  - input `{ art?: string, preview?: number = 0 }`;
  - no spec → `NOT_FOUND` ("no rig for <art>: run rig_create");
  - `prepareRig(head, T, { offset, canvas, joints: spec.joints })`;
  - includes `parts` in the job only when the parts head ≠ `spec.partsVersion`;
  - renders every action;
  - syncs the spec from `result`:
    - joints;
    - for each action: an unknown one is added as `{ name, motion: null, edited: true }`; a missing one is removed; when the `keyHash` differs from the stored one, set `edited: true` and store the new hash;
    - `partsVersion`;
  - when there are no actions, the text is `Nothing to render: add a motion with rig_animate.` and nothing is committed;
  - with `preview > 0`, one image: the sprite sheet of all frames, longest side ≤ `preview`.
- **`.gitignore`:**
  - `ART_GITIGNORE` gains `*/rig/history/` and `*/rig/renders/`;
  - `Store.init` creates the file as today, or appends every missing line to an existing one (keeps user lines, no duplicates);
  - update `test/store.test.ts` accordingly.

- [ ] **Step 1: Write the failing tests** (fake runner, `createToolContext({ …, rig: createFakeRigRunner() })`):
  - `rig_create { mannequin: { height: 48 } }` creates `character` and `character-sprites`, `rig/rig.json` parses with `RigSpecSchema`, `rig/rig.blend` exists, and the fake job got 10 parts and exactly one socket, `grip` (the mannequin has no weapon, so no `tip`);
  - knight without `*_b_*` layers → the parts art gains 4 layers in a new version, and the text mentions far-side;
  - second `rig_create` → `CONFLICT`; `rebuild: true` → `rig/history/` has 1 file;
  - a layer named `Torso ` passes; no torso → `INVALID` with `torso` in the message;
  - `rig: null` → `UNAVAILABLE`;
  - `failWith: 'boom'` → `PROVIDER`, `rig.blend` bytes unchanged, sprites head unchanged;
  - `rig_render` with no animations → `Nothing to render`;
  - store: an existing `.gitignore` with `foo` keeps `foo` and gains every `ART_GITIGNORE` line exactly once.
- [ ] **Step 2: Run** `pnpm vitest run test/rig-tools.test.ts test/store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the pipeline, the two tools, the registry entry and the `.gitignore` change.
- [ ] **Step 4: Run** the tests, then `pnpm check`. Expected: PASS (`test/docs.test.ts` fails until `pnpm docs:tools` runs; run it and include `docs/tools.md`).
- [ ] **Step 5: Commit** `feat(rig): rig_create and rig_render with safe rig.blend writes`.

---

### Task 10: `rig_animate`, `rig_motions`, `rig_templates`

**Files:**
- Modify: `src/tools/rig.ts`, `docs/tools.md` (regenerated)
- Test: `test/rig-tools.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 4 and 9.
- Produces:
  - `rig_templates {}`. Text per template: `<id>: <name>. Layers: <required…> (optional: …). Generated if missing: <farSide…>.`
  - `rig_motions { template?: string, art?: string }`. Lists reviewed library motions plus the motions in `<art>/rig/motions/`. Line format: `<id>: <description> (<length> frames @<fps> fps<, loop>)`.
  - `rig_animate { art?, add?: { motion, name?, speed?, amplitude? }[], remove?: string[], set?: { name, speed?, amplitude? }[], overwrite?: boolean, preview?: number = 0 }`.

Rules for `rig_animate`:
- Needs at least one of `add`, `remove`, `set`, otherwise `INVALID`.
- `add` names default to the motion id; a name already in use → `CONFLICT`.
- Motions resolve via `findMotion(template, id, [<art>/rig/motions])`. A library draft (no `reviewed`) → `INVALID` with `motion <id> is a draft: review it with pnpm rig:preview <id>`.
- `set` on an animation with `edited: true` and no `overwrite` → `CONFLICT` mentioning `overwrite: true`.
- `remove` of an unknown name → `NOT_FOUND`.
- One job: `setActions`, `removeActions`, render all, and `parts` when the parts changed.
- Then the spec sync from Task 9. The `keyHash` of actions written by this call is stored, and their `edited` is reset to `false`.
- The text is `formatReport`.

- [ ] **Step 1: Write the failing tests** (the fixture motions are copied into `<knight>/rig/motions/`):
  - add `run` + `attack` → the sprites have tags `run` (0–7) and `attack`, every frame lasts 83 ms or a sum of them, the `render` layer is locked, `meta.rig.sockets['r-run-0']` has `grip` and `tip`, and the text contains `Outline gaps 0`;
  - a sprite layer `touch` with pixels on `r-run-0` survives `rig_render`, pixels intact;
  - `remove: ['attack']` after `attack` had a touch-up → frames gone, and the text names the version with `restore_version`;
  - `actionsOverride` changing run's hash → `set: [{ name: 'run', speed: 1.5 }]` gives `CONFLICT`; with `overwrite: true` it passes;
  - an extra action `wave` in the result → the spec gains `{ name: 'wave', motion: null, edited: true }`;
  - drawing a pixel in the parts art's `head`, then `rig_render` → the job includes `parts`, `partsVersion` updates, joints are unchanged;
  - a library draft → `INVALID`;
  - `rig_motions` hides drafts and lists project motions;
  - `rig_templates` text contains `humanoid-side` and `arm_f_upper`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** the three tools and regenerate `docs/tools.md` with `pnpm docs:tools`.
- [ ] **Step 4: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rig): rig_animate, rig_motions, rig_templates`.

---

### Task 11: Sprite sheet JSON carries pivot, sockets and root motion

**Files:**
- Modify: `src/core/export.ts:349-398` (`spriteSheet`)
- Test: the existing export test file (or `test/export-rig.test.ts`)

**Interfaces:**
- Consumes: `DocMeta.rig` (Task 1).
- Produces: when `doc.meta.rig` exists, the sprite sheet JSON gains:
  - `meta.pivot = { x: pivot[0] × scale, y: pivot[1] × scale }`;
  - per frame, when present: `sockets = { name: { x, y } }` scaled by `scale`;
  - per frame, when present: `rootMotion = { dx, dy }` scaled by `scale`.

  Nothing else changes.

- [ ] **Step 1: Write the failing tests:**
  - a doc without `meta.rig` → JSON deep-equals today's output;
  - with `meta.rig` and scale 2 → `meta.pivot` is `{ x: 72, y: 102 }` for pivot `[36, 51]`;
  - frame 0 sockets are doubled;
  - a frame with no socket entry has no `sockets` key.
- [ ] **Step 2: Run** the test. Expected: FAIL.
- [ ] **Step 3: Implement** in `spriteSheet`.
- [ ] **Step 4: Run** the test and `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(export): sprite sheet JSON includes rig pivot, sockets, root motion`.

---

### Task 12: End-to-end with real Blender, and docs

**Files:**
- Modify: `test/rig-blender.test.ts` (add the tools suite)
- Modify: `docs/architecture.md:62-89` (add a `src/rig` row: Node, spawns Blender, imports `shared`; used by `tools`)
- Create: `docs/blender.md`
- Modify: `CHANGELOG.md` (`[Unreleased]` → Added)

`docs/blender.md` covers, in Vietnamese like the other docs:
- requirements (Blender ≥ 4.2, `BLENDER_PATH`);
- what the tools do;
- the render settings;
- the motion review loop (Task 13);
- where the files live.

- [ ] **Step 1: Write the failing tests** (skipped without Blender, real runner, project folder under a temp dir named `Dự án e2e`):
  - `rig_create` on the knight, then `rig_animate add [run, attack]` (fixtures in `rig/motions`);
  - every frame's `frameStats` gives `outlineGaps === 0` and `clipped === false`;
  - `run` has 8 frames;
  - `rig_render` twice → the `render` layer cels are identical between the two versions;
  - each tool call finishes in under 20 s;
  - `export { preset: 'game-spritesheet' }` JSON has `meta.pivot` and `frames[0].sockets.grip`.
- [ ] **Step 2: Run** `pnpm blender:test`. Expected: FAIL until the suite is wired, then PASS.
- [ ] **Step 3: Write the docs and the CHANGELOG entry.**
- [ ] **Step 4: Run** `pnpm check && pnpm blender:test`. Expected: PASS (state SKIPPED if no Blender).
- [ ] **Step 5: Commit** `test(rig): end-to-end with Blender; docs`.

---

### Task 13: Motion review scripts

**Files:**
- Create: `scripts/rig-preview.ts`, `scripts/rig-export-motion.ts`
- Modify: `package.json` scripts: `"rig:preview": "node scripts/rig-preview.ts"`, `"rig:export-motion": "node scripts/rig-export-motion.ts"`
- Test: `test/rig-scripts.test.ts` (logic with the fake runner; the real path is covered by Task 8's round trip)

**Interfaces:**
- Consumes: `runTool`, `createToolContext`, `knightDoc`, `findMotion`, `mergeExportedMotion`, the runner.
- Produces:
  - `previewMotion(motionId: string, o: { dataDir: string; speed?: number; amplitude?: number; rig?: RigRunner }): Promise<{ gif: string; sheet: string; blend: string; report: string }>` exported from `scripts/rig-preview.ts`;
  - `exportMotion(blend: string, action: string, motionId: string, o?: { rig?: RigRunner; template?: string }): Promise<string>`, which returns the written path.

Rules:
- **Preview:**
  - the workspace is `<DATA_DIR>/rig-preview/project` (`.squarel/project.json` with id `rig-preview`, recreated every run);
  - creates art `knight` from `knightDoc()`;
  - copies the library motion file (drafts allowed) into `knight/rig/motions/`;
  - runs `rig_create`, then `rig_animate add [{ motion, speed, amplitude }]`;
  - exports `game-gif` at scale 4 and `game-spritesheet` at scale 3;
  - prints the GIF, sheet and `rig.blend` paths, then the report, then `Edit in Blender, save, then: pnpm rig:export-motion <blend> <action> <id>`.
- **Export:**
  - runs a job with `exportMotion` on the blend;
  - merges with `mergeExportedMotion` into `assets/rig/motions/<template>/<id>.json`, which drops `reviewed`;
  - prints `Saved <path>. Preview again with pnpm rig:preview <id>.`

- [ ] **Step 1: Write the failing tests** (fake runner):
  - `previewMotion('run')` with a fixture copied as a draft returns existing `gif`, `sheet` and `blend` files, and the report mentions `run`;
  - `exportMotion` with a fake runner returning `{ fps: 12, length: 8, keys }` writes a file that parses with `MotionSchema` and has no `reviewed`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** both scripts; the CLI entry parses `process.argv`.
- [ ] **Step 4: Run** the tests, then manually `pnpm rig:preview run` with Blender. Expected: files written, report shows `Outline gaps 0`.
- [ ] **Step 5: Commit** `feat(rig): rig:preview and rig:export-motion for motion review`.

---

### Task 14: The six library motions, drafted by Claude and reviewed by the owner

**Files:**
- Create: `assets/rig/motions/humanoid-side/{idle,walk,run,jump,attack-slash,hurt}.json`

This task has a human gate: the owner reviews every motion.

Draft targets (pose to pose; each key's `note` says what the pose is for):

| id | loop | fps | length | Shape |
|---|---|---|---|---|
| `idle` | yes | 8 | 6 | Breathing: torso ±2°, bob 0/−1, arms sway 3° |
| `walk` | yes | 10 | 8 | Contact, down, pass, up × 2; arms opposite legs; bob −1 on down |
| `run` | yes | 12 | 8 | Start from the spike run; lean 10–12°; bob pattern 0, −1, 0, 1 |
| `jump` | no | 12 | 10 | Crouch (bob −2), launch, rise, apex hold 2 frames, fall, land (bob −2), recover |
| `attack-slash` | no | 12 | 10 | Start from the spike chop; anticipation hold, fast swing (≤ 2 frames), follow-through, recover |
| `hurt` | no | 12 | 5 | Snap back (torso −15°, head +10°), hold, recover |

- [ ] **Step 1:** Draft all six files. `pnpm vitest run test/rig-assets.test.ts` passes (schema).
- [ ] **Step 2:** For each motion, `pnpm rig:preview <id>`, send the GIF to the owner, and iterate:
  - the owner either comments (Claude edits the numbers), or edits `rig.blend` in Blender and runs `pnpm rig:export-motion`.
  - Stop when the owner approves that motion.
- [ ] **Step 3:** On each approval, set `"reviewed": "<YYYY-MM-DD>"` in that file.
- [ ] **Step 4:** Run `pnpm check` and `pnpm blender:test`. Expected: PASS; `rig_motions` lists six motions.
- [ ] **Step 5: Commit** `feat(rig): six reviewed humanoid-side motions`.

---

## M1 done when (spec §7)

- The knight passes `pnpm blender:test`.
- The owner has approved all six motions.
- A sprite sheet and its JSON exported from `knight-sprites` open in Aseprite, via the existing `open_in_editor` on the sprites art.

## Not in M1 (later milestones of the spec)

- Spec §6.4 fields `order` (z-swaps) and `events`.
- Hitboxes as slices, and normal maps.
- The Blender add-on, bridge messages `rig.*` and `rig_open` (M2).
- The launcher manifest and schema 2 (M3).
- `rig_split` (M4).
