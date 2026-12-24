import { expect, test } from '@playwright/test'

test('fails on purpose', async ({ page }) => {
  await page.goto('/')
  expect(1).toBe(2)
})
