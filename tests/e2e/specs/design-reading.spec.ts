import { expect, test } from '@playwright/test';

import { createVerifiedAccount, resetRateLimits } from '../support/accounts.js';
import { createOrganizationInOnboarding, submitSignIn } from '../support/ui.js';

/**
 * Design reading (doc 14, ADR-101): a saree look is read as a draped textile with a sewn choli and
 * petticoat — not forced into a garment; the designer reviews it (treatment, a question) and the
 * brief is kept with the design (editor Brief tab).
 */

// 96×64 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAwElEQVR4nO3ZwQnDQADEQPejCtL9lZZ/IP6EsH4MXAVCK5/t67xyzncIFzrnVhGAAqhfVsKgAIpB/e9RY2IBFIMysVYXWg0KoBiUiaVBPfO7gkgHUAzKxNKg5j0W6QCKQZlY8+64KAZQDMrEmgfIy2oAxaBMLA1qHmORDqAYlIk1j46LYgDFoEyshxx/VgMoBmViaVDzHot0AMWgTKx5d1wUAygGZWLNA+RlNYBiUCaWBjWPsUgHUAzKxJpH5+O8ATZMYZYfMZ8kAAAAAElFTkSuQmCC',
  'base64',
);

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetRateLimits();
});

test('a saree is read as a draped design and kept as the brief (doc 14)', async ({ page }) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'Sar Reading');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Sarees');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();
  await page
    .getByTestId('upload-dropzone')
    .locator('input[type=file]')
    .setInputFiles([{ name: 'shirt.png', mimeType: 'image/png', buffer: PNG }]);
  await expect(page.getByTestId('analysis-input')).toHaveCount(1, { timeout: 45_000 });
  await page.getByLabel('Notes').fill('A red saree with a choli, nivi drape');
  await page.getByTestId('analyze-button').click();
  await expect(page.getByRole('heading', { level: 1, name: /^Review/ })).toBeVisible({
    timeout: 60_000,
  });
  const reading = page.getByTestId('design-reading');
  await expect(reading).toContainText('asymmetric');
  const saree = reading.locator('[data-testid="reading-element"][data-kind="draped_textile"]');
  await expect(saree).toHaveCount(1);
  await expect(saree).toContainText('7 knife pleats');
  await expect(saree.getByTestId('reading-element-treatment')).toContainText('Free-form piece');
  await expect(
    reading.locator('[data-testid="reading-element"][data-kind="constructed_garment"]'),
  ).toHaveCount(2);
  await reading.getByRole('button', { name: 'to the knee' }).click();
  await page.getByLabel('Design name').fill('Saree look');
  await page.getByTestId('create-patterns-button').click();
  await expect(page.getByTestId('pattern-workspace')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('tab', { name: 'Brief' }).click();
  const brief = page.getByTestId('brief-panel');
  await expect(brief).toContainText('Nivi-drape saree with choli');
  await expect(
    brief.locator('[data-testid="brief-element"][data-kind="draped_textile"]'),
  ).toContainText('Free-form piece');
  await expect(brief).toContainText('to the knee');
  // Part 3: the saree became its own piece — a flat length with its drape instructions.
  await expect(
    brief
      .locator('[data-testid="brief-element"][data-kind="draped_textile"]')
      .getByTestId('brief-element-piece'),
  ).toContainText('Saree');
});

test('configuration at the start: a one-piece design is never split into a top and a bottom', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedAccount(undefined, 'One Piece');
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await createOrganizationInOnboarding(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Dresses');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Designs' }).click();
  await page.getByRole('link', { name: 'New design with AI' }).first().click();
  await page
    .getByTestId('upload-dropzone')
    .locator('input[type=file]')
    .setInputFiles([{ name: 'dress.png', mimeType: 'image/png', buffer: PNG }]);
  await expect(page.getByTestId('analysis-input')).toHaveCount(1, { timeout: 45_000 });
  // The fake AI reads this as a top + shorts set…
  await page.getByLabel('Garment', { exact: true }).click();
  await page.getByRole('option', { name: 'Set: top + bottom (co-ord)' }).click();
  // …but the designer says it is one piece, with their own instructions.
  await page.getByTestId('config-tab').click();
  const config = page.getByTestId('design-config');
  await config.getByTestId('config-complexity').getByRole('radio', { name: 'Specialized' }).click();
  await config.getByTestId('config-pieces').getByRole('radio', { name: 'One piece' }).click();
  await page.getByTestId('config-prompt').fill('The contrast waist is part of the garment.');
  await page.getByTestId('analyze-button').click();
  await expect(page.getByRole('heading', { level: 1, name: /^Review/ })).toBeVisible({
    timeout: 60_000,
  });
  const garments = page.getByTestId('sketch-garments');
  await expect(garments).toContainText('romper');
  await expect(page.getByTestId('garment-shorts')).toHaveCount(0);
});
