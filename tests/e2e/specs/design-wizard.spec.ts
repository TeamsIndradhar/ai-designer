import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import {
  createOrganizationInOnboarding,
  enableFlags,
  submitSignIn,
  sideTab,
} from '../support/ui.js';

/**
 * Design wizard and colours (ADR-079): build a girl's dress step by step — parts, a pink floral
 * ground with a white collar — the flat is painted; then change a part's colour in the Library tab
 * and run the wizard again inside the editor.
 */

test.use({ storageState: { cookies: [], origins: [] } });

// The garment flat is switched off by default for now (owner request R8).
test.beforeEach(async ({ page }) => {
  await enableFlags(page, 'garmentFlat');
});

test.beforeEach(async () => {
  await resetRateLimits();
});

test('wizard → coloured design → colours in the editor (ADR-079)', async ({ page }) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Wiz Ard');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Wizard work');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();

  await page.getByTestId('start-wizard').click();
  await page.getByTestId('wizard-section').locator('summary').click();
  const wiz = page.getByTestId('design-wizard');
  // Who → a girl.
  await wiz.getByTestId('wizard-who-girls').click();
  await wiz.getByTestId('wizard-next').click();
  // What → a dress.
  await wiz.getByTestId('wizard-category-dress').click();
  await wiz.getByTestId('wizard-garment-dress').click();
  await wiz.getByTestId('wizard-next').click();
  // First part: pick a style that is not the current one; the flat follows.
  const flat = wiz.getByTestId('wizard-flat');
  await expect(flat.getByTestId('flat-front')).toBeVisible();
  const option = wiz
    .getByTestId('wizard-option')
    .and(page.locator('[aria-pressed="false"]:enabled'));
  await option.first().click();
  await expect(
    wiz.getByTestId('wizard-option').and(page.locator('[aria-pressed="true"]')),
  ).toHaveCount(1);
  // Skip the other parts → colours.
  await wiz.getByTestId('wizard-skip').click();
  await wiz.getByTestId('surface-color').and(page.getByLabel('Pink')).click();
  await wiz.getByTestId('surface-print-floral').click();
  await expect(flat.getByTestId('flat-front').locator('pattern')).not.toHaveCount(0);
  // A white collar.
  await wiz.getByTestId('wizard-colour-collar').click();
  await wiz.getByTestId('surface-color').and(page.getByLabel('White')).click();
  await expect(
    flat.getByTestId('flat-front').locator('polygon[data-role="collar"][data-fill="#ffffff"]'),
  ).not.toHaveCount(0);
  await wiz.getByTestId('wizard-next').click();
  await expect(wiz.getByTestId('wizard-summary')).toContainText('Dress for girl');
  await wiz.getByTestId('wizard-name').fill('Garden party');
  await wiz.getByTestId('wizard-finish').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  // The API runs the same design schema as the editor: no version warning (ADR-081).
  await expect(page.getByTestId('server-skew')).toHaveCount(0);
  // The editor's flat wears the colours.
  const panel = page.getByTestId('flat-panel');
  const front = panel.getByTestId('flat-front');
  await expect(front.locator('pattern')).not.toHaveCount(0);
  await expect(front.locator('polygon[data-role="collar"][data-fill="#ffffff"]')).not.toHaveCount(
    0,
  );

  // Library tab → Sleeve → Colour & print: navy sleeves (own colour over the garment's).
  await sideTab(page, 'library').click();
  const library = page.getByTestId('pattern-library');
  await expect(library.getByTestId('library-garment-colour')).toContainText('Pink');
  const sleeve = library.getByTestId('library-part-sleeve');
  await sleeve.getByTestId('library-part-toggle').click();
  await sleeve.getByTestId('library-group-colour').click();
  await expect(sleeve.getByTestId('surface-editor')).toContainText('Same as the garment');
  await sleeve.getByTestId('surface-color').and(page.getByLabel('Navy')).click();
  await expect(sleeve.getByTestId('surface-summary')).toContainText('Navy');
  await expect(front.locator('polygon[data-role="sleeve"][data-fill="#1e3a8a"]')).not.toHaveCount(
    0,
  );
  // Still there once saved (a refused change would be rolled back after the save).
  await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(front.locator('polygon[data-role="sleeve"][data-fill="#1e3a8a"]')).not.toHaveCount(
    0,
  );
  // Back to the garment's colour.
  await sleeve.getByTestId('surface-reset').click();
  await expect(front.locator('polygon[data-role="sleeve"][data-fill="#1e3a8a"]')).toHaveCount(0);

  // The wizard inside the editor, prefilled: change the garment colour and apply.
  await page.getByTestId('wizard-open').click();
  const dialog = page.getByRole('dialog', { name: 'Design wizard' });
  await dialog.getByTestId('wizard-skip').click();
  await dialog.getByTestId('surface-color').and(page.getByLabel('Lavender')).click();
  await dialog.getByTestId('wizard-next').click();
  await dialog.getByTestId('wizard-finish').click();
  await expect(dialog).toHaveCount(0);
  await sideTab(page, 'library').click();
  await expect(library.getByTestId('library-garment-colour')).toContainText('Lavender');
});

test('a blank design gets its patterns from the wizard (ADR-079)', async ({ page }) => {
  test.setTimeout(120_000);
  const email = await createVerifiedAccount(undefined, 'Bea Blank');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Blank work');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('button', { name: 'New design' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New design' });
  await dialog.getByLabel('Name').fill('From scratch');
  await dialog.getByRole('button', { name: 'Create design' }).click();
  await page.getByRole('link', { name: 'Open editor' }).click();
  await page.getByTestId('wizard-open').click();
  const wiz = page.getByRole('dialog', { name: 'Design wizard' });
  await wiz.getByTestId('wizard-who-men').click();
  await wiz.getByTestId('wizard-next').click();
  await wiz.getByTestId('wizard-category-bottom').click();
  await wiz.getByTestId('wizard-garment-trousers').click();
  await wiz.getByTestId('wizard-next').click();
  await wiz.getByTestId('wizard-skip').click();
  await wiz.getByTestId('wizard-next').click();
  await wiz.getByTestId('wizard-finish').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('piece-list')).toContainText('Waistband');
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
});
