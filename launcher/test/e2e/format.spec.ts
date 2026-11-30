import { expect, type Page, test } from '@playwright/test'
import { launchIsolated } from './launch'

const rail = (page: Page) => page.getByRole('navigation', { name: 'Điều hướng chính' })
const content = (page: Page) => page.getByRole('main')

async function open(fake: string) {
  const r = await launchIsolated({ fake })
  const page = await r.app.firstWindow()
  await expect(rail(page)).toBeVisible()
  await rail(page).getByRole('button', { name: 'Dự án' }).click()
  await content(page)
    .getByRole('listitem', { name: 'Game dungeon' })
    .getByRole('button', { name: 'Chi tiết' })
    .click()
  return { ...r, page }
}

test.describe('art or project saved by a newer Squarel', () => {
  test('the art card says which Squarel it needs, its editors are off, its folder still opens', async () => {
    const { page, close } = await open('fixtures/format-lock')
    try {
      const card = content(page).getByRole('listitem', { name: 'Hiệp sĩ', exact: true })
      await expect(card).toContainText('Cần Squarel ≥ 9.0.0')
      await expect(content(page).getByRole('listitem', { name: 'Táo' })).not.toContainText('Cần Squarel')
      await card.click({ button: 'right' })
      const menu = page.getByRole('menu')
      for (const name of [/Mở bằng Aseprite/, /Mở bằng Blender/]) {
        const item = menu.getByRole('menuitem', { name })
        await expect(item).toHaveAttribute('aria-disabled', 'true')
        await expect(item).toContainText('Cần Squarel ≥ 9.0.0')
      }
      await expect(menu.getByRole('menuitem', { name: /Hiện trong thư mục/ })).toBeEnabled()
      await page.keyboard.press('Escape')

      await card.getByRole('button', { name: 'Xem Hiệp sĩ' }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Hiệp sĩ' })).toBeVisible()
      await expect(content(page).getByRole('status').filter({ hasText: 'Squarel mới hơn' })).toHaveText(
        'Cần Squarel ≥ 9.0.0Art này được lưu bởi Squarel mới hơn (≥ 9.0.0). Cập nhật Squarel để sửa; vẫn xem và xuất được.',
      )
      await expect(content(page).getByRole('button', { name: 'Mở bằng Aseprite' })).toBeDisabled()
      await expect(content(page).getByRole('button', { name: 'Mở bằng Blender' })).toBeDisabled()
    } finally {
      await close()
    }
  })

  test('a project saved by a newer Squarel shows a banner and keeps its settings as they are', async () => {
    const { page, close } = await open('fixtures/format-lock-project')
    try {
      await expect(content(page).getByRole('status').filter({ hasText: 'Squarel mới hơn' })).toHaveText(
        'Cần Squarel ≥ 9.0.0Dự án này được lưu bởi Squarel mới hơn (≥ 9.0.0). Cập nhật Squarel để đổi cài đặt; art vẫn xem và xuất được.',
      )
      await expect(content(page).getByRole('listitem', { name: 'Táo' })).toContainText('Cần Squarel ≥ 9.0.0')
      const tabs = content(page).getByRole('tablist', { name: 'Mục của Game dungeon' })
      await tabs.getByRole('tab', { name: 'Cài đặt' }).click()
      await expect(content(page).getByRole('button', { name: 'Lưu', exact: true })).toBeDisabled()
      await tabs.getByRole('tab', { name: 'Brief' }).click()
      await content(page).getByLabel('Mô tả').fill('Mô tả mới')
      await expect(content(page).getByRole('button', { name: 'Lưu', exact: true })).toBeDisabled()
    } finally {
      await close()
    }
  })
})
