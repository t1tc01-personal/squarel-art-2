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

test.describe('art detail page', () => {
  test('lists animations with their source; a row plays in the player; Blender is "Chưa cài"', async () => {
    const { page, close } = await open('fixtures/rig-noblender')
    try {
      const card = await openProject(page)
      await card.getByRole('button', { name: 'Xem Hiệp sĩ' }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Hiệp sĩ' })).toBeVisible()
      const list = content(page).getByRole('region', { name: 'Chuyển động' })
      await expect(list.getByRole('heading')).toHaveText('Chuyển động · 2')
      await expect(list.getByRole('listitem', { name: 'walk' })).toContainText('AI · đi bộ chậm rãi')
      await expect(list.getByRole('listitem', { name: 'jump' })).toContainText('Sửa trong Blender')
      const player = content(page).getByTestId('anim-player')
      await expect(player).toContainText('walk')
      await list.getByRole('button', { name: 'Xem jump' }).click()
      await expect(player).toContainText('jump')
      await list.getByRole('button', { name: 'Mở menu của jump' }).click()
      const blender = page.getByRole('menuitem', { name: /Mở bằng Blender/ })
      await expect(blender).toHaveAttribute('aria-disabled', 'true')
      await expect(blender).toContainText('Chưa cài')
      await expect(content(page).getByText('Đang mở trong Blender')).toHaveCount(0)
    } finally {
      await close()
    }
  })

  test('with Blender open on the rig: pill, last render, and the row menu opens Blender on that animation', async () => {
    const { app, page, close } = await open('fixtures/rig-project')
    try {
      const card = await openProject(page)
      await card.getByRole('button', { name: 'Xem Hiệp sĩ' }).click()
      await expect(content(page).getByText('Đang mở trong Blender · tự render khi lưu')).toBeVisible()
      await expect(content(page).getByTestId('card-last-render')).toContainText('v000015')
      await expect(content(page).getByTestId('card-last-render')).toContainText(
        'jump: frame 1 chạm mép khung',
      )
      const list = content(page).getByRole('region', { name: 'Chuyển động' })
      await list.getByRole('listitem', { name: 'jump' }).click({ button: 'right' })
      await page.getByRole('menuitem', { name: /Mở bằng Blender/ }).click()
      await expect
        .poll(async () => (await sink(app)).bridgeTools.at(-1))
        .toEqual({ name: 'rig_open', input: { animation: 'jump' }, ref: 'game-dungeon/knight' })
    } finally {
      await close()
    }
  })
})

test.describe('previews that load late or are broken', () => {
  test('the player draws even when the page is opened from the keyboard (no hover first)', async () => {
    const { page, close } = await open('fixtures/rig-noblender')
    try {
      const card = await openProject(page)
      await page.mouse.move(2, 2)
      await card.getByRole('button', { name: 'Xem Hiệp sĩ' }).focus()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('heading', { level: 1, name: 'Hiệp sĩ' })).toBeVisible()
      await expect
        .poll(() =>
          page.evaluate(() => {
            const c = document.querySelector<HTMLCanvasElement>('[data-testid="anim-player"] canvas')
            const g = c?.getContext('2d')
            if (!c || !g) return 0
            const px = g.getImageData(0, 0, c.width, c.height).data
            let n = 0
            for (let i = 3; i < px.length; i += 4) if (px[i] > 0) n++
            return n
          }),
        )
        .toBeGreaterThan(0)
    } finally {
      await close()
    }
  })

  test('a broken preview.png never blanks the window', async () => {
    const { page, close } = await open('fixtures/rig-broken')
    try {
      const card = await openProject(page)
      await card.hover()
      await page.waitForTimeout(300)
      await page.mouse.move(2, 2)
      await card.hover()
      await page.waitForTimeout(300)
      await expect(rail(page)).toBeVisible()
      await card.getByRole('button', { name: 'Xem Hiệp sĩ' }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Hiệp sĩ' })).toBeVisible()
      await page.waitForTimeout(300)
      await expect(rail(page)).toBeVisible()
    } finally {
      await close()
    }
  })
})

test.describe('Blender save toast', () => {
  test('shows "đang render…" when Blender saves, then "Xong · version · N chuyển động"', async () => {
    const { app, page, close } = await open('fixtures/rig-project')
    try {
      await app.evaluate(() =>
        (globalThis as unknown as { __squarelTest: { rigEvent(e: unknown): void } }).__squarelTest.rigEvent({
          type: 'rendering',
          ref: 'game-dungeon/knight',
        }),
      )
      await expect(page.getByText('Blender vừa lưu rig · đang render…')).toBeVisible()
      await app.evaluate(() =>
        (globalThis as unknown as { __squarelTest: { rigEvent(e: unknown): void } }).__squarelTest.rigEvent({
          type: 'rendered',
          ref: 'game-dungeon/knight',
          ok: true,
          text: 'Rendered knight-sprites v000016: walk 4 frames (332 ms), jump 2 frames (200 ms). Outline gaps 0, clipped frames 0, blink 3, orphan 1.',
        }),
      )
      await expect(page.getByText('Xong · v000016 · 2 chuyển động')).toBeVisible()
      await expect(page.getByText('Blender vừa lưu rig · đang render…')).toHaveCount(0)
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
