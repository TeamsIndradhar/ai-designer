import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  submitSignIn,
  zoomFit,
  sideTab,
  expectLastChange,
} from '../support/ui.js';

/**
 * Garment-aware editor (ADR-073): start a three-piece suit from garment blocks (no sketch, no AI),
 * one tab per garment, the part library (click the collar → collar styles), the right-click menu
 * and printing on A4.
 */

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetRateLimits();
});

test('garment blocks → tabs per garment, part library, right-click menu, print on A4 (ADR-073)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Sue Suit');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Suits');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();

  // 1. From garment blocks: a three-piece suit for men, no sketch.
  await page.getByTestId('start-library').click();
  await page.getByTestId('library-from-standard').click();
  const start = page.getByTestId('block-start');
  await start.getByTestId('block-set').filter({ hasText: 'Three-piece suit' }).click();
  await expect(start.getByTestId('block-shirt')).toHaveAttribute('aria-pressed', 'true');
  await expect(start.getByTestId('block-blazer')).toHaveAttribute('aria-pressed', 'true');
  await expect(start.getByTestId('block-trousers')).toHaveAttribute('aria-pressed', 'true');
  await expect(start.getByTestId('block-preview')).toContainText('pattern pieces');
  await start.getByLabel('Design name').fill('Navy suit');
  await start.getByTestId('block-create').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  // 2. One tab per garment; each shows only its own pieces.
  const tabs = page.getByTestId('garment-tabs');
  await expect(tabs.getByRole('tab')).toHaveCount(4);
  const canvas = page.getByTestId('pattern-canvas');
  const pieces = canvas.getByTestId('pattern-piece');
  const shirtCount = await pieces.count();
  await tabs.getByTestId('garment-tab-trousers').click();
  await expect(tabs.getByTestId('garment-tab-trousers')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => pieces.count()).not.toBe(shirtCount);
  const names = await pieces.evaluateAll((els) =>
    els.map((e) => e.getAttribute('data-piece-name') ?? ''),
  );
  expect(names.some((n) => /collar/i.test(n))).toBe(false);
  await tabs.getByTestId('garment-tab-__all').click();
  await expect.poll(() => pieces.count()).toBeGreaterThan(shirtCount);
  // Owner request R10: every piece has room around it (no piece over another).
  const boxes = await canvas.getByTestId('cut-line').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
    }),
  );
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true);
  await tabs.getByTestId('garment-tab-main').click();
  await expect.poll(() => pieces.count()).toBe(shirtCount);

  // 3. Part library: click the shirt collar → collar styles → Mandarin.
  await zoomFit(page);
  const collar = (
    await pieces.evaluateAll((els) => els.map((e) => e.getAttribute('data-piece-name') ?? ''))
  ).find((n) => /collar/i.test(n))!;
  const cb = (await canvas
    .locator(`[data-piece-name="${collar}"] [data-testid="cut-line"]`)
    .first()
    .boundingBox())!;
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
  await expect(canvas.getByTestId('part-hover')).toContainText('Collar');
  await page.mouse.down();
  await page.mouse.up();
  // S3: selecting a piece offers its measurements or the library, in the sidebar (no pop-up).
  await expect(page.getByTestId('part-library')).toHaveCount(0);
  await sideTab(page, 'library').click();
  const lib = page.getByTestId('pattern-library').getByTestId('library-part-collar');
  await expect(lib.getByTestId('library-part-toggle')).toHaveAttribute('aria-expanded', 'true');
  await lib.getByTestId('library-option').filter({ hasText: 'Mandarin' }).click();
  await expectLastChange(page, 'Collar collar: Mandarin');

  // 4. Right-click a piece: a menu for that piece.
  const front = (
    await pieces.evaluateAll((els) => els.map((e) => e.getAttribute('data-piece-name') ?? ''))
  ).find((n) => /front/i.test(n))!;
  const fb = (await canvas
    .locator(`[data-piece-name="${front}"] [data-testid="cut-line"]`)
    .first()
    .boundingBox())!;
  await page.mouse.click(fb.x + fb.width * 0.5, fb.y + fb.height * 0.5, { button: 'right' });
  const menu = page.getByTestId('context-menu');
  await expect(menu).toContainText(front);
  await expect(menu).toContainText('Front styles');
  await expect(menu).toContainText('Rotate 90° right');
  await menu.getByTestId('context-item').filter({ hasText: 'Rotate 90° right' }).click();
  await expect(menu).toHaveCount(0);
  await expectLastChange(page, `Rotate ${front} +90°`);
  // Right-click empty canvas: canvas actions.
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width - 10, box.y + box.height - 10, { button: 'right' });
  await expect(menu).toContainText('Fit everything on screen');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  // 5. Actual Size Print: pieces of this garment, sheet count, assembly map.
  await page.getByTestId('print-a4').click();
  const dialog = page.getByTestId('print-dialog');
  await expect(dialog.getByTestId('print-summary')).toContainText('sheets of A4');
  await dialog.getByTestId('print-all').check();
  await expect(dialog.getByTestId('print-summary')).toContainText('assembly map');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // 6. Pattern overview (owner request R1): the shirt on 1–3 A4 sheets at one scale, with sizes.
  await page.getByTestId('print-overview').click();
  const ov = page.getByTestId('overview-dialog');
  await expect(ov.getByTestId('overview-summary')).toContainText(/[1-3] sheets? of A4/);
  await expect(ov.getByTestId('overview-summary')).toContainText(/scale 1:\d+/);
  const popup = page.waitForEvent('popup');
  await ov.getByTestId('overview-go').click();
  const doc = await popup;
  await expect(doc.locator('[data-testid="overview-sheet"]').first()).toBeAttached();
  await expect(doc.locator('body')).toContainText(/Cut \d/);
  await expect(doc.locator('body')).toContainText(/\d+\.\d × \d+\.\d cm/);
  await doc.close();
});
