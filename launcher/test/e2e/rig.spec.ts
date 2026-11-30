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

async function openProject(page: Page) {
  await rail(page).getByRole('button', { name: 'Dự án' }).click()
  await content(page)
    .getByRole('listitem', { name: 'Game dungeon' })
    .getByRole('button', { name: 'Chi tiết' })
    .click()
  return content(page).getByRole('listitem', { name: 'Hiệp sĩ', exact: true })
}

test.describe('art cards: rig badge and right-click menu', () => {
  test('right-click shows Aseprite enabled and Blender "Chưa cài"; Escape closes back to the card', async () => {
    const { app, page, close } = await open('fixtures/rig-noblender')
    try {
      const card = await openProject(page)
      await expect(card).toContainText('Rig · 2 chuyển động')
      await card.click({ button: 'right' })
      const menu = page.getByRole('menu')
      await expect(menu.getByRole('menuitem', { name: /Mở bằng Aseprite/ })).toBeEnabled()
      const blender = menu.getByRole('menuitem', { name: /Mở bằng Blender/ })
      await expect(blender).toHaveAttribute('aria-disabled', 'true')
      await expect(blender).toContainText('Chưa cài')
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(card.locator(':focus')).toHaveCount(1)

      await page.keyboard.press('Shift+F10')
      await expect(page.getByRole('menu')).toBeVisible()
      await page.getByRole('menuitem', { name: /Mở bằng Aseprite/ }).click()
      await expect
        .poll(async () => (await sink(app)).bridgeTools.at(-1))
        .toMatchObject({ name: 'open_in_editor', ref: 'game-dungeon/knight' })
    } finally {
      await close()
    }
  })

  test('an art without a rig has no badge and Blender is off with "Chưa có rig"', async () => {
    const { page, close } = await open('fixtures/rig-project')
    try {
      await openProject(page)
      const apple = content(page).getByRole('listitem', { name: 'Táo' })
      await expect(apple).not.toContainText('Rig ·')
      await apple.getByRole('button', { name: 'Mở menu của Táo' }).click()
      const blender = page.getByRole('menuitem', { name: /Mở bằng Blender/ })
      await expect(blender).toBeDisabled()
      await expect(blender).toContainText('Chưa có rig')
    } finally {
      await close()
    }
  })
})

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
