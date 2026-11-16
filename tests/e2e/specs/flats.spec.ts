import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, submitSignIn } from '../support/ui.js';

/**
 * Garment flats (ADR-065): the editor draws the front and back flat of the garment from its pieces
 * — no AI — and redraws it when the pattern changes.
 */

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetRateLimits();
});

test('the garment flat is drawn from the pieces and follows a style change (ADR-065)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Fay Flat');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Flats');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();

  // A women's dress from garment blocks.
  await page.getByTestId('start-blocks').click();
  const start = page.getByTestId('block-start');
  await start.getByTestId('block-shirt').click();
  await start.getByTestId('block-dress').click();
  await start.getByLabel('For').click();
  await page.getByRole('option', { name: 'Women' }).click();
  await start.getByLabel('Design name').fill('Day dress');
  await start.getByTestId('block-create').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  // The flat: front and back, sleeves hung from the armholes.
  const panel = page.getByTestId('flat-panel');
  await expect(panel).toBeVisible();
  const front = panel.getByTestId('flat-front');
  await expect(front.locator('[data-role="body"]').first()).toBeVisible();
  await expect(front.locator('[data-role="sleeve"]')).toHaveCount(2);
  await expect(panel.getByTestId('flat-back')).toBeVisible();
  const width = async () => Number((await front.getAttribute('viewBox'))!.split(' ')[2]);
  const before = await width();

  // Change the skirt to a half circle in the part library: the flat follows.
  const canvas = page.getByTestId('pattern-canvas');
  await page.getByTestId('zoom-fit').click();
  const skirt = canvas.locator('[data-piece-name="Skirt front"] [data-testid="cut-line"]').first();
  const box = (await skirt.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  const lib = page.getByTestId('part-library');
  await expect(lib).toContainText('Skirt styles');
  await lib.getByTestId('part-option').filter({ hasText: 'Half circle' }).click();
  await expect.poll(width, { timeout: 15_000 }).toBeGreaterThan(before + 100);

  // Only the front; hide and show again from View & output.
  await panel.getByTestId('flat-mode-front').click();
  await expect(panel.getByTestId('flat-back')).toHaveCount(0);
  await panel.getByTestId('flat-close').click();
  await expect(panel).toHaveCount(0);
  await page.getByTestId('category-view').click();
  await page.getByTestId('flat-toggle').click();
  await expect(page.getByTestId('flat-panel')).toBeVisible();
});
