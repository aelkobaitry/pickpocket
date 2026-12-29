import { expect } from '@playwright/test'
import { createRoom, screenshot, test } from './support.ts'

// These flows join and leave, but only on the local server.
test('create, reconnect after a reload, a taken nickname, then leave', async ({
  page,
  another,
}, testInfo) => {
  const nickname = `Fox ${testInfo.project.name}`.slice(0, 16)
  const other = `Owl ${testInfo.project.name}`.slice(0, 16)

  await page.goto('/')
  const box = page.getByRole('textbox', { name: 'Your nickname' })
  const none = page.getByRole('heading', { name: 'No public rooms yet' })
  await expect(none).toBeVisible()
  await screenshot(page, testInfo, 'rooms-empty')

  await box.fill(nickname)
  await createRoom(page)
  await expect(page.getByText(`You’re seated as ${nickname}.`)).toBeVisible()
  await screenshot(page, testInfo, 'rooms-in')

  await page.reload()
  await expect(page.getByText(`You’re seated as ${nickname}.`)).toBeVisible()
  await expect(box).toHaveCount(0)

  const second = await another()
  await second.goto('/')
  const row = second.getByRole('button', {
    name: `Join ${nickname}’s room, host ${nickname}, 1 of 6 seats taken`,
  })
  await expect(row).toBeVisible()
  await screenshot(second, testInfo, 'rooms-one')

  await second.getByRole('textbox', { name: 'Your nickname' }).fill(nickname.toUpperCase())
  await row.click()
  const dialog = second.getByRole('dialog', { name: 'Pick another nickname' })
  await expect(dialog).toContainText(
    `Someone in ${nickname}’s room is already called ${nickname.toUpperCase()}.`,
  )
  const again = dialog.getByRole('textbox', { name: 'Your nickname' })
  await expect(again).toBeFocused()
  await screenshot(second, testInfo, 'rooms-taken')
  await second.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  await row.click()
  await again.fill(other)
  await again.press('Enter')
  await expect(second.getByText(`You’re seated as ${other}.`)).toBeVisible()

  // The room outlives whoever made it, and closes with its last player.
  await page.getByRole('button', { name: 'Leave' }).click()
  await expect(box).toHaveValue(nickname)
  await expect(
    page.getByRole('button', { name: `Join ${nickname}’s room, host ${other}, 1 of 6` }),
  ).toBeVisible()
  await second.getByRole('button', { name: 'Leave' }).click()
  await expect(second.getByRole('heading', { name: 'No public rooms yet' })).toBeVisible()
  await expect(none).toBeVisible({ timeout: 15_000 })
})
