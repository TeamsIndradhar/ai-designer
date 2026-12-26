import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, submitSignIn } from '../support/ui.js';

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetRateLimits();
});

test('the library shows garment parts and their styles, drawn from the pattern engine (ADR-077)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const email = await createVerifiedAccount(undefined, 'Lib Rarian');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);

  await page.getByRole('navigation').getByRole('link', { name: 'Component library' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Component library' })).toBeVisible();
  // Every part and its styles first; the team's saved parts are empty in a new organization.
  await page.getByRole('tab', { name: 'Saved parts' }).click();
  await expect(page.getByTestId('saved-empty')).toBeVisible();
  await page.getByRole('tab', { name: 'Parts and styles' }).click();
  const lib = page.getByTestId('parts-library');
  // A shirt: collar styles drawn as pieces, the current one marked, what each style also changes.
  const collar = lib.getByTestId('catalogue-part-collar');
  await expect(
    collar.getByTestId('catalogue-option').filter({ hasText: 'Mandarin' }),
  ).toBeVisible();
  await expect(
    collar.getByTestId('catalogue-option').filter({ hasText: 'Shirt collar' }),
  ).toHaveClass(/border-violet/);
  await expect(
    collar.getByTestId('catalogue-option').filter({ hasText: 'Notched lapel' }),
  ).toContainText('Front facing');
  await expect(collar.locator('svg polygon').first()).toBeVisible();
  // Trousers: legs, waistband, pockets.
  await lib.getByTestId('library-garment-trousers').click();
  await expect(lib.getByTestId('catalogue-part-legs')).toBeVisible();
  await expect(lib.getByTestId('catalogue-part-collar')).toHaveCount(0);
  await lib.getByTestId('catalogue-part-legs').getByRole('tab', { name: 'Leg shape' }).click();
  await expect(
    lib
      .getByTestId('catalogue-part-legs')
      .getByTestId('catalogue-option')
      .filter({ hasText: /^Wide/ }),
  ).toBeVisible();
});
