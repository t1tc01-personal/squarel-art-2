import { type ElectronApplication, expect, type Page, test } from '@playwright/test'
import { launchIsolated } from './launch'

const rail = (page: Page) => page.getByRole('navigation', { name: 'Điều hướng chính' })
const content = (page: Page) => page.getByRole('main')

interface Sink {
  bridgeTools: { name: string; input: Record<string, unknown>; ref?: string }[]
  opened: string[]
  folders: string[]
  clipboard: string[]
}
const sink = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { __squarelTest: Sink }).__squarelTest)

async function open(fake: string) {
  const r = await launchIsolated({ fake })
  const page = await r.app.firstWindow()
  await expect(rail(page)).toBeVisible()
  return { ...r, page }
}

test.describe('Blender tab', () => {
  test('shows version, rigs and the last render, without an updates tab', async () => {
    const { page, close } = await open('fixtures/rig-project')
    try {
      await rail(page).getByRole('button', { name: 'Blender' }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Blender' })).toBeVisible()
      const tabs = page.getByRole('tablist', { name: 'Mục của Blender' })
      await expect(tabs.getByRole('tab')).toHaveText(['Tổng quan', 'Health', 'Cài đặt'])
      await expect(content(page).getByTestId('card-blender-version')).toContainText('Blender 4.5.1')
      await expect(content(page).getByTestId('card-blender-rigs')).toContainText('1 rig · 2 chuyển động')
      await expect(content(page).getByTestId('card-blender-render')).toContainText('0 lỗ viền')
      await expect(content(page).getByRole('button', { name: 'Mở Blender' })).toBeVisible()
    } finally {
      await close()
    }
  })
})
