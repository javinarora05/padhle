import { expect, test, type Page } from '@playwright/test'

/**
 * Full student workflow against a real backend. Designed to pass with Ollama unreachable: the
 * tutor then answers with grounded excerpts, practice/syllabus use deterministic fallbacks.
 */

// Expected 401s: the silent session-restore probe before sign-in and after sign-out.
const isExpectedAuthProbe = (url: string, status: number) =>
  status === 401 && url.includes('/api/auth/refresh')

async function waitForDocumentCompleted(page: Page, title: string) {
  const row = page.getByTestId('document-row').filter({ hasText: title })
  await expect(row).toBeVisible()
  // Ingestion runs in the background; the page polls until it settles. The first upload may
  // also load the embedding model, so allow generous time.
  await expect(row).toHaveAttribute('data-status', /completed|failed/, { timeout: 150_000 })
  await expect(row, `document "${title}" failed to process`).toHaveAttribute('data-status', 'completed')
}

test('full end-to-end Padhle-Beta student learning workflow', async ({ page }) => {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const failedResponses: string[] = []
  const expected401Urls = new Set<string>()

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    // Chromium logs every non-2xx fetch as a console error; the refresh probe 401 is expected.
    if (/status of 401/.test(msg.text()) && expected401Urls.size > 0) return
    consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => pageErrors.push(String(err)))
  page.on('response', (res) => {
    if (isExpectedAuthProbe(res.url(), res.status())) {
      expected401Urls.add(res.url())
      return
    }
    if (res.status() >= 400 && !res.url().includes('favicon')) {
      failedResponses.push(`${res.status()} ${res.url()}`)
    }
  })

  const uniqueEmail = `e2e_${Date.now()}@example.com`
  const password = 'StrongPass123!'

  // 1. Register a new account
  await page.goto('/register')
  await page.getByLabel(/Full name/i).fill('E2E Student')
  await page.getByLabel(/Email address/i).fill(uniqueEmail)
  await page.getByLabel(/Password/i).fill(password)
  await page.getByRole('button', { name: /Create account/i }).click()

  await expect(page).toHaveURL(/\/dashboard/)
  await expect(page.getByText(/Welcome back, E2E/i)).toBeVisible()
  if (process.env.E2E_SCREENSHOT_PATH) {
    await page.screenshot({ path: process.env.E2E_SCREENSHOT_PATH, fullPage: true })
  }

  // 1b. The session survives a full reload via the HttpOnly refresh cookie (no localStorage).
  await page.reload()
  await expect(page).toHaveURL(/\/dashboard/)
  await expect(page.getByText(/Welcome back, E2E/i)).toBeVisible()
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /token/i.test(k)))).toEqual([])

  // 2. Study Materials: upload a real file AND paste notes (both are processed in the background)
  await page.getByRole('link', { name: 'Study Materials' }).click()
  await page.locator('input[type="file"]').setInputFiles({
    name: 'paging_summary.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      'Virtual memory uses page tables and a Translation Lookaside Buffer (TLB) to map virtual pages to physical frames.'
    ),
  })
  await page.getByRole('button', { name: /Upload & Process/i }).click()
  await expect(page.getByText(/Uploaded "paging_summary" — queued for processing/i)).toBeVisible({
    timeout: 30_000,
  })
  await waitForDocumentCompleted(page, 'paging_summary')

  await page.getByRole('button', { name: /Paste Notes/i }).click()
  await page.getByPlaceholder(/Operating Systems/i).fill('Algorithms Notes')
  await page
    .getByPlaceholder(/Paste lecture notes/i)
    .fill(
      'Chapter 1: Merge Sort\n\nMerge sort is a divide-and-conquer sorting algorithm with guaranteed O(n log n) worst-case time complexity and O(n) auxiliary space.'
    )
  await page.getByRole('button', { name: /Save & Index Notes/i }).click()
  await expect(page.getByText(/Saved notes "Algorithms Notes" — queued for processing/i)).toBeVisible({
    timeout: 30_000,
  })
  await waitForDocumentCompleted(page, 'Algorithms Notes')

  // 3. My Syllabus: generate from uploaded material (AI or structural fallback)
  await page.getByRole('link', { name: 'My Syllabus' }).click()
  await page.getByRole('button', { name: /Generate from Materials/i }).click()
  await expect(page.getByText(/Generated \d+ syllabus nodes/i)).toBeVisible({ timeout: 120_000 })
  await expect(page.getByText(/Merge Sort/i).first()).toBeVisible()

  // 4. AI Tutor: streamed answer with verified citations (works offline via grounded excerpts)
  await page.getByRole('link', { name: 'AI Tutor' }).click()
  await page.getByPlaceholder(/Ask your tutor/i).fill('What is the time complexity of Merge sort?')
  await page.getByRole('button', { name: /^Ask$/i }).click()
  // While streaming, the input is locked and a Stop button replaces Ask.
  await expect(page.getByText(/Verified Source Citations/i)).toBeVisible({ timeout: 120_000 })
  await expect(page.getByRole('button', { name: /^Ask$/i })).toBeVisible()
  await expect(page.getByTestId('tutor-streaming')).toHaveCount(0)
  await page.getByRole('button', { name: /Algorithms Notes \(p\.1\)/i }).first().click()
  await expect(page.getByText(/Citation Excerpt:/i)).toBeVisible()

  // 5. Practice: generate quiz, confirm answers hidden, submit & verify evaluation
  await page.getByRole('link', { name: 'Practice' }).click()
  await page.getByPlaceholder(/e\.g\., Binary Search Trees/i).fill('Merge Sort')
  await page.getByLabel('Question Type').selectOption('true_false')
  await page.getByRole('button', { name: /Generate/i }).click()
  await expect(page.getByText(/Answers hidden until submission/i)).toBeVisible({ timeout: 120_000 })
  await expect(page.getByText(/Expected Answer:/i)).toHaveCount(0)

  const trueRadios = page.getByLabel('True')
  const count = await trueRadios.count()
  for (let i = 0; i < count; i++) {
    await trueRadios.nth(i).check()
  }
  await page.getByRole('button', { name: /Submit & Evaluate/i }).click()
  await expect(page.getByText(/Expected Answer:/i).first()).toBeVisible({ timeout: 120_000 })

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

  // 8. Resources: flashcards
  await page.getByRole('link', { name: 'Resources' }).click()
  await expect(page.getByText(/Active Recall Flashcards/i)).toBeVisible()

  // 9. Settings & Theme toggle
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByText(/Local AI & Infrastructure Status/i)).toBeVisible()
  await page.getByRole('button', { name: /Toggle theme/i }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)

  // 10. Sign out revokes the server session: a reload must not restore it.
  await page.getByRole('button', { name: /Sign out/i }).first().click()
  await expect(page).toHaveURL(/\/login/)
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login/)

  // 11. Signing back in works.
  await page.getByLabel(/Email address/i).fill(uniqueEmail)
  await page.getByLabel(/Password/i).fill(password)
  await page.getByRole('button', { name: /Sign in/i }).click()
  await expect(page).toHaveURL(/\/dashboard/)

  expect(consoleErrors).toEqual([])
  expect(pageErrors).toEqual([])
  expect(failedResponses).toEqual([])
})
