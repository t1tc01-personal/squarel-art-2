// Screenshots of the rig & Blender screens for a visual check against Figma section 7 (not a test of behavior).
// Run: pnpm e2e test/e2e/rig-shots.spec.ts (writes to ../.superpowers/sdd/2026-11-30-launcher-blender/shots).
import { resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { launchIsolated } from './launch'

const SHOTS = resolve(process.cwd(), '..', '.superpowers/sdd/2026-11-30-launcher-blender/shots')
const rail = (page: Page) => page.getByRole('navigation', { name: 'Điều hướng chính' })
const content = (page: Page) => page.getByRole('main')

test.skip(!process.env.RIG_SHOTS, 'set RIG_SHOTS=1 to take screenshots')

test('rig & Blender screens', async () => {
  const { app, close } = await launchIsolated({ fake: 'fixtures/rig-project' })
  const page = await app.firstWindow()
  try {
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(rail(page)).toBeVisible()
    await rail(page).getByRole('button', { name: 'Blender' }).click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${SHOTS}/blender-tab.png` })
    await rail(page).getByRole('button', { name: 'Dự án' }).click()
    await content(page)
      .getByRole('listitem', { name: 'Game dungeon' })
      .getByRole('button', { name: 'Chi tiết' })
      .click()
    const card = content(page).getByRole('listitem', { name: 'Hiệp sĩ', exact: true })
    await card.hover()
    await page.waitForTimeout(400)
    await card.click({ button: 'right' })
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${SHOTS}/project-menu.png` })
    await page.keyboard.press('Escape')
    await card.getByRole('button', { name: 'Xem Hiệp sĩ' }).click()
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${SHOTS}/art-detail.png` })
  } finally {
    await close()
  }
})
