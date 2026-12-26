import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  enableFlags,
  submitSignIn,
  zoomFit,
  sideTab,
  expectLastChange,
  wholeGarment,
} from '../support/ui.js';

/**
 * Garment flats (ADR-065): the editor draws the front and back flat of the garment from its pieces
 * — no AI — and redraws it when the pattern changes.
 */

test.use({ storageState: { cookies: [], origins: [] } });

// The garment flat is switched off by default for now (owner request R8).
test.beforeEach(async ({ page }) => {
  await enableFlags(page, 'garmentFlat');
});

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
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Flats');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();

  // A women's dress from garment blocks.
  await page.getByTestId('start-library').click();
  await page.getByTestId('library-from-standard').click();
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
  await zoomFit(page);
  const skirt = canvas.locator('[data-piece-name="Skirt front"] [data-testid="cut-line"]').first();
  const box = (await skirt.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  // S3: the styles open in the sidebar's Library, not in a pop-up.
  await sideTab(page, 'library').click();
  await page
    .getByTestId('pattern-library')
    .getByTestId('library-option')
    .filter({ hasText: 'Half circle' })
    .first()
    .click();
  await expect.poll(width, { timeout: 15_000 }).toBeGreaterThan(before + 100);

  // Flat ↔ editor (ADR-077): click the sleeve in the flat → the sleeve is selected, its styles open,
  // and its part is highlighted in the flat.
  await page.keyboard.press('Escape');
  await front.locator('[data-testid="flat-shape"][data-role="sleeve"]').first().click();
  await expect(front.getByTestId('flat-hot').locator('polygon')).toHaveCount(2);
  // Library tab (opened by the click): the sleeve part is open; cuffs say what else they change.
  await expect(sideTab(page, 'library')).toHaveAttribute('aria-selected', 'true');
  const library = page.getByTestId('pattern-library');
  const sleevePart = library.getByTestId('library-part-sleeve');
  await expect(sleevePart.getByTestId('library-part-toggle')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await sleevePart.getByTestId('library-group-sleeve').click();
  await sleevePart.getByTestId('library-option').filter({ hasText: 'Long' }).click();
  await expectLastChange(page, 'Sleeve length: Long');
  // Add a collar the dress does not have yet: every part is in the whole garment's library.
  await wholeGarment(page);
  await library.getByTestId('library-part-collar').getByTestId('library-part-toggle').click();
  await expect(library.getByTestId('library-part-collar')).toContainText('not in the garment');
  await library
    .getByTestId('library-part-collar')
    .getByTestId('library-option')
    .filter({ hasText: 'Peter Pan' })
    .click();
  await expect(front.locator('[data-role="collar"]').first()).toBeVisible();
  await sideTab(page, 'pieces').click();

  // Only the front; hide and show again from View & output.
  await panel.getByTestId('flat-mode-front').click();
  await expect(panel.getByTestId('flat-back')).toHaveCount(0);
  await panel.getByTestId('flat-close').click();
  await expect(panel).toHaveCount(0);
  await page.getByTestId('flat-toggle').click();
  await expect(page.getByTestId('flat-panel')).toBeVisible();
});
