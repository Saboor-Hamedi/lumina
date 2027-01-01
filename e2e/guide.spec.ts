import { test, expect } from '@playwright/test'
import { openApp } from './helpers'

test.describe('interactive guide', () => {
  test('walks through steps with Next and closes with Escape', async ({ page }) => {
    await openApp(page)

    await page.getByText('Interactive Guide').click()
    await expect(page.getByText('Step 1 of 6')).toBeVisible()
    await expect(page.getByText('Welcome to Brinsharp')).toBeVisible()

    await page.getByRole('button', { name: 'Next' }).first().click()
    await expect(page.getByText('Step 2 of 6')).toBeVisible()
    await expect(page.getByText('Rich Markdown & Math')).toBeVisible()

    await page.getByRole('button', { name: 'Next' }).first().click()
    await expect(page.getByText('Step 3 of 6')).toBeVisible()
    await expect(page.getByText('Link Your Notes')).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(page.getByText(/Step \d of 6/)).toBeHidden()
  })
})
