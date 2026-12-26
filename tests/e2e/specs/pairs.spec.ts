import { expect, type Page, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  enableFlags,
  submitSignIn,
  zoomFit,
} from '../support/ui.js';

/**
 * Pairs, symmetry and relativity (ADR-086): a pencil change on a sleeve says it is for both
 * sleeves (one pattern) or splits the pair for one side; joined pieces (the cuff) are offered to
 * follow; a trim on the front hem is offered on the back hem too.
 */

test.use({ storageState: { cookies: [], origins: [] } });

// The garment flat is switched off by default for now (owner request R8).
test.beforeEach(async ({ page }) => {
  await enableFlags(page, 'garmentFlat');
});

test.beforeEach(async () => {
  await resetRateLimits();
});

async function newShirt(page: Page) {
  const email = await createVerifiedAccount(undefined, 'Pia Pairs');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Pairs');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();
  await page.getByTestId('start-library').click();
  await page.getByTestId('library-from-standard').click();
  // The shirt is picked to begin with.
  await page.getByTestId('block-start').getByTestId('block-create').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
}

test('pairs, one side only, joined pieces follow, same trim on the matching seam (ADR-086)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await newShirt(page);
  const canvas = page.getByTestId('pattern-canvas');
  await zoomFit(page);
  await page.getByTestId('flat-close').click();
  const piece = async (name: string) =>
    (await canvas
      .locator(`[data-piece-name="${name}"] [data-testid="cut-line"]`)
      .first()
      .boundingBox())!;

  // Zoom in on the sleeve.
  {
    const b = await piece('Sleeve');
    await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.8);
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
  }
  await page.getByTestId('category-sketch').click();
  await page.getByTestId('tool-sketch-area').click();

  // An area across the middle of the sleeve hem.
  let b = await piece('Sleeve');
  const c = { x: b.x + b.width * 0.5, y: b.y + b.height };
  const r = Math.max(12, b.width * 0.1);
  await page.mouse.move(c.x - r, c.y - r);
  await page.mouse.down();
  for (const [dx, dy] of [
    [r, -r],
    [r, r],
    [-r, r],
    [-r, -r],
  ] as const)
    await page.mouse.move(c.x + dx, c.y + dy, { steps: 6 });
  await page.mouse.up();
  const card = page.getByTestId('sketch-area-card');
  await expect(card).toBeVisible();
  // The sleeve is one pattern for both sleeves; the default is both.
  await expect(card.getByTestId('sketch-scope-pair')).toBeChecked();
  await expect(card.getByTestId('sketch-scope')).toContainText('Both sleeves');
  // Only the left sleeve: the pair splits.
  await card.getByTestId('sketch-scope-left').check();
  await card.getByTestId('draw-suggestion').filter({ hasText: 'Remove it now' }).click();
  await expect(card).toHaveCount(0);
  await expect(canvas.locator('[data-piece-name="Left sleeve"]')).toHaveCount(1);
  await expect(canvas.locator('[data-piece-name="Right sleeve"]')).toHaveCount(1);

  // Relativity: the cuff is joined to the changed hem and is offered to follow.
  await page.getByRole('tab', { name: /^Messages/ }).click();
  const nudge = page.getByTestId('seam-nudge');
  await expect(nudge).toContainText('Sleeve hem ↔ cuff'.toLowerCase());
  await expect(nudge).toContainText('Cuff: shape it along the hem');
  await nudge.getByTestId('nudge-fix-b').click();
  await expect(nudge).toHaveCount(0);

  // The flat draws a different left and right sleeve.
  await page.getByTestId('flat-toggle').click();
  const flat = page.getByTestId('flat-front');
  await expect(flat).toBeVisible();
  const ids = await flat
    .locator('[data-role="sleeve"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-piece-id')));
  expect(new Set(ids).size).toBe(2);
  await page.getByTestId('flat-close').click();

  // A trim on the front hem: the back hem is offered (and ticked) for the same trim.
  await zoomFit(page);
  await page.getByTestId('category-sketch').click();
  await page.getByTestId('tool-sketch-trim').click();
  await page.getByTestId('trim-kind').selectOption('piping');
  b = await piece('Front');
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height - 3);
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height - 1);
  const more = page.getByTestId('trim-more-card');
  await expect(more).toBeVisible();
  const back = more.locator('[data-testid="trim-more-option"][data-seam="Back hem"]');
  await expect(back).toBeChecked();
  await more.getByTestId('trim-more-add').click();
  await expect(more).toHaveCount(0);
  const rows = page.getByTestId('trim-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText('Back hem');

  // A pencil mark on the front, copied onto the back ("Same on"), so Apply as drawn / with AI
  // change both pieces.
  const close = page.getByTestId('trim-more-close');
  if (await close.isVisible()) await close.click();
  await page.getByTestId('tool-sketch').click();
  b = await piece('Front');
  await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.5);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++)
    await page.mouse.move(b.x + b.width * (0.3 + 0.05 * i), b.y + b.height * 0.5);
  await page.mouse.up();
  const markRows = page.getByTestId('sketch-mark-row');
  await expect(markRows).toHaveCount(1);
  await markRows.first().locator('[data-testid="sketch-mark-same"][data-piece="Back"]').click();
  await expect(markRows).toHaveCount(2);
  await expect(markRows.nth(1)).toContainText('Back');
  await expect(canvas.getByTestId('sketch-mark')).toHaveCount(2);
});
