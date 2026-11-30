import { type RigTemplate, rootOf } from '../../shared/rig.ts'

export const TEMPLATE_ID = /^[a-z0-9][a-z0-9-]{0,47}$/

/** What is wrong with a skeleton beyond its schema: names, parents, cycles, root, references. */
export function checkTemplate(t: RigTemplate): string[] {
  const errors: string[] = []
  if (!TEMPLATE_ID.test(t.id)) errors.push(`id "${t.id}": lowercase letters, digits and "-" only`)
  const ids = new Set<string>()
  for (const p of t.parts) {
    if (ids.has(p.id)) errors.push(`part "${p.id}" is listed twice`)
    ids.add(p.id)
  }
  const parentOf = new Map(t.parts.map((p) => [p.id, p.parent]))
  for (const p of t.parts) {
    if (p.parent !== null && !ids.has(p.parent))
      errors.push(`part "${p.id}": parent "${p.parent}" is not a part`)
    if (p.farSideOf && !ids.has(p.farSideOf))
      errors.push(`part "${p.id}": farSideOf "${p.farSideOf}" is not a part`)
    const seen = new Set<string>([p.id])
    for (let up = p.parent; up; up = parentOf.get(up) ?? null) {
      if (seen.has(up)) {
        errors.push(`part "${p.id}": its parents form a loop`)
        break
      }
      seen.add(up)
    }
  }
  const root = rootOf(t)
  const r = t.parts.find((p) => p.id === root)
  if (!r) errors.push(`root "${root}" is not a part (set "root" to the body part everything hangs from)`)
  else if (r.parent !== null) errors.push(`root "${root}" must have parent null`)
  else if (r.static) errors.push(`root "${root}" cannot be static`)
  for (const id of Object.keys(t.limits ?? {})) if (!ids.has(id)) errors.push(`limits: "${id}" is not a part`)
  return errors
}
