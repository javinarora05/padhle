import { expect, test } from '@playwright/test'

test('full end-to-end Padhle-Beta student learning workflow', async ({ page }) => {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const failedResponses: string[] = []

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => pageErrors.push(String(err)))
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('favicon')) {
      failedResponses.push(`${res.status()} ${res.url()}`)
    }
  })

  const uniqueEmail = `e2e_${Date.now()}@example.com`

  // 1. Register a new account
  await page.goto('/register')
  await page.getByLabel(/Full name/i).fill('E2E Student')
  await page.getByLabel(/Email address/i).fill(uniqueEmail)
  await page.getByLabel(/Password/i).fill('StrongPass123!')
  await page.getByRole('button', { name: /Create account/i }).click()

  await expect(page).toHaveURL(/\/dashboard/)
  await expect(page.getByText(/Welcome back, E2E/i)).toBeVisible()
  if (process.env.E2E_SCREENSHOT_PATH) {
    await page.screenshot({ path: process.env.E2E_SCREENSHOT_PATH, fullPage: true })
  }

  // 2. Study Materials: upload a real file AND paste notes
  await page.getByRole('link', { name: 'Study Materials' }).click()
  const fileInput = page.locator('input[type="file"]')
  await fileInput.setInputFiles({
    name: 'paging_summary.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      'Virtual memory uses page tables and a Translation Lookaside Buffer (TLB) to map virtual pages to physical frames.'
    ),
  })
  await page.getByRole('button', { name: /Upload & Process/i }).click()
  await expect(page.getByText(/Uploaded & indexed "paging_summary"/i)).toBeVisible({ timeout: 30_000 })

  await page.getByRole('button', { name: /Paste Notes/i }).click()
  await page.getByPlaceholder(/Operating Systems/i).fill('Algorithms Notes')
  await page
    .getByPlaceholder(/Paste lecture notes/i)
    .fill(
      'Chapter 1: Merge Sort\n\nMerge sort is a divide-and-conquer sorting algorithm with guaranteed O(n log n) worst-case time complexity and O(n) auxiliary space.'
    )
  await page.getByRole('button', { name: /Save & Index Notes/i }).click()
  await expect(page.getByText(/Indexed notes "Algorithms Notes"/i)).toBeVisible({ timeout: 45_000 })

  // 3. My Syllabus: generate from uploaded material
  await page.getByRole('link', { name: 'My Syllabus' }).click()
  await page.getByRole('button', { name: /Generate from Materials/i }).click()
  await expect(page.getByText(/Generated \d+ syllabus nodes/i)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/Merge Sort/i).first()).toBeVisible()

  // 4. AI Tutor: ask grounded question and verify citations
  await page.getByRole('link', { name: 'AI Tutor' }).click()
  await page.getByPlaceholder(/Ask your tutor/i).fill('What is the time complexity of Merge sort?')
  await page.getByRole('button', { name: /^Ask$/i }).click()
  await expect(page.getByText(/Verified Source Citations/i)).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: /Algorithms Notes \(p\.1\)/i }).first().click()
  await expect(page.getByText(/Citation Excerpt:/i)).toBeVisible()

  // 5. Practice: generate quiz, confirm answers hidden, submit & verify evaluation
  await page.getByRole('link', { name: 'Practice' }).click()
  await page.getByPlaceholder(/e\.g\., Binary Search Trees/i).fill('Merge Sort')
  await page.getByLabel('Question Type').selectOption('true_false')
  await page.getByRole('button', { name: /Generate/i }).click()
  await expect(page.getByText(/Answers hidden until submission/i)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/Expected Answer:/i)).toHaveCount(0)

  // Answer all radio questions and submit
  const trueRadios = page.getByLabel('True')
  const count = await trueRadios.count()
  for (let i = 0; i < count; i++) {
    await trueRadios.nth(i).check()
  }
  await page.getByRole('button', { name: /Submit & Evaluate/i }).click()
  await expect(page.getByText(/Expected Answer:/i).first()).toBeVisible({ timeout: 15_000 })

  // 6. Progress: verify topic mastery breakdown
  await page.getByRole('link', { name: 'Progress' }).click()
  await expect(page.getByText('Merge Sort').first()).toBeVisible()
  await page.getByRole('button', { name: /Formula/i }).first().click()
  await expect(page.getByText(/Mastery Formula/i)).toBeVisible()
  await page.getByRole('button', { name: /Close dialog/i }).click()

  // 7. Revision: verify auto-scheduled topic and log recall review
  await page.getByRole('link', { name: 'Revision' }).click()
  await expect(page.getByText('Merge Sort').first()).toBeVisible()
  await page.getByRole('button', { name: /Log Recall Review/i }).first().click()
  await page.getByRole('button', { name: /4 — Good/i }).click()
  await expect(page.getByText(/Completed Revision History/i)).toBeVisible()

  // 8. Resources: flip flashcard
  await page.getByRole('link', { name: 'Resources' }).click()
  await expect(page.getByText(/Active Recall Flashcards/i)).toBeVisible()

  // 9. Settings & Theme toggle
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByText(/Local AI & Infrastructure Status/i)).toBeVisible()
  await page.getByRole('button', { name: /Toggle theme/i }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)

  expect(consoleErrors).toEqual([])
  expect(pageErrors).toEqual([])
  expect(failedResponses).toEqual([])
})
