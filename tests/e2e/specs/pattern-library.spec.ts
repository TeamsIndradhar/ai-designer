import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, submitSignIn, sideTab } from '../support/ui.js';

/**
 * Pattern library (ADR-078): save a part privately and a garment for everyone, find them on the
 * Library page, start a new design from a saved garment, and use a saved part in a design.
 */

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetRateLimits();
});

test('save, search and reuse garments and parts (ADR-078)', async ({ page }) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Lib Saver');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Library work');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();

  // A shirt from garment blocks.
  await page.getByTestId('start-blocks').click();
  await page.getByTestId('garment-library-standard').click();
  await page.getByTestId('block-start').getByLabel('Design name').fill('Oxford');
  await page.getByTestId('block-start').getByTestId('block-create').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });

  // Library tab → Collar → save it privately.
  await sideTab(page, 'library').click();
  const library = page.getByTestId('pattern-library');
  const collar = library.getByTestId('library-part-collar');
  await collar.getByTestId('library-part-toggle').click();
  await collar.getByTestId('library-save-part').click();
  let dialog = page.getByTestId('save-to-library');
  await dialog.getByLabel('Name').fill('House point collar');
  await dialog.getByLabel('Tags (comma separated)').fill('house');
  await expect(dialog.getByTestId('save-scope-private')).toBeChecked();
  await dialog.getByTestId('save-to-library-go').click();
  await expect(page.getByText('Saved “House point collar” to the library')).toBeVisible();
  await expect(
    collar.getByTestId('saved-item').filter({ hasText: 'House point collar' }),
  ).toContainText('Only you');

  // Save the whole garment for everyone in the organization.
  await sideTab(page, 'library').click();
  await library.getByTestId('library-save-garment').click();
  dialog = page.getByTestId('save-to-library');
  await dialog.getByLabel('Name').fill('Oxford shirt');
  await dialog.getByTestId('save-scope-organization').check();
  await dialog.getByTestId('save-to-library-go').click();
  await expect(page.getByText('Saved “Oxford shirt” to the library')).toBeVisible();

  // Library page: search, filters.
  await page.goto('/library');
  const saved = page.getByTestId('saved-patterns');
  await expect(saved.getByTestId('saved-item')).toHaveCount(2);
  await saved.getByLabel('Search the library').fill('house');
  await expect(saved.getByTestId('saved-item')).toHaveCount(1);
  await expect(saved.getByTestId('saved-item')).toContainText('House point collar');
  await saved.getByLabel('Search the library').fill('');
  await saved.getByLabel('Kind').click();
  await page.getByRole('option', { name: 'Garments' }).click();
  await expect(saved.getByTestId('saved-item')).toHaveCount(1);
  await expect(saved.getByTestId('saved-item')).toContainText('Organization');

  // New design from the library: the saved garment's pieces.
  await page.goto('/projects');
  await page.getByRole('link', { name: 'Library work' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();
  await page.getByTestId('start-library').click();
  const start = page.getByTestId('library-start');
  await start.getByTestId('library-start-item').filter({ hasText: 'Oxford shirt' }).click();
  await start.getByLabel('Design name').fill('Oxford II');
  await start.getByTestId('library-start-create').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Oxford II').first()).toBeVisible();

  // Use the saved collar in it.
  await sideTab(page, 'library').click();
  const collar2 = page.getByTestId('pattern-library').getByTestId('library-part-collar');
  await collar2.getByTestId('library-part-toggle').click();
  await collar2
    .getByTestId('saved-item')
    .filter({ hasText: 'House point collar' })
    .getByTestId('saved-use')
    .click();
  await expect(page.getByText('Used “House point collar”')).toBeVisible();
});
